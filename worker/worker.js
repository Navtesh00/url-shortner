import dotenv from "dotenv";
import mongoose from "mongoose";
import { fileURLToPath } from "url";
import path from "path";
import databaseConnection from "./src/config/db.js";
import { validateRedisConfig } from "./src/config/redis.js";
import { flushWorker } from "./src/workers/index.js";
import { startFlushScheduler, stopFlushScheduler } from "./src/jobs/flush_scheduler.js";
import { logger } from "./src/utils/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.join(__dirname, ".env") });

await validateRedisConfig();
await databaseConnection();

startFlushScheduler();

const shutdown = async () => {
    logger.info("Shutting down worker...");
    stopFlushScheduler();
    await flushWorker.close();
    await mongoose.disconnect();
    logger.info("Worker shut down");
    process.exit(0);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);