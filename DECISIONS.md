# Decisions

**Session** · 30 December 2026, 17:02–17:17 WIB (UTC+07), from opening the assessment to the final browser check. This was one AI-assisted session. Packaging and any later publication are separate from that build window.

## What a manager sees

Daybreak opens on the live priority queue for the selected sample morning. A guest with a passport locked in a safe and a flight to catch is first. The report keeps the departure date uncertain and calls for immediate contact. Next comes the passport backlog. Requests with financial consequences stay on hold for verification. A proposal to charge SGD 500 is a proposal, and a prepaid booking with an explicit waiver needs no deposit. The product has no payment or mutation endpoint.

A plain browser script and Node's HTTP module keep one path from a request to a result. The view posts the supplied history just like an API client. There is no database, queue or scheduled job in this slice. Recomputing a week of data is cheap and makes a past morning reproducible. A production feed would need tenant isolation, access controls and durable ingestion before handling real guest records.

## Which facts survive a shift change

- Convert offset-bearing timestamps to the hotel's fixed offset. Freeze the input at 07:00 inclusive. The new shift begins at 23:00 on the preceding calendar day. Preserve unresolved history before that time. Sort by local time, then source position or ID.
- A dated prose section represents a shift. Prefix times belong to the appropriate side of midnight. Untimed excerpts are ordered at the shift boundary and labelled by shift, without claiming a precise event time. When no year is supplied, choose the year nearest to the median available event day, falling back to the requested morning with a warning.
- Match on a known issue and location. A booking-name discrepancy and a missing deposit in the same room are separate. A corridor leak near a room stays a corridor issue. Unrecognised cases keep unique keys. Immigration reporting uses one property-wide thread, with incomplete batch closures flagged.
- Old open issues remain **still open** even if updated. A closure of an outstanding issue is **newly resolved**. A fresh incident or reopened dispute is **new tonight** on its first shift. A later morning shows the unresolved dispute as **still open**. Routine older check-ins disappear from the queue. Closed threads that previously needed attention stay at the end as **resolved earlier**.

For room 312 the first note leaves a charge undecided, a Chinese note records one night charged, and the guest later disputes it. The 21:00 call remains an unverified claim. This was the most surprising case. A single “resolved” flag would hide a live dispute, while discarding the prior resolution might lead the desk to charge twice.

## Grounding and limits

The runtime uses deterministic parsing. No model transforms guest data or generates the handover. Every item has references to exact descriptions or excerpts. The browser renders them as text and separates recommended next steps from observations. Instructions embedded in the guest message have no authority to change the queue. Tests check that the requested credit stays out of generated item text. Incomplete details and contradictions appear on each item. Feed-wide warnings cover missing input and uncertain coverage.

The 48-hour rule first appears on 30 May. Only a matching, unique earlier structured check-in provides a basis for a calculated deadline. For room 204, 25 May 23:14 plus 48 hours is 27 May 23:14 local. That is an estimate based on the logged arrival. The other times need confirmation. Likewise, “tomorrow” in a 00:45 note is tied to its source and needs verification.

Matching is intentionally limited. The parser handles dated Markdown and selected English, Chinese and Indonesian phrases. Unknown dated lines require review. Undated prose is excluded with a warning. Multiple topics in one paragraph, paraphrases, reused rooms, conflicting notes without reliable times and new languages can defeat these heuristics. A booking ID would be safer than a room number across stays. A numeric offset cannot represent daylight-saving changes. Source inspection remains important. The demo uses the public assessment fixtures only.

## AI and verification

Codex implemented this slice, including parallel work on the two input parsers and the HTTP tests. AI was most useful for comparing how the same thread read on different mornings. It also made a concrete mistake. Retaining only the latest wording for room 309 preserved “no deposit” but lost the SGD 100 amount. The earlier structured event `evt_0007` contained it. The relief entry on line 23 did not repeat it. The 30 May update was ineligible on the 29th.

Running `node --test test/handover.test.ts` against `2fb7456` produced 6 passes and 1 failure. Commit `a6180b1` retained the earlier priced record within the unsettled thread. The rerun passed 7 of 7 tests. The 29 May browser panel then showed exactly two sources, with no future update.

Final checks on Node 24 and Chrome included the following.

- `npm run check` passed TypeScript, browser syntax and 28 tests. HTTP cases cover malformed input, empty feeds and an injected generation failure.
- The two requested mornings produced 13 and 19 items. Manual checks covered the bilingual dispute, leak closure, missing deposit, deadline and source details. Calling the service from the fixture files and via `GET /sample` gave identical results for 30 May.
- A separate local HTTP fixture delayed the first request and triggered a 500. Chrome displayed loading, failure and Retry. The retry returned a report. A synthetic entry containing literal HTML appeared as text in the evidence panel. A 390 px viewport opened the three-source deposit history in a dialog. The temporary fixture was kept outside the deliverable.

## Hours three to six

1. Review edge cases with a shift lead. Build a labelled multilingual holdout set with conflicting updates, room changes and negation. Measure missed urgent tasks and false closures separately.
2. Add booking identifiers, property-specific rules and time zones. Carry partial resolutions per guest, record when the feed last arrived and page the operator on a missing night.
3. Add authenticated access and per-hotel storage with a retention limit. Automate the browser checks on a deployed staging instance and trace exceptions by request ID. Compare a constrained model-assisted extractor on the holdout set before adopting it. Require exact evidence spans and retain human review for uncertain cases.
