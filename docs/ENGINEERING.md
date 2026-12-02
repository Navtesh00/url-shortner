# Engineering notes

## Short-code generation & data model

| Field | Type | Constraints / purpose |
|-------|------|----------------------|
| `longURL` | String | Required, trimmed, ≤ 2,048 chars |
| `shortURL` | String | Required, unique, indexed; six-character code |
| `totalVisits` | Number | Defaults to `0` |
| `lastVisitedAt` | Date | `null` until a visit is recorded |
| `createdAt` / `updatedAt` | Date | Mongoose `timestamps: true` |

`customAlphabet` treats its argument as a literal character set — it does not expand ranges like `A-Z`. Pass the full alphabet explicitly:

```js
import { customAlphabet } from "nanoid";

const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"; // 62 chars
const generateCode = customAlphabet(alphabet, 6);
```

62⁶ = **56,800,235,584** possible six-character codes. The database `unique` index remains the final guard; creation retries on a duplicate-key conflict.

## Redis caching & visit processing

Redis accelerates URL resolution. MongoDB remains the persistent store.

| Key pattern | Value | Purpose |
|-------------|-------|---------|
| `{KEY_PREFIX}:url:{code}` | Cached long URL (string + TTL) | Resolve repeat redirects without a MongoDB read |
| `{KEY_PREFIX}:notFound:{code}` | Short-lived marker (string + TTL) | Stop repeated lookups for unknown codes |
| `{KEY_PREFIX}:buffer:{code}` | Aggregate visit counter | Accumulates visits without MongoDB writes |
| `{KEY_PREFIX}:dirty` | Set of codes with pending visits | Driven by the flush job |
| `{KEY_PREFIX}:flush:{code}` | Claimed counter pending a DB write | Short-lived safety copy during flush |
| `{KEY_PREFIX}:flush:lock:{code}` | Short-lived per-code lock | Prevents overlapping flushes |

Exact key names and TTLs live in `backend/src/services/url_cache_service.js`.

### Request behavior

1. Redirect checks Redis.
2. On miss, API queries MongoDB and caches the long URL.
3. API increments the per-code buffer and marks the code dirty in one Redis pipeline.
4. API emits `302` immediately. No BullMQ job and no MongoDB write happen per request.
5. Every 10 minutes the worker adds one deduplicated flush job.
6. An atomic Lua script claims dirty codes under a per-code lock, and a single `bulkWrite` applies the aggregated `$inc` to `totalVisits` plus `lastVisitedAt`.

Statistics can lag by up to the 10-minute flush interval. The worker must be running.

## Validation & error handling

Frontend (`lib/validators.ts`) and backend (`utils/validators.js`) share rules: accept absolute `http` / `https` URLs, reject malformed codes.

| Error source | HTTP response |
|--------------|---------------|
| `AppError` | Its own status code + message |
| MongoDB duplicate key (`11000`) | `409 Conflict` |
| Mongoose `CastError` | `400` with a readable message |
| Mongoose `ValidationError` | `400` with a validation message |
| Unhandled error | `500`; stack only in development |

```js
throw new AppError("Short URL not found", 404);
```

Constructor order is `(message, statusCode)`.

### SSRF note

URL syntax validation alone doesn't prevent SSRF. Block `localhost`, private ranges (`10/8`, `172.16/12`, `192.168/16`), and link-local (`169.254/16`) destinations.

## Dirty set iteration (write-behind flush)

The dirty set is read with `SMEMBERS` inside the Lua claim script, and codes stay in `dirty` until the `bulkWrite` succeeds. New visits arriving between the buffer rename and the DB write go into a fresh buffer; the atomic release script keeps the code dirty in that case so the next flush picks them up. A failed `bulkWrite` leaves the claimed count in `flush:{code}` with a bounded TTL, so a later flush merges it instead of losing it.
