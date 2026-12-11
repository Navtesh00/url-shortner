import http from 'k6/http';
import { check } from 'k6';

// The default ramp is a quick smoke run. Set FULL=1 for the 4-minute
// benchmark that produced the numbers in README.md.
const fullRun = __ENV.FULL === '1';

export const options = {
  maxRedirects: 0,

  stages: fullRun
    ? [
        { duration: '30s', target: 5 },
        { duration: '1m', target: 10 },
        { duration: '1m', target: 25 },
        { duration: '1m', target: 50 },
        { duration: '30s', target: 0 },
      ]
    : [
        { duration: '10s', target: 5 },
        { duration: '20s', target: 10 },
        { duration: '20s', target: 25 },
        { duration: '20s', target: 50 },
        { duration: '10s', target: 0 },
      ],
export const options = {
  maxRedirects: 0,

  stages: [
    { duration: '30s', target: 5 },
    { duration: '1m', target: 10 },
    { duration: '1m', target: 25 },
    { duration: '1m', target: 50 },
    { duration: '30s', target: 0 },
  ],

  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

export default function () {
  const response = http.get(__ENV.TARGET_URL);

  check(response, {
    'redirect returns 302': (r) => r.status === 302,
  });
}
