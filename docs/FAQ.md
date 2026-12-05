# FAQ and glossary

## FAQ

**Can I choose a custom short code?**

Not yet. Custom aliases are on the roadmap.

**Do links expire?**

Not in V1. Expiry + auto-deletion are on the roadmap.

**Are visits deduplicated?**

No — each redirect increments the count, including your own tests.

**What analytics are collected?**

Only `totalVisits` and `lastVisitedAt`. Per-day, country, referrer, and user-agent analytics are not part of V1.

**Is there authentication?**

No — the V1 API is public and unauthenticated. Creation is rate-limited to 10 requests/minute per IP and stats lookups to 30.

## Glossary

| Term | Meaning |
|------|---------|
| Cache hit | Redis already holds the URL record for the requested code. |
| Cache miss | No Redis record → API falls back to MongoDB. |
| Single-flight lock | A short Redis `NX` lock so only one request refills a cold code while others wait briefly. |
| TTL jitter | Randomizing expiry by ±10% so keys written together do not all expire together. |
| Negative caching | Brief caching of a not-found result to avoid repeated DB lookups. |
| Asynchronous visit update | Redirect returns without waiting for the visit write to persist. |
| Eventual consistency | Statistics become accurate shortly after the redirect, not within the same request. |
