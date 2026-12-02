import Url from "../models/url_models.js";
import generateShortCode, { generateShortCodeBatch } from "./generate_code.js";
import { isValidCode } from "../utils/validators.js";
import { AppError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import {
    lookupUrl,
    setCache,
    getCachedNotFoundUrl,
    setCacheNotFoundUrl,
    bufferVisit,
} from "./url_cache_service.js";

const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 100;

const generateUniqueShortCode = async () => {
    let attempts = 0;

    while (attempts < MAX_RETRIES) {
        const candidates = generateShortCodeBatch();
        const existing = await Url.find({ shortURL: { $in: candidates } });
        const existingSet = new Set(existing.map((doc) => doc.shortURL));

        for (const code of candidates) {
            if (!existingSet.has(code)) {
                return code;
            }
        }

        attempts++;
        if (attempts < MAX_RETRIES) {
            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempts));
        }
    }

    throw new AppError("Failed to generate unique short code", 500);
}

export const createShortUrl = async (longURL) => {
    const shortURL = await generateUniqueShortCode();

    for (let i = 0; i < MAX_RETRIES; i++) {
        try {
            return await Url.create({ longURL, shortURL });
        } catch (error) {
            if (error.code !== 11000) {
                throw error;
            }
        }
    }

    throw new AppError("Failed to create short URL", 500);
}

export const resolveLongUrl = async (code) => {
    if (!isValidCode(code)) {
        throw new AppError("Please provide a valid code", 400);
    }

    const { notFound, longURL } = await lookupUrl(code);

    if (notFound) {
        throw new AppError("Not found URL", 404);
    }

    if (longURL) {
        await bufferVisit(code);
        return longURL;
    }

    const url = await Url.findOne({ shortURL: code });

    if (!url) {
        await setCacheNotFoundUrl(code);
        throw new AppError("URL not found", 404);
    }

    try {
        await setCache(code, url.longURL);
    } catch (err) {
        logger.error("Failed to set cached URL", err);
    }

    await bufferVisit(code);

    return url.longURL;
}

export const flushVisits = async (updates) => {
    const ops = updates.map(({ code, count }) => ({
        updateOne: {
            filter: { shortURL: code },
            update: { $inc: { totalVisits: count }, $set: { lastVisitedAt: new Date() } },
        },
    }));

    if (ops.length === 0) {
        return { modifiedCount: 0 };
    }

    return await Url.bulkWrite(ops);
};

export const getUrlStats = async (code) => {

    if (!isValidCode(code)) {
        throw new AppError("Please provide a valid code", 400);
    }

    if (await getCachedNotFoundUrl(code)) {
        throw new AppError("URL not found", 404);
    }

    const url = await Url.findOne({ shortURL: code });

    if (!url) {
        await setCacheNotFoundUrl(code);
        throw new AppError("URL not found", 404);
    }

    return url;
}
