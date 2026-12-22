# AI assistance transcript — honesty note

**Please read this first:** this file is *not* an unedited export of the AI
chat, and it should not be presented as one. The OpenCode environment this
work was done in offered no share-link or transcript-export tool that I
could call, so there is no public link to paste here.

What this file honestly contains:

1. **Verbatim excerpts of the user's prompts** (labelled, shortened where
   noted) — the actual instructions that drove the work.
2. **A chronological log of what the AI did and observed**, written after
   the fact from the session's tool outputs (commands run, test results,
   commit hashes). This section is a summary, not verbatim assistant
   messages.

If a shareable/exportable version of the original session matters for
grading, the student should export it from their own OpenCode client and
replace or supplement this file with that genuine export before submitting.
Everything below is a true record of the assistance actually used: no
conversations have been invented, and no test outcomes are claimed that
were not observed in the session.

Session context: OpenCode (Muse Ember model), 23 December 2026, working in
a fork of `devmojito/lead-desk` at `github.com/MauryaQbit/lead-desk`.

---

## User prompts (verbatim excerpts)

### Prompt 1 — understand the assignment

The user pasted the internship job description and the assignment PDF
(Marketing Mojito, Software Developer Intern), ending with (verbatim):

> "here the jd and ine pdf have assingment understand this assingment and tell how you do this"

The AI responded with an analysis plan only (no code changes): it fetched
the upstream repository README, `server/lib/digest.js`,
`server/lib/access.js`, `server/app.js`, `server/db.js`, the mailer, the
migrations, the tests and `EnquiryForm.jsx`, identified the likely root
cause of each of the six problems from the actual code, and outlined a
test-first workflow per bug.

### Prompt 2 — implement all six fixes (key excerpts, verbatim)

> "Act as a professional Software Engineer working on a real-world
> production bug-fixing assignment."
>
> "You MUST investigate, reproduce, test, and fix all six bugs."
>
> "Never claim a test failed before the fix unless you actually ran it and
> observed the failure."
>
> "Create one meaningful commit per bug whenever practical."
>
> "You are NOT authorized to submit the assignment. Do not: Send any email.
> Contact HR. … STOP before contacting HR or submitting the assignment."
>
> "After completing the entire development task, DO NOT submit anything.
> Stop and provide me with a detailed completion report … WAIT FOR MY
> EXPLICIT APPROVAL BEFORE TAKING ANY SUBMISSION ACTION."

The full prompt also specified per-bug requirements (e.g. IST boundaries
for Bugs 1–2, LEFT JOIN for Bug 3, scope on list/detail/notes for Bug 4,
new migration rather than editing 003 for Bug 5, database-level uniqueness
plus insert-before-email for Bug 6), the `INCIDENTS.md` structure, and this
transcript requirement.

---

## Chronological log (summary, written from session tool outputs)

1. **Environment and fork.** Checked Node v24.16.0 / npm 11.13.0 / git /
   GitHub CLI; the user was already authenticated to GitHub as
   `MauryaQbit`. Created the fork `MauryaQbit/lead-desk` from
   `devmojito/lead-desk` and cloned it locally. Disabled push access on the
   upstream remote so commits could only go to the fork.
2. **Codebase investigation (no changes yet).** Read README, `package.json`,
   all server files (`app.js`, `db.js`, `migrate.js`, `seed.js`, `index.js`,
   `lib/access.js`, `lib/digest.js`, `lib/mailer.js`), migrations 001–003,
   tests and helpers, and the React frontend (`EnquiryForm`, `Dashboard`,
   `LeadList`, `LeadDetail`, `api.js`). Confirmed the six root causes from
   the code before editing anything.
3. **Baseline.** `npm install` succeeded. The 4 existing tests passed when
   run by file (`node --test test/leads.test.js`). `npm test` failed on
   Windows with `Cannot find module '...\lead-desk\test'` — pre-existing in
   the untouched repo (script was `node --test test/`); noted for a later
   one-line portability fix.
4. **Bug 1 (digest timezone).** Wrote `test/digest.test.js`: a `TZ=UTC`
   child-process test asserting exact IST window instants, plus an
   end-to-end digest test with a 01:00 IST lead. With `TZ=UTC` both failed
   on the original code (start was `2026-01-01T00:00:00.000Z` instead of
   `2025-12-31T18:30:00.000Z`; digest contained only `['Midday']`). Fixed by
   adding `+05:30` to the start boundary in `digest.js`. Tests then passed,
   including under `TZ=UTC`. Committed `f8a0e35` ("fix: correct IST digest
   reporting window").
   - *Process note:* the first version of this test hung after failing
     because the assertion threw before the test server was closed; the AI
     diagnosed this, killed the hung test processes, and changed the test
     to close the server in a `finally` block. All later tests used the
     same pattern.
5. **Bug 2 (in-memory counter).** Wrote `test/stats.test.js` (fresh-instance
   visibility via a second `createApp()` on the same DB, and IST-day
   boundaries with a fake clock). Both failed on the original code
   (`leadsToday: 0`). Removed the in-memory counter; added `istDayWindow()`
   to `digest.js`; `/api/stats` now counts rows in SQLite for today (IST).
   Committed `16a53bc` ("fix: calculate daily leads from database").
6. **Bug 3 (N+1).** First verified `db.prepare` can be wrapped to count
   queries. Wrote `test/leads-list.test.js` (50 leads, query-count
   assertion ≤ 2, owner/notes field checks). Original code failed with 77
   prepared statements. Replaced the per-lead loop with one query using
   `LEFT JOIN users` and a grouped notes subquery. Committed `62c231c`
   ("perf: eliminate N+1 queries in leads endpoint").
7. **Bug 4 (manager access).** Wrote `test/access.test.js` covering admin /
   manager / member for list, detail, and note creation. All 3 tests failed
   originally (sales manager saw accounts leads; detail 200 not 404; notes
   201 not 404). Fixed `leadScope()` (manager = own team) and applied it to
   `GET /api/leads/:id` and `POST /api/leads/:id/notes` via a `visibleLead()`
   helper returning 404 for out-of-scope leads. Committed `275f908`
   ("fix: enforce team-based manager access").
8. **Bug 5 (notes migration).** Wrote `test/notes-migration.test.js`
   staging a production-like database (001–002, body-only note, then 003)
   with the real migration runner. Failed originally: no repair migration
   ran. Added `004_fix_notes_content.sql` (leaving 003 untouched) and made
   `seed.js` write both `body` and `content` so fresh sample data is
   consistent with the current schema. Committed `2d64ab4`
   ("fix: preserve existing notes in migration").
9. **Bug 6 (duplicates).** Wrote `test/idempotent-leads.test.js`
   (sequential and concurrent duplicate `submission_id` submissions).
   Both failed originally (different ids returned). Added migration
   `005_leads_submission_id_unique.sql` (unique index; NULLs unaffected),
   made the handler return the existing lead id (201, no second email) on
   a duplicate, inserted before sending email, and used the unique index
   violation path to resolve concurrent races. Committed `8a66159`
   ("fix: enforce idempotent lead submissions").
10. **Full verification.** Explicit run of all 7 test files: 15/15 pass in
    the local (IST) timezone and 15/15 with `TZ=UTC`. Clean-database
    migrate applied 001–005; a second migrate reported "Nothing to apply";
    a seeded temp database had 400 leads / 399 notes all with content, and
    the submission-id index present. The API was started against the
    seeded DB (`/api/health` OK, `/api/stats` responded) and `npm run build`
    succeeded for the frontend. A manual check confirmed submissions
    without a `submission_id` still create separate leads (2 leads, 2
    emails, `leadsToday: 2`).
11. **`npm test` portability.** Changed the test script to
    `node --test test/**/*.test.js` so `npm test` works on Windows (where
    the original form failed) as well as Linux; verified 15/15 pass via
    `npm test`. Committed `406d302`
    ("fix: discover tests with glob pattern in npm test").
12. **Documentation.** Wrote `INCIDENTS.md` (per-incident problem,
    investigation, reproduction, root cause, fix rationale, and the actual
    before/after test results above) and this file, and pushed the fork:
    `github.com/MauryaQbit/lead-desk`. No email was sent and nothing was
    submitted to Marketing Mojito, per the user's instructions.
13. **Existing-PR study (added by the user after step 12).** The user then
    required a study of upstream PRs before finalising, plus a stricter
    no-unnecessary-comments pass and an independent review. The AI listed
    all upstream PRs with the GitHub CLI (7 total: 6 open, 1 closed, 0
    merged), read their descriptions, commit histories and actual diffs
    for the server code, and checked reviews/comments via the GitHub API.
    Findings: there are no maintainer reviews on any PR; PR #2 received the
    only substantive bot review (CodeRabbit: recoverable thank-you
    delivery, rejecting reused ids with different payloads, and two
    documentation/rollout notes), other PRs had only "skipped review"
    bot boilerplate, and PR #5's Copilot review could not run (quota).
    All seven PRs converged on the same core fixes already implemented
    here. Approaches considered but not adopted: extra index migrations,
    a separate `lead_submissions` table, an `Intl`-based timezone helper,
    a frontend in-flight guard, half-open digest windows, and CodeRabbit's
    pending-email and payload-conflict suggestions (both beyond the
    assignment's specified behaviour).
14. **PR-review improvements (each test-first where behaviour changed).**
    (a) Unknown roles now fail closed (`1 = 0`) instead of falling through
    to member scope — new unit test failed before, passes after. Committed
    `d3fdb83`. (b) Migration 005 now clears `submission_id` on later
    duplicate rows (earliest kept, rows preserved) before creating the
    partial unique index, so it applies on databases where the bug already
    created duplicates — new staged-migration test failed before with
    "UNIQUE constraint failed", passes after. Committed `9acc3dc`.
    (c) The submission handler now claims the id with one atomic
    `INSERT ... ON CONFLICT ... DO NOTHING` instead of check-then-insert
    with a catch block; behaviour unchanged (all idempotency tests pass
    before and after, and the no-id manual check still passes). Committed
    `3ddc17c`. (d) Removed or trimmed comments that restated the code,
    keeping only genuinely non-obvious ones (the 404-indistinguishability
    security note, the atomic-claim note, one timezone-boundary note, and
    migration/test-fixture context), per the user's clean-code rules.
15. **Final verification.** `npm test` passes 17/17 (4 pre-existing + 13
    new). `INCIDENTS.md` and this file were updated to match. Work then
    stopped again for the user's review; still no email or submission to
    Marketing Mojito.

## Design decisions worth noting

- Out-of-scope leads return **404** (same as missing) rather than 403, so
  responses don't confirm that another team's lead exists.
- A duplicate submission returns **201 with the original lead id** — the
  enquiry form treats any success response as "succeeded", and the
  submission did succeed the first time.
- "Today" for `/api/stats` is the IST day containing the injected
  `clock()`, with both boundaries pinned to `+05:30` (shared
  `istDayWindow()` helper), consistent with the digest window.
- The notes repair is a **new migration (004)**, not an edit to 003,
  because the runner never re-applies recorded migrations.
- Idempotency is claimed by one atomic `INSERT ... ON CONFLICT
  (submission_id) WHERE submission_id IS NOT NULL DO NOTHING` against a
  partial unique index, before any email is sent; a retry finds the
  existing row and returns its id without emailing again. Migration 005
  first clears the id on later pre-existing duplicate rows (keeping the
  earliest lead per id) so the index builds on already-affected databases.
- Unrecognised roles fail closed (`1 = 0`) in `leadScope()` rather than
  falling through to member scope.
