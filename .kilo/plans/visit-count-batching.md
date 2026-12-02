# Plan: Write-Behind Visit-Count Batching

## Goal
Replace the per-visit BullMQ job enqueue path with a write-behind buffer: redirect path INCRs a Redis buffer key + SADD to a dirty set (no Mongo, no per-visit job); a scheduled BullMQ flush job drains the dirty set every 10 minutes, atomically transferring each code's buffer to MongoDB via RENAME + $inc.

## Git workflow
- Create branch `kilo` from current `main`.
- All implementation work happens on `kilo`.
- All commits and pushes go to `kilo`.
- Do NOT merge to `main` until inspected and approved.

## Design decisions (already resolved)

| Decision | Value |
|---|---|
| Buffer Redis instance | Single shared Redis instance (no separate instance yet) |
| Buffer keys | `buffer:{code}` (string counter), `dirty` (set of pending codes), `flush:{code}:{jobId}` (RENAME target), `flush:lock:{code}` (per-code lock) |
| Flush trigger | BullMQ repeatable job on `visit-jobs`, every 10 minutes |
| Optional trigger | Threshold flush when `buffer:{code}` crosses a high threshold, same deterministic jobId |
| JobId determinism | Per code per 10-min window: `flush:{code}:{windowStart}` (idempotent retries) |
| Overlap protection | `SET flush:lock:{code} <jobId> NX PX 60000` per-code lock |
| Idempotency | At-least-once; small double-count window accepted |
| Buffer config | AOF `appendfsync everysec`, `maxmemory-policy noeviction`, startup fail-fast if `appendonly != yes` |

## Files to create

### `backend/src/services/visit_buffer_service.js` (NEW)
- `bufferVisit(code)`: Redis pipeline `INCR buffer:{code}` + `SADD dirty {code}`
- Called from `redirectToLongUrl` after `resolveLongUrl` succeeds, before `res.redirect(302)`
- No MongoDB access, no BullMQ enqueue

### `backend/src/services/visit_flush_service.js` (NEW)
- `drainDirtyCodes(jobId)`: main flush logic
  1. `SPOP dirty <count>` to atomically pop pending codes from dirty set
  2. For each code:
     - Acquire per-code lock: `SET flush:lock:{code} <jobId> NX PX 60000`; skip if lock fails (another flush owns it)
     - `RENAME buffer:{code} flush:{code}:{jobId}` (atomic ownership transfer; skip if source missing)
     - `GET flush:{code}:{jobId}` to read the buffered visit count
     - `Url.findOneAndUpdate({ shortURL: code }, { $inc: { totalVisits: <count> } })` in MongoDB
     - `DEL flush:{code}:{jobId}`
     - `SREM dirty {code}` (belt-and-suspenders; SPOP already removed it)
     - Release lock (it expires via PX 60s anyway)
  3. Log batch size, drain latency, retry count
  4. Update "last successful flush" timestamp (in-memory on worker, or Redis key)
- `enqueueThresholdFlush(code, jobId)`: immediate flush if buffer crosses threshold, uses same deterministic jobId to avoid racing scheduled flush

### `backend/src/workers/flush_worker.js` (NEW)
- BullMQ Worker on `visit-jobs` queue, processor `processFlushJob`
- Concurrency 10 (same as before)
- Processor calls `drainDirtyCodes(jobId)`
- `on("completed")` / `on("failed")` logging with retry count

### `backend/src/workers/index.js` (MODIFY)
- Replace `visitWorker` (per-visit processor) with `flushWorker` (batch processor)
- Schedule repeatable job: `visitJobsQueue.add("flush-visits", {}, { repeat: { every: 600000 } })` on worker start
- Remove `visit_job_producer` import

### `backend/src/jobs/job_names.js` (MODIFY)
- Keep `UPDATE_VISIT_COUNT` (remove or mark deprecated)
- Add `FLUSH_VISITS = "flush-visits"`

## Files to modify

### `backend/src/controllers/url_controllers.js`
- Remove `import { enqueueVisitJob } from "../jobs/visit_job_producer.js"`
- In `redirectToLongUrl`: after `resolveLongUrl` succeeds, call `bufferVisit(code)` (pipeline INCR + SADD), `.catch(() => {})` — fire-and-forget, never blocks the 302
- Remove `urlId` from job data (no longer needed)

### `backend/src/config/bullMQ.js`
- Add `maxRetriesPerRequest: null` to the ioredis client options (fixes BullMQ 6 startup rejection noted in AGENTS.md)
- Keep `visit-jobs` queue config (attempts 2, backoff fixed 2000ms, removeOnComplete true, removeOnFail false)

### `backend/src/config/redis.js`
- Add `maxRetriesPerRequest: null` to Redis client options
- Add startup health check: after client connects, run `CONFIG GET appendonly`; if not `yes`, throw/fail fast
- Add `CONFIG GET maxmemory-policy` check; log warning if not `noeviction`

### `backend/package.json`
- No script changes needed (worker already exists via `npm run worker` / `npm run worker:dev`)
- Ensure `bullmq` dependency remains

## Files to remove

### `backend/src/jobs/visit_job_producer.js` (REMOVE)
- No longer needed; per-visit enqueue eliminated

### `backend/src/workers/visit_worker.js` (REMOVE)
- Replaced by `flush_worker.js`

## Tests to create (required before merge)

### `backend/tests/unit/visit_flush.test.js`
- **Crash-and-retry**: mock `RENAME` succeeds, Mongo `$inc` throws, worker retries with same deterministic jobId — `flush:{code}:{jobId}` still exists, retry completes without double-count (or accepts documented small double window)
- **Concurrent scheduled + threshold flush**: same code, same jobId, two flushes — second flush's `RENAME` fails (source gone) or lock `SET NX` fails; no double-drain, no lost drain
- **Redis eviction**: buffer key missing when flush runs (evicted) — `RENAME` fails gracefully, code remains in dirty set for next flush
- **Mongo $inc failure mid-batch**: `findOneAndUpdate` throws — flush key preserved, retry completes, no count loss

### `backend/tests/unit/visit_buffer.test.js`
- `bufferVisit` calls `INCR buffer:{code}` and `SADD dirty {code}`
- Pipeline used (both commands in one pipeline)

## Ops / documentation

- Update `AGENTS.md`: redirect no longer enqueues per-visit job; redirect path is buffer INCR + SADD only; worker is now a scheduled flush worker; visit counts are eventually consistent (lag ≤ 10 min flush interval + ~1s AOF window)
- Update `WORKFLOW.md` redirect flow section: remove `touchVisits` reference, replace with buffer INCR + dirty set
- Update `README.md`: visit-count architecture section, eventually consistent note
- Add `backend/.env.example` entries: `BUFFER_FLUSH_INTERVAL_MS=600000`, `BUFFER_HIGH_THRESHOLD=1000` (optional threshold env)
- Logging: batch size, drain latency (ms), retry count per job, last successful flush timestamp (Redis key `flush:lastSuccessful` or in-memory)

## Edge cases / risks

| Risk | Mitigation |
|---|---|
| Double-count on crash after $inc but before DEL flush key | Deterministic jobId + flush key persistence; retry re-$incs (small accepted double window) |
| Concurrent scheduled + threshold flush | Deterministic jobId + `RENAME` fails if source gone + `SET NX` lock |
| Buffer Redis eviction (noeviction prevents this) | If it happens anyway, `RENAME` fails gracefully, code stays in dirty set |
| Dirty set grows unbounded if flush worker down | Codes accumulate in dirty set; flushed on next worker start |
| `buffer:{code}` missing at flush time (evicted or never set) | `RENAME` fails, code skipped, remains in dirty set |

## Validation
- `npm test` (jest) must pass all suites including new flush + buffer tests
- `npm run dev` (backend) starts without Redis errors (AOF/noeviction check is informational, not blocking in dev unless configured)
- `npm run worker` starts and schedules repeatable flush job
- Redirect returns 302 without waiting for MongoDB or BullMQ

## Out of scope (for now)
- Separate buffer Redis instance
- Buffer Redis `appendonly` enforcement at startup (fail-fast check added but instance config is ops responsibility)
- Threshold flush env wiring (code structure included, env var optional)
- Frontend changes (none needed)
