import { produceFlushJob, FLUSH_INTERVAL_MS, currentWindowStart } from "./flush_job_producer.js";
import { logger } from "../utils/logger.js";

let timer = null;

export const startFlushScheduler = () => {
    if (timer) return;

    const tick = async () => {
        try {
            await produceFlushJob(currentWindowStart());
        } catch (err) {
            logger.error("Flush scheduler tick failed", err);
        }
    };

    void tick();
    timer = setInterval(tick, FLUSH_INTERVAL_MS);
    timer.unref();
};

export const stopFlushScheduler = () => {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
};
