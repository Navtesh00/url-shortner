<div align="center">

# 🔗 URL Shortener

**Long URLs in. Short links out. Fast redirects, async analytics.**

A full-stack URL shortener — **Next.js** frontend, **Express** API, **MongoDB** persistence, **Redis** cache-first redirects, and **BullMQ** background visit tracking.

[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/API-Express-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Next.js](https://img.shields.io/badge/Web-Next.js-000000?logo=next.js&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/Frontend-TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MongoDB](https://img.shields.io/badge/Data-MongoDB-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Redis](https://img.shields.io/badge/Cache-Redis-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![BullMQ](https://img.shields.io/badge/Jobs-BullMQ-CB3837)](https://docs.bullmq.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-9CA3AF)](./LICENSE)

[🚀 Quick start](#-quick-start) · [🏗 Architecture](#️-architecture) · [📡 API](#-api-reference) · [🩺 Troubleshooting](#-troubleshooting) · [🗺 Roadmap](#️-roadmap)

</div>

> **TL;DR** — Start Mongo + Redis (`docker compose up -d`), run `npm install && npm run dev` in `backend/`, `cd worker && npm run dev` in a second terminal, then `npm install && npm run dev` in `frontend/`. Open [localhost:3000](http://localhost:3000).

> **Live API:** [snip-kw8s.onrender.com](https://snip-kw8s.onrender.com) — deployed in Singapore on Render's free tier, so the first request after idle may cold-start (~20 s).

<!-- <img src="docs/screenshots/home.png" alt="URL Shortener home page" width="780" /> -->

---

## 🚀 Why this project

URL shortening is a tiny product with genuinely interesting engineering behind it: safe input validation, collision-free identifiers, cache-first reads with single-flight fills, and asynchronous analytics. This repository shows how those parts fit together — keeping the redirect path independent from slower visit-count writes, so redirects never block on a database update.

---

## ⚡ Quick start

### Requirements

| Requirement | Notes |
|-------------|-------|
| Node.js 20+ | npm is bundled |
| MongoDB 6+ | Local or hosted (Atlas) |
| Redis 6+ | Local or hosted |
| Docker *(optional)* | Simplest way to run Mongo + Redis locally |

### 1. Start infrastructure

```bash
docker compose up -d
```

The included `docker-compose.yml` starts MongoDB 8 and Redis 7 (AOF on, `volatile-lru`, 256 MB cap).

### 2. Start the backend

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

API listens at `http://localhost:3001`.

### 3. Start the visit-counting worker

In a second terminal:

```bash
cd worker
npm run dev
```

> Without the worker, redirects still work — but visit counts won't increment.

### 4. Start the frontend

```bash
cd frontend
cp .env.local.example .env.local
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 5. Smoke-test the API

```bash
# Create
curl -X POST http://localhost:3001/api/url_shortener \
  -H "Content-Type: application/json" \
  -d '{"longURL":"https://www.example.com/articles/a-long-page"}'

# Stats (replace <code>)
curl http://localhost:3001/api/<code>/stats

# Redirect (replace <code>)
curl -i http://localhost:3001/<code>
```

---

## 🏗 Architecture

```mermaid
flowchart LR
    U[Browser] -->|UI and stats pages| W[Next.js frontend]
    W -->|/backend/* rewrite| A[Express API]
    U -->|Open short link| A
    A -->|Read or populate cache| R[(Redis)]
    A -->|Cache miss / persistence| M[(MongoDB)]
    A -->|Enqueue visit update| Q[BullMQ queue]
    Q -->|Processed asynchronously| WK[Visit worker]
    WK -->|Update visit data| M
```

The redirect resolves via Redis first, MongoDB on a miss. Concurrent misses for the same code are coalesced with a short Redis single-flight lock, and cache TTLs carry ±10% jitter so keys created together do not expire together. Unknown codes return `404` and may be negatively cached briefly. Visit counting is decoupled: the 302 returns immediately and the worker persists the increment.

### Short codes

New links use a 7-character base62 code derived from an atomic MongoDB counter (`counters` collection). The counter is never reused, so codes are collision-free without a pre-insert existence query. A fixed affine permutation hides the raw sequence — `0000001`, `0000002` never appear — while remaining a one-to-one mapping over 62⁷ (~3.5 trillion) values. The `shortURL` unique index stays as a backstop, and six-character codes created before this change still resolve.

`GET /health/db` pings MongoDB and reports `queryTimeMs`; `/health` is the lightweight liveness probe used by Render.

---

## 📡 API reference

**Local API base:** `http://localhost:3001`  
**Frontend proxy base:** `http://localhost:3000/backend`

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/url_shortener` | Create a short link |
| `GET` | `/api/:code/stats` | Retrieve a link's statistics |
| `GET` | `/:code` | Redirect to the original URL |
| `GET` | `/health` | Liveness probe |

All errors share one shape: `{ "message": "..." }`.

**Create:** `POST /api/url_shortener` with `{ "longURL": "https://..." }` → `201` with `{ message, url }`.

**Stats:** `GET /api/:code/stats` → `200` with `{ message, url }` where `url` includes `totalVisits` and `lastVisitedAt`.

**Redirect:** `GET /:code` → `302` to the original URL, or `404` if unknown.

Visit totals are eventually consistent — they update asynchronously via the worker.

---

## 📁 Project structure

```
url-shortener-api/
├── backend/
│   ├── server.js          # API entry point
│   ├── src/
│   │   ├── app.js         # Express app setup
│   │   ├── config/        # MongoDB, Redis, BullMQ connections
│   │   ├── controllers/   # Request handling & response shaping
│   │   ├── middleware/    # Central error handling
│   │   ├── models/        # Mongoose URL + short-code counter models
│   │   ├── routes/        # API & redirect routes
│   │   ├── services/      # URL creation, lookup, cache, visit logic
│   │   └── utils/         # Validators & application errors
│   ├── tests/             # Jest unit tests
│   ├── load-test.js       # k6 warm-cache (cache-hit) benchmark
│   ├── load-test-cold.js  # k6 cold-cache (distinct-key miss) benchmark
│   └── seed-cold-codes.js # Seeds distinct codes for the cold benchmark
├── worker/
│   ├── worker.js          # Visit-counting worker entry point
│   ├── src/               # Flush worker, scheduler, Mongo/Redis config
│   └── railway.toml       # Railway service config
├── frontend/
│   ├── next.config.ts     # Next.js rewrites (/backend/* → API)
│   └── src/
│       ├── app/           # Home, shorten, stats pages
│       ├── components/    # Forms, statistics, UI
│       └── lib/           # API client, validators, formatting
├── docs/
│   ├── ENGINEERING.md     # Deep-dive: cache, flush, validation, dirty set
│   └── FAQ.md             # FAQ and glossary
├── docker-compose.yml     # Mongo + Redis for local dev
└── PRD.md                 # V1 product specification
```

---

## 🧪 Scripts and testing

### Backend

| Command | Purpose |
|---------|---------|
| `npm start` | Production API |
| `npm run dev` | API with auto-restart |
| `npm test` | Jest unit tests |
| `node seed-cold-codes.js --count 10000` | Seed distinct codes for the cold-cache benchmark |
| `k6 run -e BASE_URL=http://localhost:3001 load-test-cold.js` | Cold-cache (distinct-key miss) k6 benchmark |

### Worker

| Command | Purpose |
|---------|---------|
| `npm start` | Production visit worker (Railway) |
| `npm run dev` | Worker with auto-restart |

### Frontend

| Command | Purpose |
|---------|---------|
| `npm run dev` | Next.js dev server |
| `npm run build` | Production build |
| `npm start` | Serve production build |
| `npm run lint` | Lint |

Backend unit tests live in `backend/tests/unit/`. Run `npm test` from `backend/` to execute them. The suite is **100 tests across 11 files with ~94.3% line coverage**; CI enforces a 70% threshold. Deep-dive engineering notes (cache keys, flush algorithm, validation rules) are in `docs/ENGINEERING.md`.

### Performance

#### Warm-cache redirects (cache-hit path)

Redirect load test (`backend/load-test.js`, k6, 50 VUs, 4-minute ramp — `FULL=1 k6 run load-test.js`) against a **local** backend and local Redis, resolving one warm 7-character code. The default ramp is a shorter smoke run.

| Metric | Result |
|--------|--------|
| Requests | 174,744 |
| Throughput | 728 req/s |
| p95 latency | 54.89 ms |
| Failed requests | 0% |
| 302 check pass rate | 100% |

Measured on an idle 8 GB laptop. Benchmarks are host-sensitive: a later re-run on the same machine under heavy CPU/memory load dropped to 49,945 requests / 208 req/s / p95 261 ms, still with 0% failures. A fresh 80-second run on the committed 7-character code reproduced 713.5 req/s at p95 55.14 ms (57,079 requests, 0% failed, 100% of 302 checks), confirming the counter/single-flight work is performance-neutral on the cache-hit path. Treat the numbers as relative, not as a production capacity claim.

Because the test resolves one **warm** code, every request is served from Redis and the database is never read — the hit path returns before `Url.findOne`. That is the cache-aside property, not the new lock. On the live Singapore deployment, warm redirects measured 193–222 ms and `/health` 146–259 ms from India through Cloudflare; the first request after idle cold-starts in ~20–23 s on Render's free tier.

#### Cold-cache redirects (cache-miss path)

The warm run never touches MongoDB, so it says nothing about the other half of the system. The cold benchmark measures exactly that: every request is a **distinct** code, so Redis misses, the request takes the per-key lock, reads MongoDB once and fills the cache. Seed N codes, flush Redis, then hit each code exactly once:

```bash
cd backend
node seed-cold-codes.js --count 10000     # Z000000 .. Z0002bH, longURL = https://example.com/cold-bench
docker compose exec redis redis-cli FLUSHDB  # clear the local Redis keyspace (dev only)
k6 run -e BASE_URL=http://localhost:3001 -e ITERATIONS=10000 -e VUS=50 load-test-cold.js
node seed-cold-codes.js --cleanup         # optional: remove the seeded rows
```

`load-test-cold.js` uses the `shared-iterations` executor and maps `exec.scenario.iterationInTest` to a unique code, so no code can be requested twice. Confirmed after the run: `redis-cli --scan --pattern 'urlShortener:dev:url:*'` returned exactly **10,000** keys and the not-found pattern returned **0** — every request was a real miss, not a repeated hit. `--start` / `START_INDEX` shifts the code range, and seeded rows share one `longURL` so `--cleanup` only removes benchmark data.

| Metric | Result |
|--------|--------|
| Requests | 10,000 (10,000 distinct cold codes) |
| Throughput | 79.8 req/s |
| Median latency | 607.93 ms |
| p95 latency | 845.29 ms |
| Failed requests | 0% |
| 302 check pass rate | 100% |

Same host and same 50 VUs: the cold path is roughly **9× slower** than the warm path, and that gap is the point — the cache is what makes 728 req/s possible. Two caveats keep this honest. First, the API reads **MongoDB Atlas over the WAN** while Redis is on the same host, with a 10-connection pool, so the number is dominated by network and database round trips rather than CPU. Second, 10,000 *different* keys get no single-flight benefit: the lock is per code, so this is the worst case (N cold keys = N reads), not a demonstration of stampede collapse. Local measurements, not production capacity.

---

## 🎤 Design decisions & interview talking points

These are the trade-offs behind the code, phrased the way I'd defend them in a review or interview.

- **Why cache-aside instead of reading Mongo on every redirect?** Redirects are read-heavy, so a cache hit must avoid the database entirely. `lookupUrl` does one Redis `MULTI` (`EXISTS notFound:<code>` + `GET url:<code>`); on a hit the handler returns before `Url.findOne` is ever reached. Misses populate Redis with a jittered TTL, and unknown codes get a short negative marker so repeated bad lookups don't hammer Mongo.

- **Why a counter plus an affine map instead of random codes?** Random codes need a pre-insert existence check or a retry loop that gets hotter as the table fills. An atomic `findOneAndUpdate({ $inc: { seq: 1 } })` on one counter document gives every instance a distinct sequence with no coordination, and `(seq * 1_000_003 + 1_592_319_540) mod 62^7` maps it bijectively to a 7-character base62 code — collision-free by construction. Honest limits: the map is obfuscation, not secrecy (it's reversible and published), it leaks creation order, and the single counter document is a write hotspot at very high create rates.

- **What does the single-flight lock actually buy?** On a cold code, `SET lock:url:<code> <uuid> NX PX 2000` lets exactly one request read Mongo and fill the cache while the rest poll for up to 200 ms, then fall through if the filler is slow. Release is a Lua compare-and-delete so a slow filler can't delete a newer lock. It is **per code**: it collapses a burst on *one* cold key and does nothing for N different cold keys. It reduces a stampede; it does not prove a single read.

- **How are visits counted without a write per redirect?** Each redirect pipelines a Redis `INCR buffer:<code>` + `SADD dirty <code>`, and the 302 never waits on a database write. Every ~10 minutes the worker claims dirty codes with an atomic Lua script and applies the aggregated counts in one `bulkWrite`. The price is eventual consistency: stats can lag one flush window, and counts living in Redis are lost if Redis dies before a flush.

- **Why jitter the TTLs, and what if Redis dies?** `±10%` jitter stops keys written together from expiring together and re-stampeding Mongo. Every hot-path Redis call is wrapped, so a Redis outage degrades to Mongo reads instead of 500s. The cost is honest too: with Redis down, the cache gives no protection at all, so that's a load-shedding risk, not just latency.

- **What was the redirect bug?** Redirects answered `200` instead of `302`, so browsers rendered the body instead of navigating and the short link looked broken. The fix is `res.redirect(302, longURL)`, and the regression test asserts `res.redirect` is called with `302` (and not called on 400/404).

- **What do the k6 benchmarks prove?** Two scripts bracket the system. `load-test.js` hits one **warm** code with redirects disabled (`maxRedirects: 0`) so it observes the 302 directly: 728 req/s at p95 54.89 ms locally. `load-test-cold.js` hits **10,000 distinct codes once each** (`shared-iterations` + `iterationInTest`), so every request misses, takes the per-key lock, reads Mongo and fills: 79.8 req/s at p95 845.29 ms on the same host, 0% failed. Together they measure the hit and miss paths, not production capacity — neither covers the worker flush, database query counts, or graceful shutdown.

- **Why is the cold number ~9× slower?** Because it is the worst case by design: 10,000 different keys get no single-flight coalescing (the lock is per code), and the Mongo read crosses the WAN to Atlas while Redis is local, through a 10-connection pool. That is the cost the cache is hiding. The honest claim is "warm hits avoid Mongo; cold misses pay for it" — the benchmark quantifies the gap instead of arguing about it.

- **How much does the database do for 1,000 redirects?** For the same **warm** code: **0 Mongo reads** (the hit path returns before `Url.findOne`) and **0 per-request writes** (buffered in Redis, one `bulkWrite` per flush window). For a **cold** burst on that one code: one request fills and the rest poll, so it coalesces *toward* one read — design intent, not a hard guarantee (a slow fill or lock timeout falls through). For 1,000 **different** cold codes: 1,000 reads. The precise claim is "warm hits do zero DB reads; writes are batched; a single cold key coalesces toward one read" — not the ambiguous "1,000 requests, 1 query".

- **Known gaps before production:** SSRF validation blocks private/reserved IP literals but does not resolve hostnames (so `localhost`/DNS rebinding can bypass), stats are eventually consistent, the counter is a single document, the lock is per-code and time-boxed, and graceful shutdown doesn't drain Redis/BullMQ yet. These are listed in the hardening checklist below.

---

## 🚢 Deployment and security

The API is live at `https://snip-kw8s.onrender.com` (Render, Singapore), with the visit worker on Railway and hosted MongoDB/Redis.

Before exposing publicly:

- Set `BACKEND_URL` (Next.js `/backend/*` rewrite) and `NEXT_PUBLIC_API_URL` (copyable short links) to the public API origin, then rebuild the frontend.
- Set `FRONTEND_ORIGIN` on Render to the deployed frontend origin.
- Configure production CORS to allow only trusted frontend origins.
- Use HTTPS for all public traffic, and TLS for MongoDB / Redis where supported.
- Store credentials in your host's secret manager — never commit `.env`.
- Deploy the API to Render (`render.yaml`) and the worker to Railway (`worker/railway.toml`) as separate services.
- Keep the API, Redis and MongoDB in the same region. Render cannot move an existing service between regions; create a new service and update `RENDER_DEPLOY_HOOK_URL`.
- Enable Redis persistence (`appendonly yes`) if visit counts must survive restarts.

### Hardening checklist

- [x] `helmet` — security headers
- [x] `express-rate-limit` — protect `POST /api/url_shortener` and stats lookups
- [x] `compression` — response gzip
- [ ] Graceful shutdown — Mongo + scheduler are closed, but Redis/BullMQ are not yet drained
- [ ] SSRF guard — private/reserved IP literals are blocked, but hostnames are not resolved (so `localhost` and DNS rebinding still bypass it)
- [x] `/health` and `/health/db` endpoints
- [x] BullMQ retry / exponential backoff; failed jobs are retained (`removeOnFail: false`) as a DLQ

Short links can redirect users to arbitrary destinations. Syntax validation alone doesn't guarantee a destination is safe — plan for reporting / takedown flows if this service is public.

---

## 🩺 Troubleshooting

| Symptom | Likely cause | What to check |
|---------|-------------|---------------|
| MongoDB connection refused | Mongo stopped / bad `MONGO_URI` | Start Mongo; verify URI; whitelist IP in Atlas |
| Redis connection refused on `6379` | Redis stopped / wrong host or port | Check `REDIS_HOST`, `REDIS_PORT` |
| `EADDRINUSE :::3001` | Port already in use | Stop the other process or change `PORT` |
| Frontend can't reach the API | Rewrite target wrong | Verify `BACKEND_URL` and `/backend/*` rewrite |
| Short link 404s | Typo / unknown code / negative cache | Codes are 6 or 7 characters and case-sensitive; wait for the negative-cache TTL |
| Visit total doesn't change | Worker not running | Start `npm run worker`; allow a moment for async updates |
| Deployed short link points at `localhost` | `NEXT_PUBLIC_API_URL` not set | Set it to the deployed API origin and rebuild |
| `401` / CORS errors after deploy | CORS not configured | Allow the exact frontend origin in the API's CORS config |

---

## 🗺️ Roadmap

- [x] **P0** — Automated unit tests and CI workflow (100 tests, 94.3% lines)
- [x] **P0** — `/health` endpoint and graceful shutdown (Mongo; Redis/BullMQ drain still open)
- [x] **P0** — Rate limiting on `POST /api/url_shortener` and stats lookups
- [ ] **P1** — OpenAPI spec served at `/docs`
- [ ] **P1** — Custom short codes / branded aliases
- [ ] **P2** — Link expiry and automatic deletion
- [ ] **P2** — Per-day and per-country analytics
- [ ] **P3** — Click-data export (CSV)

---

## 🤝 Contributing

Contributions welcome. Workflow:

1. Open or check an issue describing the change.
2. Branch: `feat/custom-alias`, `fix/redirect-cache`, `docs/env-examples`, …
3. Keep API changes inside the existing **Routes → Controllers → Services** layers.
4. Keep frontend and backend validation rules aligned.
5. Run lint / build / tests locally, and smoke-test the full create → redirect → stats flow.
6. Open a PR with a concise summary, test notes, and screenshots for UI changes.

**Commit convention:** Conventional Commits — `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`.

**Don't commit:** `.env`, credentials, `node_modules`, `.next`, `dist`.

---

## 🙏 Acknowledgements

- [BullMQ](https://docs.bullmq.io/) — background jobs
- [shadcn/ui](https://ui.shadcn.com/) — component primitives
- [Lucide](https://lucide.dev/) — icons
- [Mermaid](https://mermaid.js.org/) — architecture diagrams

---

## 📄 License

Licensed under the **MIT License** — see [`LICENSE`](./LICENSE).
