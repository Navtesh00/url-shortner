import dotenv from "dotenv";
import databaseConnection from "./src/config/db.js";
import app from "./src/app.js";
import { logger } from "./src/utils/logger.js";
import { startFlushScheduler, stopFlushScheduler } from "./src/jobs/flush_scheduler.js";
import mongoose from "mongoose";

dotenv.config({ path: "./.env" });

let server;

const start = async () => {
    try {
        await databaseConnection();

        const PORT = process.env.PORT ||3001
 
        server = app.listen(PORT, () => {
            logger.info(`Server is running on port ${PORT}`);
        });

        // Periodically enqueue flush jobs so the (separate) worker server can
        // persist buffered visit counts to MongoDB.
        startFlushScheduler();
    } catch (error) {
        logger.error("Failed to start server", error);
        process.exit(1);
    }
};

const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    if (server) {
        stopFlushScheduler();
        server.close(async () => {
            try {
                await mongoose.disconnect();
                logger.info("Database connection closed");
            } catch (err) {
                logger.error("Error closing database", err);
            } finally {
                process.exit(0);
            }
        });
    } else {
        stopFlushScheduler();
        process.exit(0);
    }
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// start() is intentionally not awaited: it runs forever while the process lives,
// and its internal try/catch logs errors and exits on failure.
void start();
