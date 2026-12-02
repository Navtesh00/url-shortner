jest.mock("../../src/models/url_models.js", () => ({
    bulkWrite: jest.fn(),
}));
jest.mock("../../src/config/redis.js", () => ({
    eval: jest.fn(),
    mget: jest.fn(),
}));

import client from "../../src/config/redis.js";
import URL from "../../src/models/url_models.js";
import { processFlushJob } from "../../src/workers/flush_worker.js";

const job = { id: "flush-1000", data: { windowStart: 1000 } };

describe("flush_worker", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        client.mget.mockResolvedValue([]);
        URL.bulkWrite.mockResolvedValue({});
    });

    it("aggregates 1000 visits into a single bulkWrite update", async () => {
        client.eval.mockResolvedValueOnce(["urindj"]).mockResolvedValueOnce(1);
        client.mget.mockResolvedValueOnce(["1000"]);

        const result = await processFlushJob(job);

        expect(client.eval).toHaveBeenCalledTimes(2);
        expect(client.eval).toHaveBeenNthCalledWith(
            1,
            expect.stringContaining("SMEMBERS"),
            1,
            expect.stringContaining(":dirty"),
            "flush-1000",
            expect.any(String),
            expect.any(Number),
            expect.any(Number),
        );
        expect(client.mget).toHaveBeenCalledWith(expect.stringContaining(":flush:urindj"));
        expect(URL.bulkWrite).toHaveBeenCalledTimes(1);
        expect(URL.bulkWrite).toHaveBeenCalledWith([
            {
                updateOne: {
                    filter: { shortURL: "urindj" },
                    update: {
                        $inc: { totalVisits: 1000 },
                        $set: { lastVisitedAt: expect.any(Date) },
                    },
                },
            },
        ]);
        expect(result).toEqual({ flushed: 1, codes: 1 });
    });

    it("writes all dirty codes in one bulkWrite call", async () => {
        client.eval.mockResolvedValueOnce(["abc", "def"]).mockResolvedValueOnce(2);
        client.mget.mockResolvedValueOnce(["3", "7"]);

        await processFlushJob(job);

        expect(URL.bulkWrite).toHaveBeenCalledTimes(1);
        expect(URL.bulkWrite.mock.calls[0][0]).toHaveLength(2);
        expect(URL.bulkWrite.mock.calls[0][0][1].updateOne.update.$inc).toEqual({ totalVisits: 7 });
    });

    it("skips the DB when no codes were claimed", async () => {
        client.eval.mockResolvedValueOnce([]);

        const result = await processFlushJob(job);

        expect(URL.bulkWrite).not.toHaveBeenCalled();
        expect(client.eval).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ flushed: 0, codes: 0 });
    });

    it("releases claimed codes even when the buffered count is zero", async () => {
        client.eval.mockResolvedValueOnce(["abc"]).mockResolvedValueOnce(1);
        client.mget.mockResolvedValueOnce(["0"]);

        await processFlushJob(job);

        expect(URL.bulkWrite).not.toHaveBeenCalled();
        expect(client.eval).toHaveBeenCalledTimes(2);
    });

    it("propagates bulkWrite failures and leaves the batch for a retry", async () => {
        client.eval.mockResolvedValueOnce(["abc"]);
        client.mget.mockResolvedValueOnce(["5"]);
        URL.bulkWrite.mockRejectedValue(new Error("mongo down"));

        await expect(processFlushJob(job)).rejects.toThrow("mongo down");

        expect(client.eval).toHaveBeenCalledTimes(1);
    });
});
