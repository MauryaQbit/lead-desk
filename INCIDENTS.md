# Lead Desk incidents

I forked `devmojito/lead-desk` and fixed the six reported problems one at a
time, in the order below. For each one I wrote the regression test first,
ran it against the original code to confirm it failed for the expected
reason, then made the smallest fix I could, re-ran the test, and committed.

A note on limits: I only have this codebase and the production notes in the
README (Lambda in Mumbai, hosted SQLite at roughly 10 ms per query,
scheduler at 09:00 IST, migrations 001–003 already applied in production).
I cannot see production logs, so where a symptom depends on production
conditions I reproduced those conditions locally (UTC timezone, a second
app instance, query counting, a database staged at migration 003).

Baseline before any changes: the 4 existing tests passed when run by file
(`node --test test/leads.test.js`). One pre-existing snag: `npm test` itself
failed on this Windows machine with `Cannot find module '...\lead-desk\test'`
because the script was `node --test test/`. That is unrelated to the six
bugs; I changed the script to a glob pattern (`test/**/*.test.js`) in its own
commit at the end so `npm test` works cross-platform.

---

## 1. Late-night leads missing from the morning summary

**Reported:** Leads that come in late at night are missing from the next
morning's summary.

**Root cause:** In `server/lib/digest.js`, `digestWindow()` built the two
boundaries inconsistently. The end was pinned to IST
(`new Date(`${ymd}T23:59:59.999+05:30`)`) but the start was
`new Date(`${ymd}T00:00:00`)`, which JavaScript parses in the *server's
local timezone*. The comment claimed local midnight was IST midnight
because the server "runs in the Mumbai region" — but region is not
timezone: Lambda's clock is UTC. So in production the window actually
started at 05:30 IST, silently dropping leads from 00:00–05:29 IST. On an
Indian developer laptop (IST) it happened to be correct, which is why
nobody saw it locally. The date calculation itself (`now - 24h + 5.5h`,
then slice the UTC date) was already right.

**Fix:** One line in `digest.js` — parse the start with the same explicit
offset: `` `${ymd}T00:00:00+05:30` `` — and an updated comment saying the
boundaries must not depend on server timezone.

**Regression test (`test/digest.test.js`):**
- A test that runs `digestWindow()` in a child process with `TZ=UTC` and
  asserts the exact UTC instants for the window (start
  `2025-12-31T18:30:00.000Z`, end `2026-01-01T18:29:59.999Z` for a digest
  run at 09:00 IST on 2026-01-02). A child process is used so the test
  fails on any developer machine, not only UTC ones — on an IST laptop the
  old code passes by accident.
- An end-to-end test: leads at 01:00 IST and 12:00 IST on the reporting
  day, plus one at 01:00 IST the next day; the digest must contain exactly
  the first two.

**Before the fix:** with `TZ=UTC`, both tests failed (0 pass / 2 fail):
start came out as `2026-01-01T00:00:00.000Z`, and the digest contained only
`['Midday']`. On my IST machine the end-to-end test passed before the fix
(the masking effect above) but the `TZ=UTC` child test still failed.

**After the fix:** both pass, including under `TZ=UTC`.

## 2. "Leads today" counter drops back to zero on the live site

**Reported:** The counter sometimes drops to zero in production, but works
fine on the developer's laptop.

**Root cause:** In `server/app.js` the counter was two variables in memory
(`leadsToday`, `counterDay`), incremented when a lead was posted to that
process. The README's production notes say Lambda runs several copies at
once and freezes/shuts down idle ones: a request can land on a fresh copy
whose counter starts at 0, and counters on different copies disagree. A
single long-lived laptop process hides all of that. The count also never
included leads that already existed in the database (e.g. after a restart).

**Fix:** Removed the in-memory counter entirely. `GET /api/stats` now runs
`SELECT COUNT(*) FROM leads WHERE created_at >= ? AND created_at <= ?`
over today's IST window, so every instance answers from the same database
and the result survives restarts. I added a small `istDayWindow()` helper
in `digest.js` (both boundaries pinned to `+05:30`, reusing the same
approach as Incident 1) and use the injected `clock()` so tests can
control "today".

**Regression test (`test/stats.test.js`):**
- Insert a lead directly into the database (as another instance would have
  created it), then ask for stats from the first instance *and* from a
  second, independent `createApp()` instance sharing the same DB. Both
  must say `leadsToday: 1`.
- With a fake clock at 09:00 IST on 2026-01-02, insert leads at 01:00 and
  08:00 IST that day plus one at noon the day before; stats must be 2.

**Before the fix:** both tests failed — stats returned `{ leadsToday: 0 }`
in both scenarios (expected 1 and 2).

**After the fix:** both pass. I also checked manually that leads posted
through the API with the real clock are counted (2 posted → `leadsToday: 2`).

## 3. Leads list takes several seconds to load

**Reported:** The list takes several seconds now that there are a few
hundred leads.

**Root cause:** `GET /api/leads` in `server/app.js` used the classic N+1
pattern: one query for the leads, then up to two more queries *per lead*
(owner name, notes count). Against the local in-process SQLite that is
invisible; against the hosted database at ~10 ms per round trip, 400 leads
mean roughly 800 extra round trips — the several seconds users see.

**Fix:** Replaced the loop with a single query: `LEFT JOIN users` for the
owner name and a `LEFT JOIN` against a `GROUP BY lead_id` subquery for the
notes count. Aggregating in a subquery (instead of joining `notes`
directly) keeps exactly one row per lead, and `LEFT JOIN` + `COALESCE(...,
0)` keeps leads with no owner or no notes in the result with
`owner_name: null` / `notes_count: 0`, same as before. Response fields are
unchanged (`leads.*` plus `owner_name` and `notes_count`).

**Regression test (`test/leads-list.test.js`):** Seeds 50 leads with a mix
of owners (assigned/unassigned) and 0–2 notes each, wraps `db.prepare` to
count queries during the request, and asserts: 50 leads returned, at most
2 prepared statements (1 for the signed-in user + 1 for the list), and
correct `owner_name`/`notes_count` values for representative leads.

**Before the fix:** failed on the query count — 77 prepared statements for
50 leads (1 auth + 1 list + 50 notes counts + 25 owner lookups).

**After the fix:** passes — 2 queries, fields verified correct.

## 4. Sales manager can see the Accounts team's leads

**Reported:** A sales manager can see leads belonging to the Accounts team.

**Root cause:** `leadScope()` in `server/lib/access.js` returned
`1 = 1` (see everything) for `admin || manager`, even though its own
comment says managers should see their team's leads. So every manager
effectively had admin access to the list. Reviewing the other routes, I
also found `GET /api/leads/:id` and `POST /api/leads/:id/notes` performed
*no* scope check at all — any signed-in user who knew an id could read or
annotate any lead, regardless of team or assignment.

**Fix:**
- `access.js`: admin → all leads; manager → `leads.team = user.team`;
  member rule unchanged; any other role matches nothing (`1 = 0`) instead
  of falling through to the member rule.
- `app.js`: added a `visibleLead()` helper that fetches a lead only if it
  is inside the caller's scope, and used it in both the detail and
  add-note routes. Out-of-scope leads return the same 404 as a missing
  lead, so the response doesn't reveal that the lead exists.

**Regression test (`test/access.test.js`):** Covers all three roles
end-to-end with five seeded leads (sales/accounts × assigned/unassigned):
list visibility for admin, both managers, both members; detail access
(404 across teams and for a member viewing someone else's lead, 200 for
legitimate access); note creation (404 across teams with nothing written
to the DB, 201 within scope); and a unit check that an unrecognised role
gets the fail-closed `1 = 0` scope.

**Before the fix:** all 3 tests failed — the sales manager's list included
`Accounts Mine` and `Accounts Open`, opening an accounts lead returned
200 instead of 404, and adding a note to it returned 201 instead of 404.

**After the fix:** all pass, and the pre-existing admin-list test still passes.

## 5. Notes show up empty after the latest database migration

**Reported:** After the latest migration, the notes on every lead are empty.

**Root cause:** `003_notes_content.sql` adds a `content` column and then
copies the old `body` values with
`UPDATE notes SET content = body WHERE content IS NOT NULL` — but the
column was just added, so every row's `content` is NULL and the `WHERE`
matches zero rows. The condition is backwards. The lead detail route reads
`notes.content AS text`, so all pre-migration notes display empty (the
data is still in `body`; nothing was deleted).

**Fix:** I did *not* edit 003. The README states migrations 001–003 have
already run in production and the runner records applied files in
`schema_migrations` and never re-runs them, so editing 003 would change
nothing in production. Instead I added `004_fix_notes_content.sql`:
`UPDATE notes SET content = body WHERE content IS NULL AND body IS NOT
NULL`, which repairs exactly the rows 003 missed and cannot overwrite
notes that already have content. One related tidy-up: `server/seed.js`
still inserted notes with only the old `body` column, so notes in a
freshly seeded database would also have shown empty; the seed now writes
both columns, matching what `POST /api/leads/:id/notes` already did.

**Regression test (`test/notes-migration.test.js`):** Reproduces the
production history with the real migration runner against a staged
migrations directory: apply 001–002, insert a body-only note, apply 003,
add a newer note that already has content, then run the real pending
migrations and assert the old note's text is repaired and the newer
note's content is untouched.

**Before the fix:** failed — no repair migration ran (`ran` was empty),
and the old note's `content` stayed NULL.

**After the fix:** passes. I also verified a clean database migrates
001→005 without error, re-running migrate reports "Nothing to apply", and
a freshly seeded database has content on all 399 seeded notes.

## 6. Some people get the thank-you message twice, and their lead appears twice

**Reported:** Duplicate thank-you emails and duplicate leads for some
submitters.

**Root cause:** The enquiry form already does its half of idempotency:
`EnquiryForm.jsx` mints a `submission_id` (UUID) per attempt, sends it with
every retry of that attempt, and only mints a new one after a successful
send. But `POST /api/leads` ignored it completely — no uniqueness check,
no database constraint — and it sent the thank-you email *before*
inserting the lead. On slow mobile connections people tap Send more than
once (README calls this out), so the same attempt arrived two or more
times and each arrival created a lead and sent an email.

**Fix:**
- New migration `005_leads_submission_id_unique.sql`: first it clears
  `submission_id` on later duplicate rows (the earliest lead keeps the id;
  the rows themselves are preserved), then it creates a partial unique
  index on non-NULL `submission_id` values. Leads without a submission id
  are unaffected.
- In `POST /api/leads`: normalize the id (missing/blank → NULL), then claim
  it with a single atomic
  `INSERT ... ON CONFLICT (submission_id) WHERE submission_id IS NOT NULL
  DO NOTHING` before sending any email. If the insert claims no row, the
  submission was already stored: return that lead's id with 201 and send
  nothing. Because the claim is one statement, two identical requests
  racing on different Lambda copies still produce one lead and one email.

**Regression test (`test/idempotent-leads.test.js`):**
- Sequential: same `submission_id` twice → same lead id returned, 1 lead,
  1 outbox email; a different `submission_id` → new lead and second email.
- Concurrent: two identical requests fired together (`Promise.all`) →
  same lead id, 1 lead, 1 email.
- Migration: a database staged at migration 004 that already contains two
  leads with the same `submission_id` (as the live bug created) migrates
  cleanly — all rows preserved, earliest keeps the id, later one cleared.

**Before the fix:** both tests failed — sequentially the second request
returned a different id (2 instead of 1), and concurrently the two
requests returned ids 1 and 2.

**After the fix:** both pass. I also checked manually that submissions
*without* a `submission_id` still create separate leads (2 posts → 2
leads, 2 emails), since those carry no id to deduplicate on.

**Operational note:** migration 005 deduplicates existing rows itself
(earliest lead keeps each `submission_id`, later copies have it cleared),
so it applies on a database where this bug already created duplicates.
For rollout, intake should still be paused and old instances drained
before applying it: an old copy does no deduping, so it could create
another duplicate row — or a second email — during the cutover window.

---

## Final verification

- `npm test`: **17 pass / 0 fail** (4 pre-existing + 13 new regression
  tests).
- Clean database: migrations 001–005 apply in order; running migrate
  again applies nothing.
- Existing-database paths: covered by the staged migration tests in
  Incident 5 (004 repairs a database already at 003) and Incident 6
  (005 applies on a database that already contains duplicate
  submission ids).
- App starts successfully (`node server/index.js`, `/api/health` OK);
  `npm run build` succeeds for the frontend, which needed no changes.
- No API response shapes changed: stats still returns `{ leadsToday }`,
  lead objects still carry the fields the React app renders, and a
  duplicate submission returns 201 with the original lead id, which the
  form treats as success.
