import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

export const options = {
  scenarios: {
    rest_markets: {
      executor: 'constant-vus',
      vus: 10,
      duration: '15s',
      exec: 'restBenchmark',
    },
    graphql_terminal: {
      executor: 'constant-vus',
      vus: 10,
      duration: '15s',
      startTime: '16s',
      exec: 'graphqlBenchmark',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<500'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const restLatency = new Trend('rest_candles_ms');
const gqlLatency = new Trend('graphql_terminal_ms');

export function restBenchmark() {
  const res = http.get(`${BASE_URL}/api/v1/markets/candles?pair=BTC/USDT&timeframe=1h&limit=120&mode=replay`);
  check(res, { 'REST status 200': (r) => r.status === 200 });
  restLatency.add(res.timings.duration);
  sleep(0.1);
}

export function graphqlBenchmark() {
  const query = JSON.stringify({
    query: `query {
      markets(mode: "replay") { pair lastPrice dataSource }
      candles(pair: "BTC/USDT", timeframe: "1h", limit: 120, mode: "replay") {
        pair
        candles { time open high low close volume sma20 rsi14 }
      }
      portfolio { totalValueUsd unrealizedPnlPct }
    }`,
  });

  const res = http.post(`${BASE_URL}/graphql`, query, {
    headers: { 'Content-Type': 'application/json' },
  });
  check(res, {
    'GraphQL status 200': (r) => r.status === 200,
    'GraphQL no errors': (r) => !JSON.parse(r.body).errors,
  });
  gqlLatency.add(res.timings.duration);
  sleep(0.1);
}
