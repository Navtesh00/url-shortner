import { randomUUID } from "node:crypto";
import Url from "../models/url_models.js";
import { allocateSeq, encodeSeq } from "./short_code.js";
import { isValidCode } from "../utils/validators.js";
import { AppError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import {
    lookupUrl,
    setCache,
    getCachedNotFoundUrl,
    setCacheNotFoundUrl,
    bufferVisit,
    acquireLock,
    releaseLock,
} from "./url_cache_service.js";

const MAX_RETRIES = 5;
const LOCK_WAIT_MS = 200;
const LOCK_POLL_MS = 25;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const safeBufferVisit = async (code) => {
    try {
        await bufferVisit(code);
    } catch (err) {
        logger.error("Failed to buffer visit", err);
    }
};

const safeSetCache = async (code, longURL) => {
    try {
        await setCache(code, longURL);
    } catch (err) {
        logger.error("Failed to set cached URL", err);
    }
};

const safeLookup = async (code) => {
    try {
        return await lookupUrl(code);
    } catch (err) {
        logger.error("Failed to lookup URL", err);
        return { notFound: false, longURL: null };
    }
};

const safeSetCacheNotFound = async (code) => {
    try {
        await setCacheNotFoundUrl(code);
    } catch (err) {
        logger.error("Failed to set not-found cache", err);
    }
};

const safeGetCachedNotFound = async (code) => {
    try {
        return await getCachedNotFoundUrl(code);
    } catch (err) {
        logger.error("Failed to read not-found cache", err);
        return false;
    }
};

export const createShortUrl = async (longURL) => {
    for (let i = 0; i < MAX_RETRIES; i++) {
        const seq = await allocateSeq();
        const shortURL = encodeSeq(seq);

        try {
            return await Url.create({ longURL, shortURL });
        } catch (error) {
            if (error.code !== 11000) {
                throw error;
            }
            // A duplicate means the counter moved backwards (for example after
            // a restore). Keep the sequence and allocate a fresh value.
            logger.warn("Short code collision; retrying with a fresh sequence", { shortURL });
        }
    }

    throw new AppError("Failed to create short URL", 500);
};

const assertValidCode = (code) => {
    if (!isValidCode(code)) {
        throw new AppError("Please provide a valid code", 400);
    }
};

/** Throws on a negative-cache hit; otherwise returns the cached URL or null. */
const cachedLongUrlOrThrow = async (code) => {
    const lookup = await safeLookup(code);

    if (lookup.notFound) {
        throw new AppError("Not found URL", 404);
    }

    return lookup.longURL;
};

const recordVisitAndReturn = async (code, longURL) => {
    await safeBufferVisit(code);
    return longURL;
};

const tryAcquireLock = async (code, token) => {
    try {
        return (await acquireLock(code, token)) ? "acquired" : "busy";
    } catch (err) {
        logger.error("Failed to acquire URL cache lock", err);
        return "error";
    }
};

/** Polls briefly for the lock holder's cache fill; null when it is too slow. */
const waitForCacheFill = async (code) => {
    const deadline = Date.now() + LOCK_WAIT_MS;

    while (Date.now() < deadline) {
        await sleep(LOCK_POLL_MS);

        const filled = await cachedLongUrlOrThrow(code);

        if (filled) {
            return filled;
        }
    }

    return null;
};

/**
 * Resolves from cache while a lock attempt is in flight, or returns null so
 * the caller falls through to MongoDB. The holder is slow rather than the
 * request waiting longer past LOCK_WAIT_MS.
 */
const resolveViaLock = async (code, lockState) => {
    if (lockState === "acquired") {
        // Double-check: another request may have filled the cache between
        // the first lookup and the lock acquisition.
        const rechecked = await cachedLongUrlOrThrow(code);
        return rechecked ? recordVisitAndReturn(code, rechecked) : null;
    }

    if (lockState === "busy") {
        const filled = await waitForCacheFill(code);
        return filled ? recordVisitAndReturn(code, filled) : null;
    }

    return null;
};

const loadLongUrlFromMongo = async (code) => {
    const url = await Url.findOne({ shortURL: code });

    if (!url) {
        await safeSetCacheNotFound(code);
        throw new AppError("URL not found", 404);
    }

    // Awaited, in parallel, so the fill completes before resolveLongUrl's
    // finally releases the lock; the safe* helpers log failures instead of
    // rejecting, so a Redis outage still returns the URL.
    await Promise.all([safeSetCache(code, url.longURL), safeBufferVisit(code)]);

    return url.longURL;
};

const safeReleaseLock = async (code, token, lockState) => {
    if (lockState !== "acquired") {
        return;
    }

    try {
        await releaseLock(code, token);
    } catch (err) {
        logger.error("Failed to release URL cache lock", err);
    }
};

export const resolveLongUrl = async (code) => {
    assertValidCode(code);

    const cached = await cachedLongUrlOrThrow(code);

    if (cached) {
        return recordVisitAndReturn(code, cached);
    }

    // Only a genuine cache miss reaches this point. The lock coalesces
    // concurrent fills for the same code; it never runs on the hit path.
    const token = randomUUID();
    const lockState = await tryAcquireLock(code, token);

    try {
        const filled = await resolveViaLock(code, lockState);

        if (filled) {
            return filled;
        }

        return await loadLongUrlFromMongo(code);
    } finally {
        await safeReleaseLock(code, token, lockState);
    }
};

export const getUrlStats = async (code) => {
    assertValidCode(code);

    if (await safeGetCachedNotFound(code)) {
        throw new AppError("URL not found", 404);
    }

    const url = await Url.findOne({ shortURL: code });

    if (!url) {
        await safeSetCacheNotFound(code);
        throw new AppError("URL not found", 404);
    }

    return url;
}
