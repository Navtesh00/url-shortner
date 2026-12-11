import "dotenv/config";
import mongoose from "mongoose";
import Url from "./src/models/url_models.js";

// Seeds N distinct 7-character codes (Z000000, Z000001, ...) so a load test can
// hit each one exactly once and force a cache miss every time. The seeded rows
// are tagged with a single longURL so --cleanup can remove only this data.
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SEED_URL = "https://example.com/cold-bench";
const CHUNK = 1000;
// Chunks insert in parallel up to this many at a time. Batches themselves run
// sequentially so at most CHUNK * INSERT_CONCURRENCY documents are held in
// memory and at most INSERT_CONCURRENCY insertMany calls hit MongoDB at once.
const INSERT_CONCURRENCY = 5;

const args = process.argv.slice(2);
const readArg = (name, fallback) => {
    const index = args.indexOf(name);
    return index === -1 ? fallback : Number(args[index + 1]);
};

const COUNT = readArg("--count", Number(process.env.COUNT || 5000));
const START = readArg("--start", Number(process.env.START_INDEX || 0));
const CLEANUP = args.includes("--cleanup");

const base62 = (value) => {
    let remaining = value;
    let encoded = "";

    do {
        encoded = ALPHABET[remaining % 62] + encoded;
        remaining = Math.floor(remaining / 62);
    } while (remaining > 0);

    return encoded.padStart(6, "0");
};

const codeFor = (index) => `Z${base62(index)}`;

const buildSeedDocs = (offset) => {
    const size = Math.min(CHUNK, COUNT - offset);

    return Array.from({ length: size }, (_, i) => ({
        longURL: SEED_URL,
        shortURL: codeFor(START + offset + i),
    }));
};

const insertChunk = async (offset) => {
    await Url.insertMany(buildSeedDocs(offset), { ordered: false });
};

/**
 * Inserts one batch of chunks in parallel, then recurses to the next batch.
 * Batches stay sequential (bounded memory and connection-pool pressure);
 * recursion depth is COUNT / (CHUNK * INSERT_CONCURRENCY), at most 200 for
 * the maximum COUNT of 1,000,000.
 */
const insertNextBatch = async (offset) => {
    if (offset >= COUNT) {
        return;
    }

    const batchOffsets = Array.from(
        { length: INSERT_CONCURRENCY },
        (_, i) => offset + i * CHUNK
    ).filter((chunkOffset) => chunkOffset < COUNT);

    await Promise.all(batchOffsets.map((chunkOffset) => insertChunk(chunkOffset)));

    const inserted = Math.min(offset + CHUNK * INSERT_CONCURRENCY, COUNT);
    console.log(`Inserted ${inserted}/${COUNT}`);

    await insertNextBatch(offset + CHUNK * INSERT_CONCURRENCY);
};

try {
    await mongoose.connect(process.env.MONGO_URI);

    if (CLEANUP) {
        const { deletedCount } = await Url.deleteMany({ longURL: SEED_URL });
        console.log(`Removed ${deletedCount} seeded rows.`);
    } else {
        if (!Number.isInteger(COUNT) || COUNT < 1 || COUNT > 1_000_000) {
            throw new Error("--count must be an integer between 1 and 1,000,000");
        }

        // Idempotent: drop a previous seed run before inserting again. The
        // ranges inserted below never overlap, so parallel chunks cannot
        // create duplicate codes within a run.
        await Url.deleteMany({ longURL: SEED_URL });

        await insertNextBatch(0);

        console.log(`Seeded ${COUNT} codes: ${codeFor(START)} .. ${codeFor(START + COUNT - 1)}`);
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect().catch(() => {});
}
