# Decisions

**Session** · 30 December 2026, 17:02–18:10 WIB (UTC+07), from opening the brief through the final deployed browser checks. The first local version was tested by 17:17. After the 17:48 verification pass, I extended the language tests and repeated the deployment checks. Documentation and the submission draft followed.

## What a manager sees

Daybreak opens on the live priority queue for the selected sample morning. A guest with a passport locked in a safe and a flight to catch is first. The report keeps the departure date uncertain and calls for immediate contact. Next comes the passport backlog. Requests with financial consequences stay on hold for verification. A proposal to charge SGD 500 is a proposal, and a prepaid booking with an explicit waiver needs no deposit. The product has no payment or mutation endpoint.

A plain browser script and Node's HTTP module keep one path from a request to a result. The view posts the supplied history just like an API client. There is no database, queue or scheduled job in this slice. Recomputing a week of data is cheap and makes a past morning reproducible. A production feed would need tenant isolation, access controls and durable ingestion before handling real guest records.

## Which facts survive a shift change

- Convert offset-bearing timestamps to the hotel's fixed offset. Freeze the input at 07:00 inclusive. The new shift begins at 23:00 on the preceding calendar day. Preserve unresolved history before that time. Sort by local time, then source position or ID.
- A dated prose section represents a shift. Use an explicit date and offset when supplied. For clock-only prefixes, treat 18:00 onward as the opening evening and earlier times as the morning date. This is a convention for overnight notes. Untimed excerpts are ordered at the shift boundary and labelled by shift. When no year is supplied, choose the year nearest to the median available event day, falling back to the requested morning with a warning.
- Match on a known issue and location. A booking-name discrepancy and a missing deposit in the same room are separate. A corridor leak near a room stays a corridor issue. Unrecognised cases keep unique keys. Immigration reporting uses one property-wide thread, with incomplete batch closures flagged.
- Old open issues remain **still open** even if updated. A closure of an outstanding issue is **newly resolved**. A fresh incident or reopened dispute is **new tonight** on its first shift. A later morning shows the unresolved dispute as **still open**. Routine older check-ins disappear from the queue. Closed threads that previously needed attention stay at the end as **resolved earlier**.
- When two records for an issue disagree at the same instant, keep both references, flag the conflict and leave the issue open. Source IDs order the evidence for display. Only a later unambiguous confirmation can close the case. This conservative rule also applies to untimed notes sharing the shift boundary.

For room 312 the first note leaves a charge undecided, a Chinese note records one night charged, and the guest later disputes it. The 21:00 call remains an unverified claim. This was the most surprising case. A single “resolved” flag would hide a live dispute, while discarding the prior resolution might lead the desk to charge twice.

## Grounding and limits

The runtime uses deterministic parsing. No model transforms guest data or generates the handover. Every item has references to exact descriptions or excerpts. The browser renders them as text and separates recommended next steps from observations. Instructions embedded in the guest message have no authority to change the queue. Tests check that the requested credit stays out of generated item text. Incomplete details and contradictions appear on each item. Feed-wide warnings cover missing input and uncertain coverage.

The 48-hour rule first appears on 30 May. Only a matching, unique earlier structured check-in provides a basis for a calculated deadline. For room 204, 25 May 23:14 plus 48 hours is 27 May 23:14 local. That is an estimate based on the logged arrival. The other times need confirmation. Likewise, “tomorrow” in a 00:45 note is tied to its source and needs verification.

## Language coverage

The parser recognises selected hotel phrases in English, Chinese, Indonesian, Malay, Thai, Spanish, Vietnamese, French, Japanese and Korean. Coverage varies by task. The [tests](test/languages.test.ts) show the actual phrases for maintenance, deposits, refunds, passport scans and safe access. The interface uses English labels. Staff can always read the original wording, including mixed-language notes. The service uses no external translation provider.

For matching, the parser normalises combining accents, Thai digits and full-width numbers. An ISO date with a recognised shift heading anchors clock-only entries. For example, a Spanish report of a water leak in room 415 and a Thai repair for ๔๑๕ share a thread. A later recurrence after 07:00 stays out of that morning’s report. The original script and timestamps remain in the evidence.

The most costly mistake would be closing work that still needs attention. A report about repairs in two explicitly labelled rooms goes to review. A scan alone cannot establish submission to immigration. A partial deposit payment cannot establish full settlement. Unrecognised dated notes require review and undated prose is excluded with a warning. Unfamiliar negation, multiple issues, ambiguous dates and reused rooms can still defeat these rules. A booking ID would be safer than a room number across stays. A numeric offset cannot represent daylight-saving changes. The demo uses the public assessment fixtures only.

## AI and verification

Codex implemented this slice, including parallel work on the two input parsers and the HTTP tests. AI was most useful for comparing how the same thread read on different mornings. It also made a concrete mistake. Retaining only the latest wording for room 309 preserved “no deposit” but lost the SGD 100 amount. The earlier structured event `evt_0007` contained it. The relief entry on line 23 did not repeat it. The 30 May update was ineligible on the 29th.

Running `node --test --test-reporter=spec test/handover.test.ts` against the code committed as `2fb7456` produced 6 passes and 1 failure. Commit `a6180b1` retained the earlier priced record within the unsettled thread. The rerun passed 7 of 7 tests. The 29 May browser panel then showed exactly two sources, with no future update.

The first deployment reported success but returned HTTP 500 on the home page. The build log identified the browser script as the server entry point. Commit `c03ddb1` disabled framework auto-detection. The static site and both routes then returned 200. The deployment used the Vercel CLI.

## Final checks

- On a public clone at `bd6a871`, `npm ci`, `npm run check` and `npm run build` passed on Node 24. All 64 tests passed, including cross-language updates, cutoff precision, missing data, malformed requests, HTTP response headers and a simulated generator failure.
- The first run on 20 synthetic multilingual notes matched 13 expected outcomes. Repair wording and deposit receipts accounted for the misses. After updating the rules, the live API matched room, topic, open versus FYI and verbatim evidence for all 20. These examples informed the fixes, so the result measures regression coverage only. The supplied reports for 25–31 May were identical before and after the language changes.
- Two identical live requests for each date matched local generation. On 29 May, 13 items referenced 21 sources. On 30 May, 19 items referenced 31 sources. Each reference matched an original description or excerpt at or before the cutoff. The public API returned 400 for malformed JSON, an impossible date, a bad timestamp and a non-string log. An empty feed returned a warning.
- A synthetic note saying “Wi-Fi has not been fixed” originally closed the issue. The shared negation check in `f78aa0e` corrected that. The deployed service kept it open and excluded a later 07:35am repair. A repeated confirmation of an older repair stays **resolved earlier**.
- A second set of synthetic requests exposed three mistakes. A repair followed by another leak closed the case, an active-voice deposit payment left it outstanding, and swapping source IDs could reverse the result of conflicting updates. After `9a4c27c`, `e4f94d5` and `c763617`, the live API kept the leak open, distinguished full and partial payment, and flagged the conflict in either ID order. Comparing 25–31 May before and after the subsequent parser refactor yielded identical reports.
- Chrome checks on the live site covered the bilingual dispute, the leak moving from newly resolved to resolved earlier, the missing deposit and the derived reporting deadline.
- The [README example](README.md#when-staff-change-languages) returned two sources from the live API. In a local browser fixture, the same Spanish and Thai notes appeared together. A Malay note about an unpaid deposit and a French receipt also shared a thread. An Indonesian repair followed by “masih tidak dingin” stayed open.
- A separate local HTTP fixture delayed the first request and triggered a 500. Chrome displayed loading, failure and Retry. The retry returned a report. A synthetic entry containing literal HTML appeared as text in the evidence panel. A 390 px viewport opened the three-source deposit history in a dialog. The temporary fixture was kept outside the deliverable.

## Repository history

The initial commit `b176efc` is the original [Vouch starter](https://github.com/Vouch-SG-Pte-Ltd/full-stack-engineer-assessment/commit/b176efc5b0d4f1c65fd4c9cbfc74b8f48e3f765f). It contains the task, original README and fixtures. The first implementation was pushed to main as separate commits. Branches for those milestones were added afterwards. Later changes were pushed on individual branches and merged without squashing.

## Hours three to six

1. Review edge cases with a shift lead. Build a labelled multilingual holdout set with conflicting updates, room changes and negation. Measure missed urgent tasks and false closures separately.
2. Add booking identifiers, property-specific rules and time zones. Carry partial resolutions per guest, record when the feed last arrived and page the operator on a missing night.
3. Add authenticated access and per-hotel storage with a retention limit. Automate the browser checks on a deployed staging instance and trace exceptions by request ID. Compare a constrained model-assisted extractor on the holdout set before adopting it. Require exact evidence spans and retain human review for uncertain cases.
