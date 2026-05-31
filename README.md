# Prisma Data API MVP

Prisma Data collects pricing data from multiple sources and exposes it to business clients through a simple authenticated API.

This MVP includes:

- API key authentication with client and admin keys
- Rate limiting per API key
- Product, source, price, and change-feed endpoints
- Admin ingestion for new pricing data
- JSON-file persistence for fast local development
- Seed data for immediate testing

## Quick Start

```bash
npm start
```

The API listens on:

```text
http://127.0.0.1:4410
```

Default development keys:

```text
Client key: dev_client_key
Admin key:  dev_admin_key
```

For local configuration, copy `.env.example` to `.env` before starting the server.

## Client Endpoints

All `/v1` routes require:

```http
Authorization: Bearer dev_client_key
```

### Health

```http
GET /health
```

### List Products

```http
GET /v1/products
GET /v1/products?brand=Generic
GET /v1/products?sku=PARA-500-16
GET /v1/products?q=ibuprofen
```

### Get Prices

```http
GET /v1/prices
GET /v1/prices?sku=PARA-500-16
GET /v1/prices?source=Boots
GET /v1/prices?region=UK
GET /v1/prices?since=2026-05-31T09:30:00.000Z
```

### Product Prices

```http
GET /v1/products/prod_paracetamol_500mg_16/prices
```

### Sources

```http
GET /v1/sources
```

### Change Feed

```http
GET /v1/changes?since=2026-05-31T09:30:00.000Z
```

## Admin Ingestion

Admin routes require:

```http
Authorization: Bearer dev_admin_key
```

### Ingest Prices

```http
POST /v1/ingest/prices
Content-Type: application/json
Authorization: Bearer dev_admin_key
```

Body:

```json
{
  "product": {
    "sku": "ASP-300-16",
    "name": "Aspirin 300mg Tablets 16 Pack",
    "brand": "Generic",
    "category": "Pain Relief"
  },
  "source": {
    "name": "Example Supplier",
    "type": "supplier",
    "region": "UK"
  },
  "price": 2.49,
  "currency": "GBP",
  "availability": "in_stock",
  "region": "UK",
  "captured_at": "2026-05-31T10:00:00.000Z",
  "source_url": "https://example.com/products/aspirin"
}
```

The endpoint also accepts an array of price objects for bulk ingestion.

## Example Requests

```bash
curl -s http://127.0.0.1:4410/v1/prices \
  -H "Authorization: Bearer dev_client_key"
```

```bash
curl -s http://127.0.0.1:4410/v1/prices?sku=PARA-500-16 \
  -H "Authorization: Bearer dev_client_key"
```

```bash
curl -s -X POST http://127.0.0.1:4410/v1/ingest/prices \
  -H "Authorization: Bearer dev_admin_key" \
  -H "Content-Type: application/json" \
  -d '{"product":{"sku":"ASP-300-16","name":"Aspirin 300mg Tablets 16 Pack","brand":"Generic","category":"Pain Relief"},"source":{"name":"Example Supplier","type":"supplier","region":"UK"},"price":2.49,"currency":"GBP","availability":"in_stock","region":"UK"}'
```

## Production Path

This MVP uses a JSON file so the API can run immediately. The next production step is to replace `src/store.js` with a PostgreSQL-backed repository, ideally using Prisma ORM migrations for:

- clients
- API keys
- products
- sources
- price observations
- ingestion jobs
- usage logs

After that, add OpenAPI documentation, client-specific usage dashboards, webhook delivery, and paid-plan rate limits.
