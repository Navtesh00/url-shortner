import client from "../config/redis.js";
import { logger } from "../utils/logger.js";

const CACHE_TTL_SECONDS = 60 * 60 * 24;
const CACHE_NOT_FOUND_TTL_SECONDS = 60 * 30;

export const KEY_PREFIX = (process.env.KEY_PREFIX || "urlShortener:dev")
    .trim()
    .replace(/^[\"']/, "")
    .replace(/[\"']$/, "")
    .replace(/;+$/, "")
    .trim() || "urlShortener:dev";

export const cacheKey = (code) => `${KEY_PREFIX}:url:${code}`;
export const cacheNotFoundKey = (code) => `${KEY_PREFIX}:notFound:${code}`;
export const bufferKey = (code) => `${KEY_PREFIX}:buffer:${code}`;
export const dirtyKey = `${KEY_PREFIX}:dirty`;
export const flushKey = (code) => `${KEY_PREFIX}:flush:${code}`;
