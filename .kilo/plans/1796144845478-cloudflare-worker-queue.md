# Plan: Render Backend API + Render Worker (BullMQ) Deployment

## Goal
Deploy backend API and BullMQ worker on Render as separate services. Fix worker code bugs before deploying.

## Code Fixes Required (worker directory)

### Fix 1: `worker/worker.js` — Add `startFlushScheduler()` call
**Problem:** Worker starts but never produces flush jobs. `startFlushScheduler()` is imported but never called.

**Change:** After `validateRedisConfig()` and before/alongside `flushWorker` initialization, call `startFlushScheduler()`.

Current code has imports for `flushWorker` but no call to `startFlushScheduler()`.
Add: `startFlushScheduler();` after `validateRedisConfig()` succeeds.

### Fix 2: Create `worker/src/jobs/flush_job_producer.js` — Missing module
**Problem:** `startFlushScheduler` imports `produceFlushJob`, `FLUSH_INTERVAL_MS`, `currentWindowStart` from `./flush_job_producer.js`, which doesn't exist.

**Change:** Create the file with:
- `currentWindowStart()` — returns current flush window timestamp
- `produceFlushJob(windowStart)` — adds a job to the `flush-jobs` BullMQ queue
- `FLUSH_INTERVAL_MS` — interval constant (e.g. 60000 for 1 minute)
- Export all three

### Fix 3: `worker/src/config/redis.js` — Make `validateRedisConfig()` safe for managed Redis
**Problem:** `validateRedisConfig()` runs `CONFIG GET appendonly`, `CONFIG GET maxmemory-policy`, `CONFIG GET maxmemory`. Managed Redis providers (Render Redis, Upstash, Redis Cloud) block CONFIG commands → throws on startup → worker crashes.

**Change:** Wrap `validateRedisConfig()` body in try/catch. On error, log warning and return (don't throw). Alternatively, skip validation when `NODE_ENV === "production"` on managed Redis. Don't let Redis config validation crash the worker.

### Fix 4: `worker/worker.js` — `dotenv` path
**Problem:** `dotenv.config({ path: "./.env" })` resolves relative to CWD, not the file location. On Render, CWD may not be `worker/`.

**Change:** Use `path.join(__dirname, ".env")` or `process.cwd() + "/.env"`. Better: import from `path` and resolve `__dirname`.

## Render Service Architecture

Two separate Render services:

1. **Web Service** (API): `rootDir: backend`, `startCommand: npm start`
   - Health check: `GET /health`
   - Env: MONGO_URI, REDIS_HOST, REDIS_PORT, REDIS_URL, KEY_PREFIX, NODE_ENV, PORT

2. **Worker Service** (BullMQ consumer): `rootDir: worker`, `startCommand: npm start`
   - Env: MONGO_URI, REDIS_HOST, REDIS_PORT, KEY_PREFIX, NODE_ENV
   - Connects to same Redis as API (shared BullMQ broker)
   - Consumes `flush-jobs` queue from BullMQ
   - Writes visit counts to MongoDB via mongoose

**Same Render instance?** No — Render runs each service as a separate instance/container. Two services in the Render dashboard (one web, one worker). They share the same Redis instance but are separate processes.

## GitHub Secrets Required

| Secret | Purpose |
|--------|---------|
| `RENDER_DEPLOY_HOOK_URL` | Trigger API deploy on Render |
| `RENDER_DEPLOY_HOOK_URL_WORKER` | Trigger worker deploy on Render (separate service hook) |

## .env Files Status

| File | Exists? | Notes |
|------|---------|-------|
| `backend/.env.example` | Yes | PORT, MONGO_URI, REDIS_HOST, REDIS_PORT, KEY_PREFIX |
| `worker/.env.example` | Yes | MONGO_URI, REDIS_HOST, REDIS_PORT, KEY_PREFIX, NODE_ENV |
| `backend/.env` | Local only (gitignored) | Must match Render dashboard env vars |
| `worker/.env` | Local only (gitignored) | Must match Render dashboard env vars |

## Data Flow (per flush)

1. Backend API `resolveLongUrl` → `bufferVisit(code)` → Redis (existing, unchanged)
2. Worker flush scheduler (every `FLUSH_INTERVAL_MS`) → `produceFlushJob()` → BullMQ `flush-jobs` queue on Redis
3. Worker BullMQ consumer → `processFlushJob()` → claims dirty codes from Redis → mongoose `bulkWrite({ $inc: totalVisits, $set: lastVisitedAt })` → MongoDB

## Validation Checklist

- [ ] `worker/worker.js` calls `startFlushScheduler()` after Redis validation
- [ ] `worker/src/jobs/flush_job_producer.js` exists and exports `produceFlushJob`, `FLUSH_INTERVAL_MS`, `currentWindowStart`
- [ ] `worker/src/config/redis.js` `validateRedisConfig()` doesn't crash on managed Redis (try/catch)
- [ ] `npm test` in `backend/` — 12/13 suites pass, 90/90 tests pass
- [ ] Worker starts without crashing on `validateRedisConfig`
- [ ] Render dashboard: both services created with correct env vars
- [ ] GitHub secrets: both deploy hook URLs configured

## Rollout Steps

1. Apply code fixes (worker.js, create flush_job_producer.js, fix redis.js)
2. Create two Render services (web + worker)
3. Set env vars in Render dashboard for both services
4. Add `RENDER_DEPLOY_HOOK_URL` and `RENDER_DEPLOY_HOOK_URL_WORKER` to GitHub secrets
5. Update CI/CD to trigger both deploy hooks on push to main
6. Verify visit counts increment after redirect

## Open Questions (resolved at plan time)

1. **Redis provider:** Managed Redis blocks CONFIG commands → `validateRedisConfig()` must be wrapped in try/catch. ✅ Resolved.
2. **Same instance for API + worker?** No — separate Render services. ✅ Resolved.
3. **Cloudflare migration?** Deferred — keeping BullMQ on Render for now. ✅ Resolved.
