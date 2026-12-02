import { flushJobsQueue } from "../config/bullMQ.js";

export const FLUSH_VISIT_COUNTS = "flush-visit-counts";

export const FLUSH_INTERVAL_MS = 10 * 60 * 1000;

export const currentWindowStart = () => Math.floor(Date.now() / FLUSH_INTERVAL_MS) * FLUSH_INTERVAL_MS;

export const produceFlushJob = async (windowStart = currentWindowStart()) => {
    return flushJobsQueue.add(FLUSH_VISIT_COUNTS, { windowStart }, { jobId: `flush-${windowStart}` });
};