import "dotenv/config";
import mongoose from "mongoose";
import Url from "./src/models/url_models.js";

// Seeds N distinct 7-character codes (Z000000, Z000001, ...) so a load test can
// hit each one exactly once and force a cache miss every time. The seeded rows
// are tagged with a single longURL so --cleanup can remove only this data.
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SEED_URL = "https://example.com/cold-bench";
const CHUNK = 1000;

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

const main = async () => {
    await mongoose.connect(process.env.MONGO_URI);

    if (CLEANUP) {
        const { deletedCount } = await Url.deleteMany({ longURL: SEED_URL });
        console.log(`Removed ${deletedCount} seeded rows.`);
        await mongoose.disconnect();
        return;
    }

    if (!Number.isInteger(COUNT) || COUNT < 1 || COUNT > 1_000_000) {
        throw new Error("--count must be an integer between 1 and 1,000,000");
    }

    // Idempotent: drop a previous seed run before inserting again.
    await Url.deleteMany({ longURL: SEED_URL });

    for (let offset = 0; offset < COUNT; offset += CHUNK) {
        const size = Math.min(CHUNK, COUNT - offset);
        const docs = Array.from({ length: size }, (_, i) => ({
            longURL: SEED_URL,
            shortURL: codeFor(START + offset + i),
        }));

        await Url.insertMany(docs, { ordered: false });
        console.log(`Inserted ${offset + size}/${COUNT}`);
    }

    console.log(`Seeded ${COUNT} codes: ${codeFor(START)} .. ${codeFor(START + COUNT - 1)}`);
    await mongoose.disconnect();
};

main().catch(async (error) => {
    console.error(error.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
