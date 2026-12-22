# Lead Desk incidents

I forked `devmojito/lead-desk` and worked through the six reported problems
one at a time. For each problem I wrote a regression test first, ran it
against the original code to check that it failed for the expected reason,
made the smallest fix I could, ran the test again, and committed the
change.

I only had the codebase and the production notes in the README: Lambda in
Mumbai, a hosted SQLite database at roughly 10 ms per query, a digest
scheduler at 09:00 IST, and migrations 001–003 already applied in
production. I could not see production logs, so where a problem depended
on production conditions I recreated those conditions locally — a UTC
timezone, a second app instance, query counting, and databases staged at
particular migrations.

Before changing anything, the 4 existing tests passed when run directly
with `node --test test/leads.test.js`. `npm test` failed on my Windows
machine at that point because its script was `node --test test/`, which
Node could not resolve as a module here. That was unrelated to the six
bugs, so at the end I changed the script to the glob pattern
`test/**/*.test.js` in its own commit and left the test code itself alone.

## 1. Late-night leads missing from the morning summary

The morning digest is built in `digestWindow()` in `server/lib/digest.js`.
Its end boundary was written with an explicit IST offset,
`new Date(`${ymd}T23:59:59.999+05:30`)`, but the start was written as
`new Date(`${ymd}T00:00:00`)` with no offset. JavaScript parses a timestamp
without an offset in the server's local timezone.

The existing comment said local midnight was IST midnight because the
server runs in the Mumbai region. Region is not timezone, though: Lambda's
clock is UTC, so in production the window started at 05:30 IST instead of
00:00 IST. Leads arriving between 00:00 and 05:29 IST were left out. On a
developer laptop set to IST the same code happened to produce the right
start time, which is why it looked fine locally. The date calculation
itself (subtract 24 hours, add the IST offset, take the UTC date) was
already correct, so I only changed the start line to
`` `${ymd}T00:00:00+05:30` `` and updated the comment to say the boundaries
must not depend on server timezone.

The test in `test/digest.test.js` has two parts. One runs `digestWindow()`
in a child process with `TZ=UTC` and checks the exact window for a digest
run at 09:00 IST on 2026-01-02: start `2025-12-31T18:30:00.000Z`, end
`2026-01-01T18:29:59.999Z`. Using a child process matters because on an
IST machine the old code passes by accident; forcing UTC reproduces the
production condition anywhere. The other test inserts leads at 01:00 IST
and 12:00 IST on the reporting day, plus one at 01:00 IST the next day, and
expects only the first two in the digest.

With `TZ=UTC`, both tests failed on the original code (0 pass / 2 fail).
The start came out as `2026-01-01T00:00:00.000Z`, and the digest contained
only `['Midday']`. On my IST machine the end-to-end test passed before the
fix for the reason above, but the UTC child-process test still failed.
After the one-line change both tests pass, including under `TZ=UTC`.

## 2. "Leads today" counter drops back to zero on the live site

The dashboard counter in `server/app.js` was not read from the database at
all. It was two variables in memory, `leadsToday` and `counterDay`,
incremented whenever that process handled a lead submission.

That works on a laptop, where one process normally stays running. In
production, Lambda runs several copies of the API and freezes or shuts down
idle ones. A request can land on a fresh copy whose counter starts at
zero, different copies can disagree, and leads already stored in the
database (for example before a restart) were never counted.

I removed the variables and made `GET /api/stats` count rows instead:

```sql
SELECT COUNT(*) FROM leads WHERE created_at >= ? AND created_at <= ?
```

The bounds are today's IST day from a small `istDayWindow()` helper in
`digest.js`, with both ends pinned to `+05:30` in the same way as the
digest window. The endpoint uses the injected `clock()`, so tests can
decide what "today" is. Every instance now answers from the same database.

`test/stats.test.js` covers this two ways. First, a lead is inserted
directly into the database — as if another instance had created it — and
stats is requested from both the first instance and a second, independent
`createApp()` instance backed by the same database; both must return
`leadsToday: 1`. Second, with a fake clock at 09:00 IST on 2026-01-02,
leads at 01:00 and 08:00 IST that day count, and a lead from noon the day
before does not, giving 2.

Both tests failed before the fix, returning `{ leadsToday: 0 }` where 1
and 2 were expected. After the fix they pass. I also checked manually that
leads posted through the API with the real clock are counted: two posts
gave `leadsToday: 2`.

## 3. Leads list takes several seconds to load

`GET /api/leads` had an N+1 pattern. It fetched the leads in one query,
then ran up to two more queries for every lead: one to look up the owner's
name and one to count its notes.

Locally this is hard to notice because SQLite is in the same process.
In production the database is hosted and each query is a network round
trip of about 10 ms in the README's notes. With a few hundred leads that
adds up — roughly 800 extra round trips for 400 leads, which matches the
"several seconds" in the report.

The endpoint now uses a single query. It left-joins `users` for
`owner_name` and left-joins a subquery that counts notes per lead:

```sql
LEFT JOIN (
  SELECT lead_id, COUNT(*) AS notes_count FROM notes GROUP BY lead_id
) AS notes_agg ON notes_agg.lead_id = leads.id
```

Aggregating in a subquery, rather than joining `notes` directly, keeps
exactly one row per lead. The `LEFT JOIN` plus `COALESCE(..., 0)` also
keeps the old behaviour for leads with no owner (`owner_name: null`) or no
notes (`notes_count: 0`). The response shape is unchanged: `leads.*` plus
`owner_name` and `notes_count`.

To test this, `test/leads-list.test.js` seeds 50 leads with a mix of
assigned and unassigned owners and zero to two notes each. It wraps
`db.prepare` to count how many statements the request runs, then checks
that 50 leads come back with correct owner names and note counts. On the
original code the count assertion failed with 77 prepared statements for
50 leads (1 for the signed-in user, 1 for the list, 50 notes counts, and
25 owner lookups — owners were only queried when assigned). After the fix
the request uses 2 statements and the field checks pass.

## 4. Sales manager can see the Accounts team's leads

The comment above `leadScope()` in `server/lib/access.js` describes three
different levels of access. Admins see every lead, managers see their own
team's leads, and members see team leads assigned to them or unassigned.
The code did not match that for managers: admin and manager both returned
`1 = 1`, so any manager could list every lead regardless of team.

While checking the other routes I found a wider problem. `GET /api/leads`
was the only endpoint using `leadScope()`. `GET /api/leads/:id` fetched any
lead by id, and `POST /api/leads/:id/notes` only checked that the lead
existed, so any signed-in user who knew an id could read or add notes to
another team's lead.

In `access.js`, managers now get `leads.team = user.team`, admins keep
`1 = 1`, and the member rule is unchanged. A role that is none of those
three now matches nothing (`1 = 0`) instead of falling through to the
member rule. In `app.js` I added `visibleLead()`, which loads a lead only
when it falls inside the caller's scope, and used it for both the detail
and add-note routes. Out-of-scope leads return the same 404 as a lead that
does not exist, so the response does not confirm that another team's lead
is there.

`test/access.test.js` seeds five leads across both teams, assigned and
unassigned, and checks list visibility for an admin, both managers, and
both members. It also checks detail access across teams and for a member
opening someone else's lead (404), legitimate detail access (200), and
note creation across teams (404, with nothing written) versus within scope
(201). A separate unit check covers the unknown-role case.

The three end-to-end tests all failed before the fix. The sales manager's
list contained `Accounts Mine` and `Accounts Open`; opening an accounts
lead as that manager returned 200 instead of 404; adding a note to it
returned 201 instead of 404. After the fix they pass, including the
unknown-role check added later, and the pre-existing admin-list test
still passes.

## 5. Notes show up empty after the latest database migration

The detail route reads `notes.content AS text`. Migration
`003_notes_content.sql` adds the `content` column, then tries to copy the
existing values across:

```sql
UPDATE notes SET content = body WHERE content IS NOT NULL;
```

That condition is backwards. On a column that has just been added, every
existing row has `content = NULL`, so the update matched zero rows. The
old text was still in `body` — nothing had been deleted — but the app no
longer displayed it.

I did not edit migration 003. The README says migrations 001–003 have
already been applied in production, and the migration runner records
applied files in `schema_migrations` and never runs them again, so fixing
003 in place would have changed nothing for the real database. Instead,
`004_fix_notes_content.sql` contains:

```sql
UPDATE notes SET content = body WHERE content IS NULL AND body IS NOT NULL;
```

That fills only the rows 003 missed and cannot overwrite a note that
already has content. While looking at this I also noticed that
`server/seed.js` still inserted notes using only the old `body` column, so
a freshly seeded database would have had the same display problem. The
seed now writes both `body` and `content`, which is what
`POST /api/leads/:id/notes` was already doing.

The test in `test/notes-migration.test.js` recreates the production
history using the real migration runner and a staged migrations folder:
apply 001–002, insert a note with only `body`, apply 003, add a newer note
that already has content, then run the pending migrations from the real
folder. It expects the old note's text to be repaired and the newer note
to be untouched. Before the fix no repair migration ran and the old note's
`content` stayed `NULL`. After adding 004 it passes. I also checked that a
clean database migrates through 001–005 without error, that running
migrate again reports "Nothing to apply", and that a freshly seeded
database has content on all 399 seeded notes.

## 6. Some people get the thank-you message twice, and their lead appears twice

The enquiry form already sends a `submission_id`: `EnquiryForm.jsx`
creates a UUID for an attempt, reuses it if that attempt is retried, and
only creates a new one after a successful send. The server ignored the id
completely. There was no check for an existing lead and no uniqueness in
the database, and the thank-you email was sent before the lead was
inserted. The README notes that mobile users on slow connections often tap
Send more than once, so the same attempt could arrive twice and be stored
and emailed twice.

Migration `005_leads_submission_id_unique.sql` handles this in two steps.
First, for databases where the bug has already created duplicates, it
clears `submission_id` on later rows — the earliest lead keeps the id and
the rows themselves are preserved, so their notes are not lost. Then it
creates a partial unique index on `submission_id` where the id is not
`NULL`. Leads without an id are unaffected.

`POST /api/leads` now normalises the id (missing or blank becomes `NULL`)
and claims it with a single statement before sending any email:

```sql
INSERT INTO leads (name, email, phone, message, team, submission_id)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT (submission_id) WHERE submission_id IS NOT NULL DO NOTHING
```

If that insert claims no row, the submission has already been stored, so
the handler looks up the existing lead and returns its id with 201 without
sending another email. Using one statement for the claim matters because
two identical requests can race on different Lambda copies; a separate
check-then-insert would still leave a window between the two operations.

`test/idempotent-leads.test.js` covers the sequential case (same
`submission_id` twice returns the same lead id, with one lead and one
outbox email; a different id creates a second lead and email), the
concurrent case (two identical requests fired together with
`Promise.all` still produce one lead, one email, and one id), and the
migration case (a database staged at migration 004 containing two leads
with the same `submission_id` migrates cleanly, keeping all five seeded
rows and clearing the later duplicate's id). The sequential and concurrent
tests failed on the original code — the second request returned a
different id (2 instead of 1, and 1 and 2 concurrently). The migration
test was added when I hardened migration 005, and before the dedupe step
was added it failed with a unique-constraint error from the migration
runner. After the fix all three pass. I checked manually that two
submissions with no `submission_id` still create two separate leads and
send two emails, since there is no id to deduplicate on.

One rollout point is worth recording: although migration 005 now
deduplicates existing rows itself, intake should still be paused and old
instances drained before applying it. An old copy does no deduping, so
during a cutover it could still create another duplicate row, or send a
second email before its insert fails.

## Final verification

The full suite (`npm test`) passes 17 out of 17 — the 4 pre-existing tests
plus 13 new regression tests — and the same result holds with `TZ=UTC`. A
clean database applies migrations 001–005 in order, and running migrate
again applies nothing. The existing-database cases are covered by the
staged migration tests for incidents 5 and 6.

The API starts successfully against a seeded database (`/api/health`
responds), and `npm run build` succeeds for the frontend, which needed no
changes. Response shapes are unchanged: stats still returns
`{ leadsToday }`, lead objects still carry the fields the React app
renders, and a duplicate submission returns 201 with the original lead id,
which the form treats as a successful send.
