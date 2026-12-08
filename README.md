# Service Ops Pulse

A compact morning dashboard for 30 days of usage across eight services. It includes a small JSON API, a service filter, date range controls, request/error/cost metrics, a request-volume chart, and an automatically highlighted latency trend.

## Run it

Requires Node.js 20 or newer. From the project directory:

```sh
npm start
```

Open [http://localhost:3000](http://localhost:3000). Set `PORT` to use a different port.

Run the data handling checks with:

```sh
npm test
```

## Dashboard controls

Filter by service and date range. The service list can be sorted by:

- Requests (largest or smallest)
- Error rate (highest or lowest)
- Total cost (highest or lowest; unavailable costs sort last)
- Average p95 latency (slowest or fastest)
- Service name (A–Z or Z–A)

The request-volume chart and error-rate sparkline use separate labeled scales. The trend card compares the first and second halves of valid p95 readings within the current service/date selection; when no service is selected, it uses Search as the default signal service. Data quality notes are visible on the page.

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

The full-range Search latency signal compares the first and second halves of its valid daily p95 readings. These are comparisons of daily p95 readings, not a recomputation from request-level traces.

## Data inventory

The provided file has 241 rows over Oct 1–30, 2026. After exact duplicate removal the API serves 240 records; the service/date anomalies above mean the distribution is not exactly 30 records per service. Metrics include request count, error count, p95 latency in milliseconds, and infrastructure cost in USD.
