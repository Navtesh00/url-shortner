# URL Shortener - Worker (Railway)

BullMQ worker that flushes buffered visit counts from Redis into MongoDB. Runs as a
separate Railway service from the API (which is deployed on Render).

## How it works

- `worker.js` connects to MongoDB and Redis, then starts the flush scheduler and worker.
- `src/jobs/flush_scheduler.js` enqueues periodic `flush-jobs`.
- `src/workers/flush_worker.js` claims dirty codes, writes visit counts to MongoDB, and
  releases the Redis buffer/locks.
- The worker writes only to MongoDB; it does not update the Redis URL cache.

## Deployment

Deployed automatically via GitHub Actions on push to `main` using the
`RAILWAY_DEPLOY_HOOK_URL_WORKER` GitHub secret. Railway builds with `railway.toml`
(`npm ci --ignore-scripts` then `npm start`).

### Environment variables

Copy `.env.example` to `.env` locally, or set these in the Railway dashboard:

| Variable | Purpose |
|---|---|
| `MONGO_URI` | MongoDB connection string |
| `REDIS_URL` | Redis connection string |
| `KEY_PREFIX` | Namespace prefix for Redis keys (must match backend) |
| `NODE_ENV` | `production` in deployed environments |

## Local development

```bash
cd worker
npm install
npm run dev
```

`npm run dev` runs `node --watch worker.js`.
