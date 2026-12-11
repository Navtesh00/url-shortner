jest.mock("../../src/models/counter_model.js", () => ({
    __esModule: true,
    default: { findOneAndUpdate: jest.fn() },
}));

import Counter from "../../src/models/counter_model.js";
import {
    ALPHABET,
    CODE_LENGTH,
    CODE_SPACE,
    allocateSeq,
    decodeCode,
    encodeSeq,
} from "../../src/services/short_code.js";

describe("encodeSeq", () => {
    it("returns a 7-character base62 code", () => {
        const code = encodeSeq(1);

        expect(code).toHaveLength(CODE_LENGTH);
        expect(code).toMatch(/^[0-9A-Za-z]{7}$/);
        expect(ALPHABET).toHaveLength(62);
    });

    it("is unique across a long sequential range", () => {
        const codes = new Set();

        for (let seq = 1; seq <= 10000; seq++) {
            codes.add(encodeSeq(seq));
        }

        expect(codes.size).toBe(10000);
    });

    it("does not expose the raw counter", () => {
        expect(encodeSeq(1)).not.toBe("0000001");
        expect(encodeSeq(2)).not.toBe("0000002");
    });

    it("round-trips through decodeCode", () => {
        for (const seq of [1, 2, 42, 999, 100000, 3521614606207]) {
            expect(decodeCode(encodeSeq(seq))).toBe(seq);
        }
    });

    it("round-trips the first 500 sequence numbers", () => {
        for (let seq = 1; seq <= 500; seq++) {
            expect(decodeCode(encodeSeq(seq))).toBe(seq);
        }
    });

    it("rejects sequence numbers outside the code space", () => {
        expect(() => encodeSeq(0)).toThrow();
        expect(() => encodeSeq(-1)).toThrow();
        expect(() => encodeSeq(1.5)).toThrow();
        expect(() => encodeSeq(Number(CODE_SPACE))).toThrow();
    });
});

describe("decodeCode", () => {
    it("rejects malformed codes", () => {
        expect(() => decodeCode("abc")).toThrow();
        expect(() => decodeCode("AAAAAAA!")).toThrow();
        expect(() => decodeCode(null)).toThrow();
    });
});

describe("allocateSeq", () => {
    beforeEach(() => jest.clearAllMocks());

    it("atomically increments the single counter document", async () => {
        Counter.findOneAndUpdate.mockResolvedValue({ seq: 42 });

        await expect(allocateSeq()).resolves.toBe(42);
        expect(Counter.findOneAndUpdate).toHaveBeenCalledWith(
            { _id: "shortCode" },
            { $inc: { seq: 1 } },
            { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
        );
    });
});
