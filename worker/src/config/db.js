import mongoose from "mongoose";
import { logger } from "../utils/logger.js";

const databaseConnection = async () => {
    try {
        await mongoose.connect(`${process.env.MONGO_URI}`, {
            // Connection pool configuration
            maxPoolSize: 10,
            minPoolSize: 2,
            maxIdleTimeMS: 30000,
            serverSelectionTimeoutMS: 5000,
            socketTimeoutMS: 45000,
        });
        logger.info("Database connected successfully (pool size: 10)", {
            maxPoolSize: 10,
            minPoolSize: 2,
        });
    } catch (error) {
        logger.error("Error connecting to database", error);
        process.exit(1);
    }
};

export default databaseConnection;