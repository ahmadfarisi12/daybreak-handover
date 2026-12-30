# Daybreak — Morning Handover

[Open the live handover](https://daybreak-handover.vercel.app/) · [Decision log](DECISIONS.md) · [Agent guide](AGENTS.md) · [Assessment brief](BRIEF.md)

At 07:00, the front desk needs to know what to handle first. Daybreak groups related events across shifts, ranks the work and links each item to the original notes. Select an item to inspect the evidence behind a recommendation.

Try **30 May 2026**. Open room 312 to follow a no-show charge from the first report through a Chinese note to a guest dispute. Under **FYI**, find the corridor leak near 215. Go back to **29 May** to see when the repair was first confirmed.

The public demo uses Vouch’s sample hotel. Use example data only.

## When staff change languages

Daybreak can connect a Spanish leak report to a Thai repair in the same room. Try this synthetic request. The response should contain one **newly resolved** issue for room 415, with two original excerpts. The later report belongs after the 07:00 cutoff.

```sh
curl -fsS https://daybreak-handover.vercel.app/handover \
  -H 'Content-Type: application/json' --data-binary @- <<'JSON'
{
  "hotel": {"id": "example", "name": "Example Inn", "timezone": "+08:00"},
  "morningDate": "2026-05-30",
  "events": [],
  "proseText": "## Noche del 2026-05-29\n- 23:55 La habitación 415 tiene una fuga de agua.\n- 01:30 ห้อง ๔๑๕ น้ำรั่ว ซ่อมเรียบร้อยแล้ว\n- 07:05 Room 415 leaking again."
}
JSON
```

The parser recognises selected hotel phrases in ten languages. The interface is in English. Unrecognised dated notes stay visible for staff review. See the [language tests](test/languages.test.ts) and [matching limits](DECISIONS.md#language-coverage) before using new phrasing.

## Run

Use Node.js 24. The server has no runtime dependencies.

```sh
npm start
```

Open [the local browser view](http://127.0.0.1:3000). The server binds to loopback by default. Set `PORT` to use another port.

## Generate a handover

The browser loads the sample once and posts the same shape expected from another hotel. Use a shell with curl to run this from any directory.

```sh
BASE=https://daybreak-handover.vercel.app
curl -fsS "$BASE/sample?morningDate=2026-05-29" | \
  curl -fsS "$BASE/handover" -H "Content-Type: application/json" --data-binary @-
```

For the local server in PowerShell 7.4 or later, use the same two endpoints.

```powershell
curl.exe -fsS "http://127.0.0.1:3000/sample?morningDate=2026-05-30" | curl.exe -fsS http://127.0.0.1:3000/handover -H "Content-Type: application/json" --data-binary "@-"
```

Use `POST /handover` with JSON containing `hotel` (id, name, signed UTC offset), `morningDate` (YYYY-MM-DD), `events` (array) and `proseText` (string). Event timestamps require an offset or Z. Each item includes a complete `text` plus display fields, priority, state, flags and source IDs. Resolve a reference with `report.sources[id].text`. See [DECISIONS.md](DECISIONS.md) for matching, uncertainty and supported prose.

Each request accepts up to 1 MiB, 3,000 events and 12,000 characters per event description. Supply a unique ID for each event. Empty descriptions are flagged for review.

| Result | Meaning |
| --- | --- |
| 200 | Handover ready. Read warnings even when the list is empty. |
| 400 | Malformed data, invalid timestamp or date, or ambiguous source ID |
| 405 / 415 | Use POST and application/json |
| 413 | Body above 1 MiB |
| 500 | Generation failed. Correlate X-Request-Id with the JSON server log. |

## Verify

```sh
npm ci
npm run check
npm run build
```

This checks TypeScript, browser script syntax and the Node test suite. The HTTP tests start ephemeral loopback servers. They include an injected generation failure and check that errors keep a request ID without exposing private exception text.

To measure the TypeScript modules exercised by the tests, run the following command on Node 24. Browser interactions and the deployed adapter are checked separately.

```sh
node --test --experimental-test-coverage --test-coverage-include="src/**/*.ts" --test-coverage-include="src/*.ts" test/*.test.ts
```

## How a request moves through the project

| Location | Responsibility |
| --- | --- |
| [public/](public/) | Date selection, priority filters, source inspection and retry |
| [src/http/](src/http/) | Local server, request limits, responses and structured logs |
| [src/ingest/](src/ingest/) | Validate the feed and extract observations from desk events and dated Markdown |
| [src/handover.ts](src/handover.ts) | Apply the hotel-local cutoff before reconciling observations |
| [src/domain/](src/domain/) | Clock arithmetic, issue history, reporting deadlines and ranking |
| [api/desk.mjs](api/desk.mjs) | Adapt Vercel routes to the same HTTP handler |
| [test/](test/) | Exercise the rules and HTTP contract against [sample data](data/) and synthetic inputs |

The hosted build compiles TypeScript into `dist/`. Vercel serves `public/` directly and forwards `/sample` and `/handover` to the Node function. The application computes each report in memory.
