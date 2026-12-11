jest.mock("../../src/models/url_models.js", () => ({
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    bulkWrite: jest.fn(),
}));
jest.mock("../../src/services/short_code.js", () => ({
    allocateSeq: jest.fn(),
    encodeSeq: jest.fn(),
}));
jest.mock("../../src/services/url_cache_service.js", () => ({
    lookupUrl: jest.fn(),
    getCachedNotFoundUrl: jest.fn(),
    setCache: jest.fn(),
    setCacheNotFoundUrl: jest.fn(),
    bufferIncr: jest.fn(),
    markDirty: jest.fn(),
    bufferVisit: jest.fn(),
    acquireLock: jest.fn(),
    releaseLock: jest.fn(),
}));
jest.mock("../../src/utils/validators.js", () => ({
    isValidCode: jest.fn((code) => typeof code === "string" && /^[a-zA-Z0-9]{6,7}$/.test(code)),
}));
jest.mock("../../src/utils/errors.js", () => ({
    AppError: class AppError extends Error {
        constructor(message, statusCode = 500) {
            super(message);
            this.statusCode = statusCode;
            this.name = "AppError";
        }
    },
}));
jest.mock("../../src/utils/logger.js", () => ({
    logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import Url from "../../src/models/url_models.js";
import { allocateSeq, encodeSeq } from "../../src/services/short_code.js";
import {
    lookupUrl,
    getCachedNotFoundUrl,
    setCache,
    setCacheNotFoundUrl,
    bufferVisit,
    acquireLock,
    releaseLock,
} from "../../src/services/url_cache_service.js";
import { isValidCode } from "../../src/utils/validators.js";
import { AppError } from "../../src/utils/errors.js";
import { logger } from "../../src/utils/logger.js";
import { createShortUrl, resolveLongUrl, getUrlStats } from "../../src/services/url_service.js";
import {
    VALID_CODE,
    LEGACY_CODE,
    makeUrlDoc,
    mockNotInNegativeCache,
    mockNegativeCacheHit,
    mockLookup,
} from "./helpers/urlServiceTestUtils.js";

const miss = { notFound: false, longURL: null };
const hit = (longURL) => ({ notFound: false, longURL });

describe("createShortUrl", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        allocateSeq.mockResolvedValue(1);
        encodeSeq.mockReturnValue(VALID_CODE);
    });

    it("allocates a sequence and creates the URL document", async () => {
        const doc = makeUrlDoc();
        Url.create.mockResolvedValue(doc);

        const result = await createShortUrl("https://example.com");

        expect(allocateSeq).toHaveBeenCalledTimes(1);
        expect(encodeSeq).toHaveBeenCalledWith(1);
        expect(Url.create).toHaveBeenCalledWith({
            longURL: "https://example.com",
            shortURL: VALID_CODE,
        });
        expect(result).toBe(doc);
    });

    it("allocates a fresh sequence and code on a duplicate-key error", async () => {
        const dupError = Object.assign(new Error("dup"), { code: 11000 });
        const doc = makeUrlDoc({ shortURL: "BBBBBBB" });

        allocateSeq.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
        encodeSeq.mockReturnValueOnce("AAAAAAA").mockReturnValueOnce("BBBBBBB");
        Url.create.mockRejectedValueOnce(dupError).mockResolvedValueOnce(doc);

        const result = await createShortUrl("https://example.com");

        expect(allocateSeq).toHaveBeenCalledTimes(2);
        expect(encodeSeq).toHaveBeenNthCalledWith(1, 1);
        expect(encodeSeq).toHaveBeenNthCalledWith(2, 2);
        expect(Url.create).toHaveBeenNthCalledWith(2, {
            longURL: "https://example.com",
            shortURL: "BBBBBBB",
        });
        expect(result).toBe(doc);
    });

    it("throws AppError after 5 duplicate-key attempts", async () => {
        const dupError = Object.assign(new Error("dup"), { code: 11000 });
        Url.create.mockRejectedValue(dupError);

        await expect(createShortUrl("https://example.com")).rejects.toThrow(AppError);
        expect(allocateSeq).toHaveBeenCalledTimes(5);
        expect(Url.create).toHaveBeenCalledTimes(5);
    });

    it("rethrows non-11000 errors immediately without retrying", async () => {
        const err = new Error("db down");
        Url.create.mockRejectedValue(err);

        await expect(createShortUrl("https://example.com")).rejects.toBe(err);
        expect(Url.create).toHaveBeenCalledTimes(1);
    });
});

describe("resolveLongUrl", () => {
    beforeEach(() => {
        jest.resetAllMocks();
        isValidCode.mockReturnValue(true);
        acquireLock.mockResolvedValue(true);
        releaseLock.mockResolvedValue(1);
    });

    it("rejects an invalid code", async () => {
        isValidCode.mockReturnValue(false);

        await expect(resolveLongUrl("bad")).rejects.toMatchObject({
            message: "Please provide a valid code",
            statusCode: 400,
        });
    });

    it("accepts a legacy six-character code", async () => {
        mockLookup(lookupUrl, { longURL: "https://legacy.com" });

        await expect(resolveLongUrl(LEGACY_CODE)).resolves.toBe("https://legacy.com");
        expect(isValidCode).toHaveBeenCalledWith(LEGACY_CODE);
        expect(acquireLock).not.toHaveBeenCalled();
    });

    it("returns a cache hit without taking the lock", async () => {
        mockLookup(lookupUrl, { longURL: "https://cached.com" });

        const result = await resolveLongUrl(VALID_CODE);

        expect(result).toBe("https://cached.com");
        expect(acquireLock).not.toHaveBeenCalled();
        expect(Url.findOne).not.toHaveBeenCalled();
        expect(bufferVisit).toHaveBeenCalledWith(VALID_CODE);
    });

    it("still redirects when visit buffering fails on a cache hit", async () => {
        mockLookup(lookupUrl, { longURL: "https://cached.com" });
        bufferVisit.mockRejectedValue(new Error("redis down"));

        await expect(resolveLongUrl(VALID_CODE)).resolves.toBe("https://cached.com");
        expect(logger.error).toHaveBeenCalled();
    });

    it("fills the cache after a miss while holding the lock", async () => {
        lookupUrl.mockResolvedValue(miss);
        const doc = makeUrlDoc();
        Url.findOne.mockResolvedValue(doc);

        const result = await resolveLongUrl(VALID_CODE);

        expect(acquireLock).toHaveBeenCalledTimes(1);
        expect(Url.findOne).toHaveBeenCalledWith({ shortURL: VALID_CODE });
        expect(setCache).toHaveBeenCalledWith(VALID_CODE, doc.longURL);
        expect(bufferVisit).toHaveBeenCalledWith(VALID_CODE);
        expect(releaseLock).toHaveBeenCalledTimes(1);
        expect(result).toBe(doc.longURL);
    });

    it("returns the double-checked cache hit without querying Mongo", async () => {
        lookupUrl
            .mockResolvedValueOnce(miss)
            .mockResolvedValueOnce(hit("https://filled.com"));
        const doc = makeUrlDoc();
        Url.findOne.mockResolvedValue(doc);

        const result = await resolveLongUrl(VALID_CODE);

        expect(result).toBe("https://filled.com");
        expect(Url.findOne).not.toHaveBeenCalled();
        expect(releaseLock).toHaveBeenCalledTimes(1);
    });

    it("waits briefly for the lock holder and then uses the cache", async () => {
        acquireLock.mockResolvedValue(false);
        lookupUrl
            .mockResolvedValueOnce(miss)
            .mockResolvedValueOnce(hit("https://winner.com"));

        const result = await resolveLongUrl(VALID_CODE);

        expect(result).toBe("https://winner.com");
        expect(Url.findOne).not.toHaveBeenCalled();
        expect(releaseLock).not.toHaveBeenCalled();
    });

    it("falls through to Mongo when the lock holder is slow", async () => {
        acquireLock.mockResolvedValue(false);
        lookupUrl.mockResolvedValue(miss);
        const doc = makeUrlDoc();
        Url.findOne.mockResolvedValue(doc);

        const result = await resolveLongUrl(VALID_CODE);

        expect(result).toBe(doc.longURL);
        expect(Url.findOne).toHaveBeenCalledWith({ shortURL: VALID_CODE });
        expect(releaseLock).not.toHaveBeenCalled();
    });

    it("falls through to Mongo immediately when the lock errors", async () => {
        acquireLock.mockRejectedValue(new Error("redis down"));
        lookupUrl.mockResolvedValue(miss);
        const doc = makeUrlDoc();
        Url.findOne.mockResolvedValue(doc);

        const result = await resolveLongUrl(VALID_CODE);

        expect(result).toBe(doc.longURL);
        expect(Url.findOne).toHaveBeenCalledTimes(1);
        expect(logger.error).toHaveBeenCalled();
    });

    it("still redirects when releasing the lock fails", async () => {
        lookupUrl.mockResolvedValue(miss);
        const doc = makeUrlDoc();
        Url.findOne.mockResolvedValue(doc);
        releaseLock.mockRejectedValue(new Error("redis down"));

        await expect(resolveLongUrl(VALID_CODE)).resolves.toBe(doc.longURL);
        expect(logger.error).toHaveBeenCalled();
    });

    it("caches a negative result before throwing when Mongo returns null", async () => {
        lookupUrl.mockResolvedValue(miss);
        Url.findOne.mockResolvedValue(null);

        await expect(resolveLongUrl(VALID_CODE)).rejects.toMatchObject({
            message: "URL not found",
            statusCode: 404,
        });
        expect(setCacheNotFoundUrl).toHaveBeenCalledWith(VALID_CODE);
        expect(releaseLock).toHaveBeenCalledTimes(1);
    });

    it("still returns 404 when writing the negative cache fails", async () => {
        lookupUrl.mockResolvedValue(miss);
        Url.findOne.mockResolvedValue(null);
        setCacheNotFoundUrl.mockRejectedValue(new Error("redis down"));

        await expect(resolveLongUrl(VALID_CODE)).rejects.toMatchObject({
            message: "URL not found",
            statusCode: 404,
        });
        expect(logger.error).toHaveBeenCalled();
    });

    it("returns 404 when negative cache already holds the code", async () => {
        mockLookup(lookupUrl, { notFound: true });

        await expect(resolveLongUrl(VALID_CODE)).rejects.toMatchObject({
            message: "Not found URL",
            statusCode: 404,
        });
        expect(Url.findOne).not.toHaveBeenCalled();
        expect(acquireLock).not.toHaveBeenCalled();
    });

    it("falls through to Mongo when the initial cache lookup throws", async () => {
        lookupUrl.mockRejectedValue(new Error("redis connection failed"));
        const doc = makeUrlDoc();
        Url.findOne.mockResolvedValue(doc);

        await expect(resolveLongUrl(VALID_CODE)).resolves.toBe(doc.longURL);
        expect(Url.findOne).toHaveBeenCalledTimes(1);
    });

    it("returns the Mongo longURL even when setCache throws", async () => {
        lookupUrl.mockResolvedValue(miss);
        setCache.mockRejectedValue(new Error("redis set failed"));
        const doc = makeUrlDoc();
        Url.findOne.mockResolvedValue(doc);

        const result = await resolveLongUrl(VALID_CODE);

        expect(result).toBe(doc.longURL);
        expect(bufferVisit).toHaveBeenCalledWith(VALID_CODE);
        expect(releaseLock).toHaveBeenCalledTimes(1);
    });

    it("releases the lock only after the cache fill completes", async () => {
        lookupUrl.mockResolvedValue(miss);
        const doc = makeUrlDoc();
        Url.findOne.mockResolvedValue(doc);
        let completeFill;
        setCache.mockReturnValue(new Promise((resolve) => {
            completeFill = resolve;
        }));

        const pending = resolveLongUrl(VALID_CODE);
        // Let the microtask chain run until it parks on the pending fill.
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(releaseLock).not.toHaveBeenCalled();

        completeFill();
        await expect(pending).resolves.toBe(doc.longURL);
        expect(releaseLock).toHaveBeenCalledTimes(1);
    });

    it("coalesces concurrent requests for the same cold code into one Mongo read", async () => {
        let cacheFilled = false;
        const doc = makeUrlDoc();
        lookupUrl.mockImplementation(async () => (cacheFilled ? hit(doc.longURL) : miss));
        acquireLock.mockResolvedValueOnce(true).mockResolvedValue(false);
        Url.findOne.mockImplementation(async () => {
            await new Promise((resolve) => setTimeout(resolve, 30));
            return doc;
        });
        setCache.mockImplementation(async () => {
            cacheFilled = true;
        });

        const [first, second] = await Promise.all([
            resolveLongUrl(VALID_CODE),
            resolveLongUrl(VALID_CODE),
        ]);

        expect(first).toBe(doc.longURL);
        expect(second).toBe(doc.longURL);
        expect(Url.findOne).toHaveBeenCalledTimes(1);
        expect(bufferVisit).toHaveBeenCalledTimes(2);
        expect(releaseLock).toHaveBeenCalledTimes(1);
    });

    it("returns the Mongo longURL even when buffering the visit throws", async () => {
        lookupUrl.mockResolvedValue(miss);
        bufferVisit.mockRejectedValue(new Error("redis down"));
        const doc = makeUrlDoc();
        Url.findOne.mockResolvedValue(doc);

        await expect(resolveLongUrl(VALID_CODE)).resolves.toBe(doc.longURL);
        expect(logger.error).toHaveBeenCalled();
    });
});

describe("getUrlStats", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        isValidCode.mockReturnValue(true);
    });

    it("rejects an invalid code", async () => {
        isValidCode.mockReturnValue(false);

        await expect(getUrlStats("bad")).rejects.toMatchObject({
            message: "Please provide a valid code",
            statusCode: 400,
        });
    });

    it("caches a negative result before throwing when Mongo returns null", async () => {
        mockNotInNegativeCache(getCachedNotFoundUrl);
        Url.findOne.mockResolvedValue(null);

        await expect(getUrlStats(VALID_CODE)).rejects.toMatchObject({
            message: "URL not found",
            statusCode: 404,
        });
        expect(setCacheNotFoundUrl).toHaveBeenCalledWith(VALID_CODE);
    });

    it("returns 404 when negative cache already holds the code", async () => {
        mockNegativeCacheHit(getCachedNotFoundUrl);

        await expect(getUrlStats(VALID_CODE)).rejects.toMatchObject({
            message: "URL not found",
            statusCode: 404,
        });
        expect(Url.findOne).not.toHaveBeenCalled();
    });

    it("falls through to Mongo when the negative-cache read fails", async () => {
        getCachedNotFoundUrl.mockRejectedValue(new Error("redis stats failed"));
        const doc = makeUrlDoc({ totalVisits: 5 });
        Url.findOne.mockResolvedValue(doc);

        await expect(getUrlStats(VALID_CODE)).resolves.toBe(doc);
        expect(logger.error).toHaveBeenCalled();
    });

    it("reads from MongoDB", async () => {
        mockNotInNegativeCache(getCachedNotFoundUrl);
        const doc = makeUrlDoc({ totalVisits: 5 });
        Url.findOne.mockResolvedValue(doc);

        const result = await getUrlStats(VALID_CODE);

        expect(Url.findOne).toHaveBeenCalledWith({ shortURL: VALID_CODE });
        expect(result).toBe(doc);
    });
});
