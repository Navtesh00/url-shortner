export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(flushVisitCounts(env));
  },

  async fetch(request, env) {
    return new Response("URL Shortener Worker - Running", { status: 200 });
  },
};

async function flushVisitCounts(env) {
  const dirtyKey = `${env.KEY_PREFIX}:dirty`;
  const stored = await VISIT_KV.get(dirtyKey, { type: "json" });
  const dirtyCodes = stored ? JSON.parse(stored) : [];

  if (dirtyCodes.length === 0) {
    return { flushed: 0 };
  }

  const results = [];

  for (const code of dirtyCodes) {
    const countKey = `${env.KEY_PREFIX}:buffer:${code}`;
    const countStr = await VISIT_KV.get(countKey);
    const count = countStr ? parseInt(countStr, 10) : 0;

    if (count > 0) {
      try {
        const res = await fetch(`${env.API_ORIGIN}/api/flush-visits`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, count }),
        });
        results.push({ code, status: res.status });
      } catch (err) {
        results.push({ code, error: String(err) });
      }
    }

    await VISIT_KV.delete(countKey);
  }

  await VISIT_KV.delete(dirtyKey);
  return { flushed: results.length };
}