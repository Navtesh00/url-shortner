import Counter from "../models/counter_model.js";

const BASE = 62n;

export const CODE_LENGTH = 7;
export const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const CODE_SPACE = BASE ** BigInt(CODE_LENGTH);
export const COUNTER_ID = "shortCode";

// Bijective affine map over [0, CODE_SPACE).
// CODE_SPACE = 62^7 = 2^7 * 31^7, so the multiplier must be odd and not
// divisible by 31. The fixed offset hides the raw counter without changing
// the one-to-one mapping between sequence numbers and codes.
const MULTIPLIER = 1_000_003n;
const OFFSET = 1_592_319_540n;

// All arithmetic below is BigInt-only: JS has no type annotations, so each
// helper normalizes its operands to BigInt once at entry. Without this a
// plain number operand makes the strict `!== 0n` loop checks always true
// (a number is never strictly equal to a BigInt) and the loops never end.
const gcd = (a, b) => {
    let left = BigInt(a);
    let right = BigInt(b);

    while (right !== 0n) {
        [left, right] = [right, left % right];
    }

    return left < 0n ? -left : left;
};

const mod = (value, modulus) => {
    const dividend = BigInt(value);
    const divisor = BigInt(modulus);
    return ((dividend % divisor) + divisor) % divisor;
};

const modInverse = (value, modulus) => {
    let [oldR, r] = [mod(value, modulus), BigInt(modulus)];
    let [oldS, s] = [1n, 0n];

    while (r !== 0n) {
        const quotient = oldR / r;
        [oldR, r] = [r, oldR - quotient * r];
        [oldS, s] = [s, oldS - quotient * s];
    }

    if (oldR !== 1n) {
        throw new Error("Modular inverse does not exist");
    }

    return mod(oldS, modulus);
};

if (gcd(MULTIPLIER, CODE_SPACE) !== 1n) {
    throw new Error("SHORT_CODE_MULTIPLIER must be coprime with the code space");
}

const toBase62 = (value) => {
    let remaining = value;
    let encoded = "";

    do {
        encoded = ALPHABET[Number(remaining % BASE)] + encoded;
        remaining /= BASE;
    } while (remaining > 0n);

    return encoded;
};

const fromBase62 = (value) => {
    let decoded = 0n;

    for (const character of value) {
        const digit = ALPHABET.indexOf(character);

        if (digit === -1) {
            throw new Error(`Invalid base62 character: ${character}`);
        }

        decoded = decoded * BASE + BigInt(digit);
    }

    return decoded;
};

/** Maps a positive, never-reused sequence number to a 7-character code. */
export const encodeSeq = (seq) => {
    if (!Number.isSafeInteger(seq) || seq < 1) {
        throw new Error("seq must be a positive safe integer");
    }

    const value = BigInt(seq);

    if (value >= CODE_SPACE) {
        throw new Error("Short-code space exhausted");
    }

    const encoded = (value * MULTIPLIER + OFFSET) % CODE_SPACE;
    return toBase62(encoded).padStart(CODE_LENGTH, ALPHABET[0]);
};

/** Inverse of encodeSeq; used by tests and available for future admin tooling. */
export const decodeCode = (code) => {
    if (typeof code !== "string" || code.length !== CODE_LENGTH) {
        throw new Error(`code must be a ${CODE_LENGTH}-character base62 string`);
    }

    const encoded = fromBase62(code);

    if (encoded >= CODE_SPACE) {
        throw new Error("code is outside the short-code space");
    }

    const inverse = modInverse(MULTIPLIER, CODE_SPACE);
    return Number(mod((encoded - OFFSET) * inverse, CODE_SPACE));
};

/** Atomically reserves the next sequence number. Gaps are fine; reuse is not. */
export const allocateSeq = async () => {
    const counter = await Counter.findOneAndUpdate(
        { _id: COUNTER_ID },
        { $inc: { seq: 1 } },
        {
            upsert: true,
            returnDocument: "after",
            setDefaultsOnInsert: true,
        }
    );

    return counter.seq;
};
