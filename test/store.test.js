import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PricingStore } from "../src/store.js";

async function createStore() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "prisma-data-api-"));
  const filePath = path.join(tempDir, "prices.json");
  await fs.copyFile(path.resolve("data/prices.json"), filePath);
  const store = new PricingStore(filePath);
  await store.load();
  return store;
}

test("lists prices enriched with product and source details", async () => {
  const store = await createStore();
  const result = store.listPrices({ sku: "PARA-500-16" });

  assert.equal(result.meta.total, 2);
  assert.equal(result.data[0].product.sku, "PARA-500-16");
  assert.ok(result.data[0].source.name);
});

test("filters changes by ISO timestamp", async () => {
  const store = await createStore();
  const result = store.listChanges("2026-05-31T09:36:00.000Z");

  assert.equal(result.meta.total, 1);
  assert.equal(result.data[0].product.sku, "IBU-200-16");
});

test("ingests a new price and upserts product and source", async () => {
  const store = await createStore();
  const inserted = await store.ingestPrices({
    product: {
      sku: "ASP-300-16",
      name: "Aspirin 300mg Tablets 16 Pack",
      brand: "Generic",
      category: "Pain Relief"
    },
    source: {
      name: "Example Supplier",
      type: "supplier",
      region: "UK"
    },
    price: 2.49,
    currency: "GBP",
    availability: "in_stock",
    region: "UK",
    captured_at: "2026-05-31T10:00:00.000Z"
  });

  assert.equal(inserted.length, 1);
  assert.equal(store.listProducts({ sku: "ASP-300-16" }).meta.total, 1);
  assert.equal(store.listPrices({ source: "Example Supplier" }).meta.total, 1);
});
