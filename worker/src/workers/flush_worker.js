import URL from "../models/url_models.js";
import client from "../config/redis.js";
import { KEY_PREFIX, dirtyKey, flushKey } from "../services/url_cache_service.js";

const LOCK_TTL_MS = 60_000;
const FLUSH_KEY_TTL_MS = 30 * 60_000;

const CLAIM_SCRIPT = `
local dirtyKey = KEYS[1]
local jobId = ARGV[1]
local prefix = ARGV[2]
local lockTtl = tonumber(ARGV[3])
local flushTtl = tonumber(ARGV[4])
local codes = redis.call('SMEMBERS', dirtyKey)
local claimed = {}
for _, code in ipairs(codes) do
    local lockKey = prefix .. ':flush:lock:' .. code
    if redis.call('SET', lockKey, jobId, 'NX', 'PX', lockTtl) then
        local bufferKey = prefix .. ':buffer:' .. code
        local flushDest = prefix .. ':flush:' .. code
        if redis.call('EXISTS', flushDest) == 1 then
            local pending = redis.call('GET', bufferKey)
            if pending then
                redis.call('INCRBY', flushDest, pending)
                redis.call('DEL', bufferKey)
            end
            redis.call('EXPIRE', flushDest, flushTtl)
            table.insert(claimed, code)
        elseif redis.call('EXISTS', bufferKey) == 1 then
            redis.call('RENAME', bufferKey, flushDest)
            redis.call('EXPIRE', flushDest, flushTtl)
            table.insert(claimed, code)
        else
            redis.call('SREM', dirtyKey, code)
            redis.call('DEL', lockKey)
        end
    end
end
return claimed
`;

const RELEASE_SCRIPT = `
local dirtyKey = KEYS[1]
local prefix = ARGV[1]
for i = 2, #ARGV do
    local code = ARGV[i]
    redis.call('DEL', prefix .. ':flush:' .. code)
    redis.call('DEL', prefix .. ':flush:lock:' .. code)
    if redis.call('EXISTS', prefix .. ':buffer:' .. code) == 0 then
        redis.call('SREM', dirtyKey, code)
    end
end
return #ARGV - 1
`;

export const processFlushJob = async (job) => {
    const jobId = String(job.id ?? job.data?.windowStart ?? "manual");

    const claimed = await client.eval(
        CLAIM_SCRIPT,
        1,
        dirtyKey,
        jobId,
        KEY_PREFIX,
        LOCK_TTL_MS,
        FLUSH_KEY_TTL_MS,
    );

    if (!claimed || claimed.length === 0) {
        return { flushed: 0, codes: 0 };
    }

    const values = await client.mget(...claimed.map((code) => flushKey(code)));
    const ops = [];

    claimed.forEach((code, index) => {
        const count = Number.parseInt(values[index], 10) || 0;
        if (count > 0) {
            ops.push({
                updateOne: {
                    filter: { shortURL: code },
                    update: { $inc: { totalVisits: count }, $set: { lastVisitedAt: new Date() } },
                },
            });
        }
    });

    if (ops.length > 0) {
        await URL.bulkWrite(ops);
    }

    await client.eval(RELEASE_SCRIPT, 1, dirtyKey, KEY_PREFIX, ...claimed);

    return { flushed: ops.length, codes: claimed.length };
};
