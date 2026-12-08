# Service Ops Pulse

A compact morning dashboard for 30 days of usage across eight services. It includes a small JSON API, a service filter, date range controls, request/error/cost metrics, a request-volume chart, and an automatically highlighted latency trend.

## Run it

Requires Node.js 20 or newer. From the project directory:

```sh
npm start
```

Open [http://localhost:3000](http://localhost:3000). Set `PORT` to use a different port.

## API

`GET /api/usage` returns metadata, filtered summary metrics, per-service totals, daily series, normalized records, and the trend observation. Optional query parameters:

- `service=search`
- `from=2026-10-10`
- `to=2026-10-30`

`GET /api/health` reports whether the local service started and how many records/services it loaded.

## Data notes

The source file is kept intact; cleanup happens at load time in `server.mjs`:

- Removed one exact duplicate (payments API, Oct 12).
- Normalized a case-variant `Payments-API` record to `web-gateway`; its 588,035 requests and 46 ms p95 align with that service, unlike the regular payments records.
- Kept date anomalies visible rather than guessing: web-gateway has no Oct 25 row and two plausible Oct 26 rows; ledger has two distinct Oct 25 rows. Both are reported in API metadata for review.
- Marked the negative search cost as missing rather than treating it as a credit; cost summaries use available valid values and expose coverage.
- Kept null p95 values as missing and exclude them from latency averages.
- Sorted records by date and service for predictable responses.

The dashboard flags Search latency: its mean daily p95 rises from about 249 ms during Oct 1–10 to about 1,005 ms during Oct 21–30. These are comparisons of daily p95 readings, not a recomputation from request-level traces.

## Data inventory

The provided file has 241 rows over Oct 1–30, 2026. After exact duplicate removal the API serves 240 records; the service/date anomalies above mean the distribution is not exactly 30 records per service. Metrics include request count, error count, p95 latency in milliseconds, and infrastructure cost in USD.
