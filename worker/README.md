# URL Shortener - Worker (Cloudflare)

This directory contains the Cloudflare Worker for processing visit count flushes.

## Deployment

Deployed automatically via GitHub Actions on push to `main`.

### Prerequisites

1. Cloudflare account with Workers enabled
2. Secrets configured in GitHub:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`

### Local Development

```bash
cd worker
npm install
npm run dev
```

### Manual Deploy

```bash
cd worker
npm run deploy
```

## Notes

The original worker used BullMQ + Redis + MongoDB. For Cloudflare Workers, this has been adapted to use:
- Cloudflare Cron Triggers (instead of setInterval)
- Cloudflare KV or Durable Objects (instead of Redis buffering)
- HTTP API calls to MongoDB Atlas (instead of direct Mongoose connection)

The flush logic in `src/index.js` needs to be implemented based on your chosen data layer.