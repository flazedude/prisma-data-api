import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";

export class PricingStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = null;
  }

  async load() {
    const raw = await fs.readFile(this.filePath, "utf8");
    this.data = JSON.parse(raw);
  }

  async save() {
    await fs.writeFile(this.filePath, `${JSON.stringify(this.data, null, 2)}\n`);
  }

  ensureLoaded() {
    if (!this.data) {
      throw new Error("Pricing store has not been loaded");
    }
  }

  listProducts(filters = {}) {
    this.ensureLoaded();
    const { brand, sku, q, limit = 50, offset = 0 } = filters;
    let products = [...this.data.products];

    if (brand) {
      products = products.filter((product) => same(product.brand, brand));
    }

    if (sku) {
      products = products.filter((product) => same(product.sku, sku));
    }

    if (q) {
      const needle = q.toLowerCase();
      products = products.filter((product) =>
        [product.name, product.brand, product.sku, product.category]
          .filter(Boolean)
          .some((value) => value.toLowerCase().includes(needle))
      );
    }

    return paginate(products, limit, offset);
  }

  listSources() {
    this.ensureLoaded();
    return this.data.sources;
  }

  listPrices(filters = {}) {
    this.ensureLoaded();
    const {
      sku,
      brand,
      source,
      region,
      since,
      limit = 100,
      offset = 0
    } = filters;
    const sourceById = new Map(this.data.sources.map((item) => [item.id, item]));
    const productById = new Map(this.data.products.map((item) => [item.id, item]));

    let prices = this.data.prices.map((price) =>
      enrichPrice(price, productById, sourceById)
    );

    if (sku) {
      prices = prices.filter((price) => same(price.product.sku, sku));
    }

    if (brand) {
      prices = prices.filter((price) => same(price.product.brand, brand));
    }

    if (source) {
      prices = prices.filter((price) =>
        same(price.source.id, source) || same(price.source.name, source)
      );
    }

    if (region) {
      prices = prices.filter((price) => same(price.region, region));
    }

    if (since) {
      const sinceTime = Date.parse(since);
      if (Number.isNaN(sinceTime)) {
        throw httpError(400, "Invalid since query. Use an ISO-8601 timestamp.");
      }
      prices = prices.filter((price) => Date.parse(price.captured_at) >= sinceTime);
    }

    prices.sort((a, b) => Date.parse(b.captured_at) - Date.parse(a.captured_at));
    return paginate(prices, limit, offset);
  }

  getProductPrices(productId, filters = {}) {
    this.ensureLoaded();
    const product = this.data.products.find((item) => item.id === productId);
    if (!product) {
      throw httpError(404, "Product not found");
    }

    const productPrices = this.listPrices({ ...filters, limit: 500 }).data.filter(
      (price) => price.product.id === productId
    );
    const page = paginate(productPrices, filters.limit || 100, filters.offset || 0);
    return {
      product,
      prices: page.data,
      meta: page.meta
    };
  }

  listChanges(since) {
    if (!since) {
      throw httpError(400, "Missing since query. Use /v1/changes?since=<ISO timestamp>.");
    }
    return this.listPrices({ since, limit: 500 });
  }

  async ingestPrices(items) {
    this.ensureLoaded();
    const payload = Array.isArray(items) ? items : [items];
    const now = new Date().toISOString();
    const inserted = [];

    for (const item of payload) {
      validateIngestPrice(item);
      const product = this.upsertProduct(item.product);
      const source = this.upsertSource(item.source);
      const price = {
        id: `price_${randomUUID()}`,
        product_id: product.id,
        source_id: source.id,
        price: Number(item.price),
        currency: item.currency,
        availability: item.availability || "unknown",
        region: item.region || source.region,
        captured_at: item.captured_at || now,
        source_url: item.source_url || null
      };
      this.data.prices.push(price);
      inserted.push(price);
    }

    await this.save();
    return inserted;
  }

  upsertProduct(input) {
    const existing = this.data.products.find((product) => product.sku === input.sku);
    if (existing) {
      Object.assign(existing, {
        name: input.name || existing.name,
        brand: input.brand || existing.brand,
        category: input.category || existing.category,
        identifiers: input.identifiers || existing.identifiers || {}
      });
      return existing;
    }

    const product = {
      id: input.id || `prod_${slug(input.sku)}`,
      sku: input.sku,
      name: input.name,
      brand: input.brand || "Unknown",
      category: input.category || "Uncategorised",
      identifiers: input.identifiers || {}
    };
    this.data.products.push(product);
    return product;
  }

  upsertSource(input) {
    const existing = this.data.sources.find(
      (source) => source.id === input.id || same(source.name, input.name)
    );
    if (existing) {
      Object.assign(existing, {
        name: input.name || existing.name,
        type: input.type || existing.type,
        region: input.region || existing.region
      });
      return existing;
    }

    const source = {
      id: input.id || `src_${slug(input.name)}`,
      name: input.name,
      type: input.type || "unknown",
      region: input.region || "global"
    };
    this.data.sources.push(source);
    return source;
  }
}

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function enrichPrice(price, productById, sourceById) {
  return {
    id: price.id,
    product: productById.get(price.product_id),
    source: sourceById.get(price.source_id),
    price: price.price,
    currency: price.currency,
    availability: price.availability,
    region: price.region,
    captured_at: price.captured_at,
    source_url: price.source_url
  };
}

function validateIngestPrice(item) {
  if (!item || typeof item !== "object") {
    throw httpError(400, "Expected a price object or an array of price objects.");
  }
  if (!item.product?.sku || !item.product?.name) {
    throw httpError(400, "Each price requires product.sku and product.name.");
  }
  if (!item.source?.name) {
    throw httpError(400, "Each price requires source.name.");
  }
  if (!Number.isFinite(Number(item.price))) {
    throw httpError(400, "Each price requires a numeric price.");
  }
  if (!item.currency) {
    throw httpError(400, "Each price requires currency.");
  }
}

function paginate(items, limitInput, offsetInput) {
  const limit = clampInt(limitInput, 1, 500, 50);
  const offset = clampInt(offsetInput, 0, Number.MAX_SAFE_INTEGER, 0);
  return {
    data: items.slice(offset, offset + limit),
    meta: {
      total: items.length,
      limit,
      offset
    }
  };
}

function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    return fallback;
  }
  return Math.min(Math.max(parsed, min), max);
}

function same(a, b) {
  return String(a || "").toLowerCase() === String(b || "").toLowerCase();
}

function slug(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
