# Daybreak

A morning handover for the front desk. Pick a date, scan urgent follow-ups, then select an item to see the original notes and system records. The sample hotel comes from [Vouch’s brief](BRIEF.md).

## Run

Use Node.js 24. The server has no runtime dependencies.

```sh
npm start
```

Open [the browser view](http://127.0.0.1:3000). The sample opens on 30 May 2026. Go back one day to see the corridor leak move from **Resolved earlier** to **Newly resolved**. Select room 312 to read the original Chinese note between the first no-show and the guest’s later dispute.

## Generate a handover

The browser loads the sample once and posts the same shape expected from another hotel. Use a shell with curl to run this from any directory.

```sh
BASE=http://127.0.0.1:3000
curl -fsS "$BASE/sample?morningDate=2026-05-29" | \
  curl -fsS "$BASE/handover" -H "Content-Type: application/json" --data-binary @-
```

From the repository directory, this variant uses the two supplied files directly and works in PowerShell 7 on Windows.

```powershell
node sample.mjs 2026-05-30 | curl.exe -fsS http://127.0.0.1:3000/handover -H "Content-Type: application/json" --data-binary "@-"
```

Use `POST /handover` with JSON containing `hotel` (id, name, signed UTC offset), `morningDate` (YYYY-MM-DD), `events` (array) and `proseText` (string). Event timestamps require an offset or Z. Each item includes a complete `text` plus display fields, priority, state, flags and source IDs. Resolve a reference with `report.sources[id].text`. See [DECISIONS.md](DECISIONS.md) for matching, uncertainty and supported prose.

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
```

This checks TypeScript, browser script syntax and the Node test suite. The HTTP tests start ephemeral loopback servers. They include an injected generation failure and check that errors keep a request ID without exposing private exception text.

## Run on a host

Start from the repository root with `node src/server.ts`, `HOST=0.0.0.0` and the provider’s `PORT`. The Dockerfile uses the same entry point and a non-root user. The process reads only the supplied examples from disk. Incoming handovers are computed in memory. The demo has no login and is intended for example data only.
