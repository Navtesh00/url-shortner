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

export const resolveLongUrl = async (code) => {
    if (!isValidCode(code)) {
        throw new AppError("Please provide a valid code", 400);
    }

    const firstLookup = await safeLookup(code);

    if (firstLookup.notFound) {
        throw new AppError("Not found URL", 404);
    }

    if (firstLookup.longURL) {
        await safeBufferVisit(code);
        return firstLookup.longURL;
    }

    // Only a genuine cache miss reaches this point. The lock coalesces
    // concurrent fills for the same code; it never runs on the hit path.
    const token = randomUUID();
    let lockState = "error";

    try {
        lockState = (await acquireLock(code, token)) ? "acquired" : "busy";
    } catch (err) {
        logger.error("Failed to acquire URL cache lock", err);
    }

    try {
        if (lockState === "acquired") {
            // Double-check: another request may have filled the cache between
            // the first lookup and the lock acquisition.
            const rechecked = await safeLookup(code);

            if (rechecked.notFound) {
                throw new AppError("Not found URL", 404);
            }

            if (rechecked.longURL) {
                await safeBufferVisit(code);
                return rechecked.longURL;
            }
        } else if (lockState === "busy") {
            const deadline = Date.now() + LOCK_WAIT_MS;

            while (Date.now() < deadline) {
                await sleep(LOCK_POLL_MS);

                const rechecked = await safeLookup(code);

                if (rechecked.notFound) {
                    throw new AppError("Not found URL", 404);
                }

                if (rechecked.longURL) {
                    await safeBufferVisit(code);
                    return rechecked.longURL;
                }
            }
            // The lock holder is slow. Fall through to MongoDB rather than
            // making the request wait longer.
        }

        const url = await Url.findOne({ shortURL: code });

        if (!url) {
            await safeSetCacheNotFound(code);
            throw new AppError("URL not found", 404);
        }

        await safeSetCache(code, url.longURL);
        await safeBufferVisit(code);

        return url.longURL;
    } finally {
        if (lockState === "acquired") {
            try {
                await releaseLock(code, token);
            } catch (err) {
                logger.error("Failed to release URL cache lock", err);
            }
        }
    }
};

export const getUrlStats = async (code) => {

    if (!isValidCode(code)) {
        throw new AppError("Please provide a valid code", 400);
    }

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
