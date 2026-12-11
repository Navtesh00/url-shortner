import client from "../config/redis.js";
import { logger } from "../utils/logger.js";

export const CACHE_TTL_SECONDS = 60 * 60 * 24;
export const CACHE_NOT_FOUND_TTL_SECONDS = 60 * 30;
export const CACHE_TTL_JITTER_RATIO = 0.1;
export const LOCK_TTL_MS = 2000;

// Strips trailing semicolons with a linear scan. The equivalent regex
// /;+$/ is super-linear because the engine retries the match at every
// position of a long semicolon run that ends in a non-semicolon.
const stripTrailingSemicolons = (value) => {
    let end = value.length;

    while (end > 0 && value[end - 1] === ";") {
        end -= 1;
    }

    return value.slice(0, end);
};

export const KEY_PREFIX = stripTrailingSemicolons(
    (process.env.KEY_PREFIX || "urlShortener:dev")
        .trim()
        .replace(/^["']/, "")
        .replace(/["']$/, "")
).trim() || "urlShortener:dev";

export const cacheKey = (code) => `${KEY_PREFIX}:url:${code}`;
export const cacheNotFoundKey = (code) => `${KEY_PREFIX}:notFound:${code}`;
export const bufferKey = (code) => `${KEY_PREFIX}:buffer:${code}`;
export const dirtyKey = `${KEY_PREFIX}:dirty`;
export const flushKey = (code) => `${KEY_PREFIX}:flush:${code}`;
export const lockKey = (code) => `${KEY_PREFIX}:lock:url:${code}`;

/** Adds ±10% jitter so keys created together do not expire together. */
const withJitter = (baseSeconds) =>
    Math.floor(
        baseSeconds *
            (1 - CACHE_TTL_JITTER_RATIO + Math.random() * 2 * CACHE_TTL_JITTER_RATIO)
    );

/** Stores the bare long URL string with a jittered TTL. Always sets EX. */
export const setCache = async (code, longURL) => {
    const key = cacheKey(code);
    await client.set(key, longURL, "EX", withJitter(CACHE_TTL_SECONDS));
}


/** Increments the buffer and marks the code dirty in one Redis round trip. */
export const bufferVisit = async (code) => {
    return client.pipeline()
        .incr(bufferKey(code))
        .sadd(dirtyKey, code)
        .exec();
}

/** Negative cache: returns true when the not-found marker exists. */
export const getCachedNotFoundUrl = async (code) => {
    const key = cacheNotFoundKey(code);
    return Boolean(await client.exists(key));
}

/** Negative cache: sets a short-lived marker. */
export const setCacheNotFoundUrl = async (code) => {
    const key = cacheNotFoundKey(code);
    await client.set(key, "1", "EX", withJitter(CACHE_NOT_FOUND_TTL_SECONDS));
}

/**
 * Single-flight lock for a cold cache entry. NX makes exactly one request
 * the filler; PX bounds how long a crashed filler can block the key.
 */
export const acquireLock = async (code, token) => {
    const result = await client.set(lockKey(code), token, "PX", LOCK_TTL_MS, "NX");
    return result === "OK";
}

const RELEASE_LOCK_SCRIPT = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
end
return 0
`;

/** Compare-and-delete so a slow filler cannot release a newer lock. */
export const releaseLock = async (code, token) => {
    return client.eval(RELEASE_LOCK_SCRIPT, 1, lockKey(code), token);
}

/** Reads the not-found marker and the cached URL in one Redis round trip. */
export const lookupUrl = async (code) => {
    try {
        const replies = await client.multi()
            .exists(cacheNotFoundKey(code))
            .get(cacheKey(code))
            .exec();

        const [notFoundError, notFoundValue] = replies[0];
        if (notFoundError) throw notFoundError;

        const [urlError, urlValue] = replies[1];
        if (urlError) {
            logger.error("Failed to get cached URL", urlError);
        }

        return {
            notFound: Boolean(notFoundValue),
            longURL: urlError ? null : (urlValue || null),
        };
    } catch(e) {
        logger.error("Failed to lookup URL", e);
        return {
            notFound: false,
            longURL: null,
        };

    }
}
