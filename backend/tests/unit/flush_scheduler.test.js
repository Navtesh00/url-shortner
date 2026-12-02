jest.mock("../../src/config/bullMQ.js", () => ({
    flushJobsQueue: { add: jest.fn().mockResolvedValue({}) },
}));
jest.mock("../../src/utils/logger.js", () => ({
    logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import { flushJobsQueue } from "../../src/config/bullMQ.js";
import { startFlushScheduler, stopFlushScheduler } from "../../src/jobs/flush_scheduler.js";

const WINDOW_MS = 10 * 60 * 1000;
const FIRST_WINDOW = Date.parse("2026-01-01T00:00:00.000Z");

describe("flush scheduler", () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(FIRST_WINDOW));
        jest.clearAllMocks();
    });

    afterEach(() => {
        stopFlushScheduler();
        jest.useRealTimers();
    });

    it("adds one deterministic flush job now and then every 10 minutes", async () => {
        startFlushScheduler();
        await jest.advanceTimersByTimeAsync(0);

        expect(flushJobsQueue.add).toHaveBeenCalledTimes(1);
        expect(flushJobsQueue.add).toHaveBeenNthCalledWith(
            1,
            "flush-visit-counts",
            { windowStart: FIRST_WINDOW },
            { jobId: `flush-${FIRST_WINDOW}` },
        );

        await jest.advanceTimersByTimeAsync(WINDOW_MS);

        expect(flushJobsQueue.add).toHaveBeenCalledTimes(2);
        expect(flushJobsQueue.add).toHaveBeenNthCalledWith(
            2,
            "flush-visit-counts",
            { windowStart: FIRST_WINDOW + WINDOW_MS },
            { jobId: `flush-${FIRST_WINDOW + WINDOW_MS}` },
        );
    });

    it("does not start a second timer when called twice", async () => {
        startFlushScheduler();
        startFlushScheduler();
        await jest.advanceTimersByTimeAsync(WINDOW_MS);

        expect(flushJobsQueue.add).toHaveBeenCalledTimes(2);
    });

    it("stops scheduling after stopFlushScheduler", async () => {
        startFlushScheduler();
        await jest.advanceTimersByTimeAsync(0);
        stopFlushScheduler();
        await jest.advanceTimersByTimeAsync(WINDOW_MS);

        expect(flushJobsQueue.add).toHaveBeenCalledTimes(1);
    });
});
