import client from "../config/redis.js";
import { logger } from "../utils/logger.js";

const CACHE_TTL_SECONDS = 60 * 60 * 24;
const CACHE_NOT_FOUND_TTL_SECONDS = 60 * 30;

export const KEY_PREFIX = (process.env.KEY_PREFIX || "urlShortener:dev")
    .trim()
    .replace(/^["']/, "")
    .replace(/["']$/, "")
    .replace(/;+$/, "")
    .trim() || "urlShortener:dev";

export const cacheKey = (code) => `${KEY_PREFIX}:url:${code}`;
export const cacheNotFoundKey = (code) => `${KEY_PREFIX}:notFound:${code}`;
export const bufferKey = (code) => `${KEY_PREFIX}:buffer:${code}`;
export const dirtyKey = `${KEY_PREFIX}:dirty`;
export const flushKey = (code) => `${KEY_PREFIX}:flush:${code}`;

/** Returns the bare long URL string (or null), never JSON. */
export const getCachedUrl = async (code) => {
    const key = cacheKey(code);
    const raw = await client.get(key);
    if (!raw) return null;
    return raw;
}

/** Stores the bare long URL string with a TTL. Always sets EX. */
export const setCache = async (code, longURL) => {
    const key = cacheKey(code);
    await client.set(key, longURL, "EX", CACHE_TTL_SECONDS);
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
    await client.set(key, "1", "EX", CACHE_NOT_FOUND_TTL_SECONDS);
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
