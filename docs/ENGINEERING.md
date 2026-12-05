# Engineering notes

## Short-code generation & data model

| Field | Type | Constraints / purpose |
|-------|------|----------------------|
| `longURL` | String | Required, trimmed, ≤ 2,048 chars |
| `shortURL` | String | Required, unique, indexed; 6 or 7 characters (legacy 6, new 7) |
| `totalVisits` | Number | Defaults to `0` |
| `lastVisitedAt` | Date | `null` until a visit is recorded |
| `createdAt` / `updatedAt` | Date | Mongoose `timestamps: true` |

New codes come from a single MongoDB counter document, `{ _id: "shortCode", seq }`. `findOneAndUpdate` with `$inc` is atomic, so multiple API instances can allocate concurrently without collisions. Gaps are fine (a failed insert burns a sequence number); reuse is not.

```js
const counter = await Counter.findOneAndUpdate(
  { _id: "shortCode" },
  { $inc: { seq: 1 } },
  { upsert: true, returnDocument: "after" }
);
const code = encodeSeq(counter.seq); // 7-character base62
```

`encodeSeq` is a bijective affine map over `[0, 62^7)`:

```
encoded = (seq * 1_000_003 + 1_592_319_540) mod 62^7
```

`1_000_003` is coprime with `62^7` (`2^7 * 31^7`), so distinct sequence numbers always produce distinct codes. The multiplier/offset hide the raw counter (`0000001` never appears) but are **not** cryptographic; if non-enumerability matters, replace the affine map with a keyed Feistel/FPE permutation over the same space.

62⁷ = **3,521,614,606,208** possible codes. Because new codes are 7 characters and legacy codes are 6, the two sets cannot collide and creation needs no pre-insert existence query. The `shortURL` unique index remains the final guard; a duplicate triggers a fresh sequence allocation rather than retrying the same code.

## Redis caching & visit processing

Redis accelerates URL resolution. MongoDB remains the persistent store.

| Key pattern | Value | Purpose |
|-------------|-------|---------|
| `{KEY_PREFIX}:url:{code}` | Cached long URL (string + jittered TTL) | Resolve repeat redirects without a MongoDB read |
| `{KEY_PREFIX}:notFound:{code}` | Short-lived marker (string + jittered TTL) | Stop repeated lookups for unknown codes |
| `{KEY_PREFIX}:lock:url:{code}` | Random token (`PX` 2 s) | Single-flight lock for a cold cache entry |
| `{KEY_PREFIX}:buffer:{code}` | Aggregate visit counter | Accumulates visits without MongoDB writes |
| `{KEY_PREFIX}:dirty` | Set of codes with pending visits | Driven by the flush job |
| `{KEY_PREFIX}:flush:{code}` | Claimed counter pending a DB write | Short-lived safety copy during flush |
| `{KEY_PREFIX}:flush:lock:{code}` | Short-lived per-code lock | Prevents overlapping flushes |

Exact key names and TTLs live in `backend/src/services/url_cache_service.js`.

### Request behavior

1. Redirect checks the negative marker and the cached URL in one Redis `MULTI`.
2. On a miss, the request tries `SET lock:url:{code} <token> NX PX 2000`.
3. The lock winner double-checks the cache, queries MongoDB, and caches the long URL with a jittered TTL.
4. A loser polls the cache for up to 200 ms, then falls through to MongoDB (fail-open) if the winner is slow.
5. Every cache write is best-effort: a Redis failure logs and falls back to MongoDB instead of turning a redirect into a 500.
6. API increments the per-code buffer and marks the code dirty in one Redis pipeline.
7. API emits `302` immediately. No BullMQ job and no MongoDB write happen per request.
8. Every 10 minutes the worker adds one deduplicated flush job.
9. An atomic Lua script claims dirty codes under a per-code lock, and a single `bulkWrite` applies the aggregated `$inc` to `totalVisits` plus `lastVisitedAt`.

The lock is never touched on a cache hit, so steady-state redirects pay no extra Redis round trip. TTL jitter is ±10% on both the 24-hour URL cache and the 30-minute negative cache.

Statistics can lag by up to the 10-minute flush interval. The worker must be running.

## Validation & error handling

Frontend (`lib/validators.ts`) and backend (`utils/validators.js`) share rules: accept absolute `http` / `https` URLs and 6- or 7-character alphanumeric codes (6 only for legacy links).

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

URL syntax validation alone doesn't prevent SSRF. `isValidUrl` rejects private/reserved IP **literals** (`127/8`, `10/8`, `172.16/12`, `192.168/16`, `169.254/16`, CGNAT, IPv6 loopback/ULA/link-local, multicast). It does **not** resolve hostnames, so `localhost` or a DNS-rebinding domain can still reach an internal address. A complete guard resolves the host, rejects private answers, and pins the resolved IP for the request.

## Dirty set iteration (write-behind flush)

The dirty set is read with `SMEMBERS` inside the Lua claim script, and codes stay in `dirty` until the `bulkWrite` succeeds. New visits arriving between the buffer rename and the DB write go into a fresh buffer; the atomic release script keeps the code dirty in that case so the next flush picks them up. A failed `bulkWrite` leaves the claimed count in `flush:{code}` with a bounded TTL, so a later flush merges it instead of losing it.
