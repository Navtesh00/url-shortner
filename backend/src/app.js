import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import mongoose from "mongoose";
import urlRoutes from "./routes/url_routes.js";
import { errorHandler } from "./middleware/error_handler.js";
import { logger } from "./utils/logger.js";

const app = express();
app.disable("x-powered-by");

console.log("env", process.env.NODE_ENV);

app.use(helmet());
app.use(compression());
app.use(express.json({ limit: "10kb" }));

const corsOptions = {
    origin: process.env.NODE_ENV === "production"
        ? (process.env.FRONTEND_ORIGIN || "https://frontend.example.com")
        : true,
    credentials: true,
};
app.use(cors(corsOptions));

// app.use("/health", (_req, res) => {
//     res.status(200).json({ status: "ok" });
// });

app.get("/health/db", async (_req, res) => {
    try {
        const start = Date.now();

        await mongoose.connection.db.admin().ping();

        res.status(200).json({
            status: "ok",
            database: "connected",
            queryTimeMs: Date.now() - start,
        });
    } catch (error) {
        logger.error("Database health check failed", error);

        res.status(500).json({
            status: "error",
            database: "unavailable",
            message: error.message,
        });
    }
});

app.use("/", urlRoutes);

app.use(errorHandler);

export default app;

