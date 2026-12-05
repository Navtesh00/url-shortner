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
│   └── tests/             # Jest unit tests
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

Backend unit tests live in `backend/tests/unit/`. Run `npm test` from `backend/` to execute them. The suite is **102 tests across 11 files with ~94.4% line coverage**; CI enforces a 70% threshold. Deep-dive engineering notes (cache keys, flush algorithm, validation rules) are in `docs/ENGINEERING.md`.

### Performance

Redirect load test (`backend/load-test.js`, k6, 50 VUs, 4-minute ramp — `FULL=1 k6 run load-test.js`) against a **local** backend and local Redis, resolving one warm 7-character code. The default ramp is a shorter smoke run.

| Metric | Result |
|--------|--------|
| Requests | 174,744 |
| Throughput | 728 req/s |
| p95 latency | 54.89 ms |
| Failed requests | 0% |
| 302 check pass rate | 100% |

Measured on an idle 8 GB laptop. Benchmarks are host-sensitive: a later re-run on the same machine under heavy CPU/memory load dropped to 49,945 requests / 208 req/s / p95 261 ms, still with 0% failures. Treat the numbers as relative, not as a production capacity claim.

This measures the cached redirect path, not cache misses or production. On the live Singapore deployment, warm redirects measured 193–222 ms and `/health` 146–259 ms from India through Cloudflare; the first request after idle cold-starts in ~20–23 s on Render's free tier.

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

- [x] **P0** — Automated unit tests and CI workflow (102 tests, 94.4% lines)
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
