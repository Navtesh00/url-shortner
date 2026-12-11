import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';

// Cold-cache (cache-miss) benchmark. Seed matching codes first with
//   node seed-cold-codes.js --count 10000
// then flush Redis and run. Uses the shared-iterations executor so each
// iteration gets a unique index, and maps that index to a distinct code:
// no code is requested twice, so every request genuinely misses the cache
// and pays for the lock, the Mongo read and the cache fill.
//
// The codes must match seed-cold-codes.js: "Z" + 6 base62 digits of (START + i).

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

// Strips trailing slashes with a linear scan. The equivalent regex /\/+$/
// is super-linear (measured: ~98 ms per 10k-char slash run ending in a
// non-slash) because the engine retries the match at every position.
const stripTrailingSlashes = (value) => {
  let end = value.length;

  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }

  return value.slice(0, end);
};

const BASE_URL = stripTrailingSlashes(__ENV.BASE_URL || 'https://snip-kw8s.onrender.com');
const VUS = Number(__ENV.VUS || 50);
const ITERATIONS = Number(__ENV.ITERATIONS || 5000);
const START = Number(__ENV.START_INDEX || 0);
const MAX_DURATION = __ENV.MAX_DURATION || '5m';

const base62 = (value) => {
  let remaining = value;
  let encoded = '';

  do {
    encoded = ALPHABET[remaining % 62] + encoded;
    remaining = Math.floor(remaining / 62);
  } while (remaining > 0);

  return encoded.padStart(6, '0');
};

export const options = {
  maxRedirects: 0,
  scenarios: {
    cold_misses: {
      executor: 'shared-iterations',
      vus: VUS,
      iterations: ITERATIONS,
      maxDuration: MAX_DURATION,
      gracefulStop: '10s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<2000'],
  },
};

export default function coldCacheMiss() {
  const index = START + exec.scenario.iterationInTest;
  const code = `Z${base62(index)}`;
  const response = http.get(`${BASE_URL}/${code}`);

  check(response, {
    'cold miss returns 302': (r) => r.status === 302,
  });
}
