jest.mock("../../src/config/redis.js", () => ({
    get: jest.fn(),
    set: jest.fn(),
    exists: jest.fn(),
    incr: jest.fn(),
    sadd: jest.fn(),
    srem: jest.fn(),
    rename: jest.fn(),
    del: jest.fn(),
    sscan: jest.fn(),
    pipeline: jest.fn(),
    multi: jest.fn(),
    eval: jest.fn(),
}));
jest.mock("../../src/utils/logger.js", () => ({
    logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import client from "../../src/config/redis.js";
import { logger } from "../../src/utils/logger.js";
import {
    CACHE_TTL_SECONDS,
    CACHE_NOT_FOUND_TTL_SECONDS,
    LOCK_TTL_MS,
    getCachedUrl,
    setCache,
    bufferVisit,
    getCachedNotFoundUrl,
    setCacheNotFoundUrl,
    acquireLock,
    releaseLock,
    lookupUrl,
    bufferKey,
    dirtyKey,
    flushKey,
    cacheKey,
    lockKey,
} from "../../src/services/url_cache_service.js";

describe("url_cache_service", () => {
    beforeEach(() => jest.clearAllMocks());

    describe("getCachedUrl", () => {
        it("returns null on cache miss", async () => {
            client.get.mockResolvedValue(null);
            expect(await getCachedUrl("abc")).toBeNull();
            expect(client.get).toHaveBeenCalledWith(expect.stringContaining(":url:abc"));
        });

        it("returns the bare long URL string on hit", async () => {
            client.get.mockResolvedValue("https://example.com");
            expect(await getCachedUrl("abc")).toBe("https://example.com");
        });
    });

    describe("setCache", () => {
        it("stores a bare long URL string with a jittered EX TTL", async () => {
            client.set.mockResolvedValue("OK");
            await setCache("abc", "https://example.com");

            expect(client.set).toHaveBeenCalledWith(
                expect.stringContaining(":url:abc"),
                "https://example.com",
                "EX",
                expect.any(Number),
            );

            const ttl = client.set.mock.calls[0][3];
            expect(ttl).toBeGreaterThanOrEqual(Math.floor(CACHE_TTL_SECONDS * 0.9));
            expect(ttl).toBeLessThanOrEqual(Math.floor(CACHE_TTL_SECONDS * 1.1));
        });
    });

    describe("bufferVisit", () => {
        it("increments the buffer and marks the code dirty in one pipeline", async () => {
            const exec = jest.fn().mockResolvedValue([]);
            const incr = jest.fn().mockReturnThis();
            const sadd = jest.fn().mockReturnThis();
            client.pipeline.mockReturnValue({ incr, sadd, exec });

            await bufferVisit("abc");

            expect(client.pipeline).toHaveBeenCalledTimes(1);
            expect(incr).toHaveBeenCalledWith(expect.stringContaining(":buffer:abc"));
            expect(sadd).toHaveBeenCalledWith(expect.stringContaining(":dirty"), "abc");
            expect(exec).toHaveBeenCalledTimes(1);
        });
    });

    describe("lookupUrl", () => {
        const mockMulti = (replies) => {
            const exists = jest.fn().mockReturnThis();
            const get = jest.fn().mockReturnThis();
            const exec = jest.fn().mockResolvedValue(replies);
            client.multi.mockReturnValue({ exists, get, exec });
            return { exists, get, exec };
        };

        it("reads both keys in one multi/exec", async () => {
            const { exists, get, exec } = mockMulti([[null, 0], [null, "https://example.com"]]);

            expect(await lookupUrl("abc")).toEqual({ notFound: false, longURL: "https://example.com" });
            expect(exists).toHaveBeenCalledWith(expect.stringContaining(":notFound:abc"));
            expect(get).toHaveBeenCalledWith(expect.stringContaining(":url:abc"));
            expect(exec).toHaveBeenCalledTimes(1);
        });

        it("returns notFound even when a URL is also cached", async () => {
            mockMulti([[null, 1], [null, "https://example.com"]]);

            expect(await lookupUrl("abc")).toEqual({ notFound: true, longURL: "https://example.com" });
        });

        it("returns null longURL on a cache miss", async () => {
            mockMulti([[null, 0], [null, null]]);

            expect(await lookupUrl("abc")).toEqual({ notFound: false, longURL: null });
        });

        it("falls back to a cache miss when the exists command errors", async () => {
            const err = new Error("redis down");
            mockMulti([[err, null], [null, null]]);

            expect(await lookupUrl("abc")).toEqual({ notFound: false, longURL: null });
            expect(logger.error).toHaveBeenCalled();
        });

        it("treats a GET command error as a cache miss", async () => {
            mockMulti([[null, 0], [new Error("get failed"), null]]);

            expect(await lookupUrl("abc")).toEqual({ notFound: false, longURL: null });
        });
    });

    describe("single-flight lock", () => {
        it("acquires the lock with SET NX PX", async () => {
            client.set.mockResolvedValue("OK");

            await expect(acquireLock("abc", "token-1")).resolves.toBe(true);
            expect(client.set).toHaveBeenCalledWith(
                expect.stringContaining(":lock:url:abc"),
                "token-1",
                "PX",
                LOCK_TTL_MS,
                "NX",
            );
        });

        it("reports contention when SET returns null", async () => {
            client.set.mockResolvedValue(null);

            await expect(acquireLock("abc", "token-1")).resolves.toBe(false);
        });

        it("releases only its own lock via a Lua compare-and-delete", async () => {
            client.eval.mockResolvedValue(1);

            await releaseLock("abc", "token-1");

            expect(client.eval).toHaveBeenCalledWith(
                expect.stringContaining("redis.call"),
                1,
                expect.stringContaining(":lock:url:abc"),
                "token-1",
            );
        });

        it("builds a lock key in the cache namespace", () => {
            expect(lockKey("abc")).toContain(":lock:url:abc");
        });
    });

    describe("key builders", () => {
        it("builds cache key", () => {
            expect(cacheKey("abc")).toContain(":url:abc");
        });
        it("builds buffer key", () => {
            expect(bufferKey("abc")).toContain(":buffer:abc");
        });
        it("builds dirty key", () => {
            expect(dirtyKey).toContain(":dirty");
        });
        it("builds flush key", () => {
            expect(flushKey("abc")).toContain(":flush:abc");
        });
    });

    describe("getCachedNotFoundUrl", () => {
        it("returns true when the negative-cache marker exists", async () => {
            client.exists.mockResolvedValue(1);
            expect(await getCachedNotFoundUrl("abc")).toBe(true);
            expect(client.exists).toHaveBeenCalledWith(expect.stringContaining(":notFound:abc"));
        });

        it("returns false when the marker does not exist", async () => {
            client.exists.mockResolvedValue(0);
            expect(await getCachedNotFoundUrl("abc")).toBe(false);
        });
    });

    describe("setCacheNotFoundUrl", () => {
        it("sets a short-lived, jittered not-found marker", async () => {
            client.set.mockResolvedValue("OK");
            await setCacheNotFoundUrl("abc");

            expect(client.set).toHaveBeenCalledWith(
                expect.stringContaining(":notFound:abc"),
                "1",
                "EX",
                expect.any(Number),
            );

            const ttl = client.set.mock.calls[0][3];
            expect(ttl).toBeGreaterThanOrEqual(Math.floor(CACHE_NOT_FOUND_TTL_SECONDS * 0.9));
            expect(ttl).toBeLessThanOrEqual(Math.floor(CACHE_NOT_FOUND_TTL_SECONDS * 1.1));
        });
    });
});
