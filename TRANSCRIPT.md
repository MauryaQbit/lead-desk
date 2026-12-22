# AI assistance and collaboration transcript

## Honesty note

This file is **not** an unedited export of the AI chat, and I am not
presenting it as one. The OpenCode environment used for this work offered
me no share-link or transcript-export tool that I could call, so there is
no public link to paste here.

To keep this accurate, the contents are separated into:

1. **Verbatim excerpts of my prompts** (labelled and shortened where noted)
   — the actual instructions I gave.
2. **A chronological summary log** of the development work, written from
   the session's tool outputs (commands run, test results, commit hashes).
   This is a summary, not verbatim assistant messages.

If an unedited export is required for grading, it should be exported from
my own OpenCode client and added to or substituted for the summary parts
of this file before submission. No conversations, test results, or
development activities below have been invented.

Session context: OpenCode (Muse Ember model), 23 December 2026, working
in my fork of `devmojito/lead-desk` at `github.com/MauryaQbit/lead-desk`.

---

## My contribution and the AI's assistance

I estimate my own contribution to this assignment at approximately 50% of
the overall effort, with the remaining work involving AI assistance. That
figure is my overall assessment as the student responsible for the
submission; I did not track time per task, so I have not split individual
commits or bugs into percentages.

**What I did (supported by the prompts and records below):**

- I supplied the job description and assignment brief, then asked for help
  understanding what the assignment required and how the existing app was
  organised.
- I set the detailed requirements for the implementation: fix the six
  reported bugs with minimal, root-cause changes; prove each fix with a
  test that fails before and passes after; one commit per bug; document
  each incident; and do not submit anything or contact the company without
  my explicit approval.
- My brief included the technical constraints we worked to — IST
  boundaries for the digest and daily counter, team-based access for
  managers (including detail and notes routes), a *new* migration rather
  than editing the already-applied migration 003, and database-level
  submission uniqueness with insert-before-email for duplicates.
- I reviewed the AI's initial analysis through the completion reports and
  then directed two further rounds of work: first a study of the existing
  upstream pull requests with an independent quality review and stricter
  comment rules, and then this incident-report format, whose structure I
  provided.
- I kept the submission decision gate: the work was pushed to my fork for
  review, but nothing was emailed or submitted, and final approval remains
  mine.

**How AI assistance helped:**

- Explaining the assignment and exploring the existing codebase
  (architecture, routes, migrations, tests, frontend) to locate the likely
  cause of each reported problem.
- Assisting with implementation and with creating the regression tests in
  the OpenCode session, including reproducing each bug before fixing it.
- Reviewing edge cases during implementation (for example, concurrent
  duplicate submissions and databases that already contained duplicates).
- Studying the seven existing upstream pull requests and suggesting
  improvements, which we then evaluated and partially adopted.
- Helping structure `INCIDENTS.md` and draft this file, and running the
  verification steps (full test suite, clean-database migrations, seed,
  API startup, frontend build) whose results are recorded below.

I did not personally edit files or run commands outside this AI-assisted
session as far as the available records show, so this document does not
claim that. My verifiable involvement is in the prompts, requirements,
review rounds, and decisions recorded here, under my own GitHub account
and Git identity.

---

## My prompts (verbatim excerpts)

### Prompt 1 — understand the assignment

I pasted the internship job description and the assignment PDF
(Marketing Mojito, Software Developer Intern), ending with (verbatim):

> "here the jd and ine pdf have assingment understand this assingment and tell how you do this"

In response, the AI worked through the upstream repository — README,
`server/lib/digest.js`, `server/lib/access.js`, `server/app.js`,
`server/db.js`, the mailer, the migrations, the tests and
`EnquiryForm.jsx` — and gave me an analysis of the six problems and a
test-first plan. No code was changed at this stage.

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

The full prompt also specified the per-bug requirements summarised above,
the `INCIDENTS.md` structure, and this transcript requirement.

### Prompt 3 — existing-PR study and code-quality review (key excerpts)

After reviewing the completion report from the first implementation, I
added requirements (verbatim excerpts):

> "Before writing or modifying any code, thoroughly inspect the repository's
> existing Pull Requests. This is a mandatory requirement."
>
> "Do not add unnecessary comments. … Only write comments when they explain
> genuinely non-obvious business logic, important edge cases, security
> constraints, or implementation decisions."
>
> "Complete the implementation and testing, but remember the previous
> instruction: DO NOT SUBMIT THE ASSIGNMENT OR EMAIL HR. Wait for my
> explicit approval."

This instruction arrived after the initial implementation had already been
completed and pushed to my fork, so the PR study was done retrospectively
and any justified improvements were then made as additional commits
(step 13–14 below). I am recording that timing here rather than implying
the study happened first.

### Prompt 4 — incident report format

I then provided the structure I wanted for the final incident report
(Incident 01–06 with Problem / Root Cause / Implementation / Regression
Test / Verification, followed by a final verification table). Its summary
numbers (13 regression tests added, 17 total passing) match the verified
results below.

### Prompt 5 — this transcript revision (key excerpts)

> "I want you to revise `TRANSCRIPT.md` to accurately represent this project
> as a collaborative effort between me (the student developer) and AI
> assistance."
>
> "My contribution was approximately 50%, with the remaining work involving
> AI assistance."
>
> "Do not push additional changes without my explicit approval."

---

## Chronological log (summary, written from session tool outputs)

Several actions below were executed by the AI inside the OpenCode session
under my direction and GitHub/Git identity; my review points are the
prompts above and the completion reports between stages.

1. **Environment and fork.** Node v24.16.0 / npm 11.13.0 / git / GitHub CLI
   were checked; I was already authenticated to GitHub as `MauryaQbit`.
   My fork `MauryaQbit/lead-desk` was created from `devmojito/lead-desk`
   and cloned locally, with upstream push disabled.
2. **Codebase investigation (no changes yet).** With AI assistance I worked
   through the README, `package.json`, all server files, migrations
   001–003, tests/helpers, and the React frontend, and confirmed the six
   root causes from the code before editing anything.
3. **Baseline.** `npm install` succeeded. The 4 existing tests passed when
   run by file. `npm test` failed on Windows (`Cannot find module
   '...\lead-desk\test'`) — pre-existing in the untouched repo; I later
   asked for this to be handled minimalistically (step 11).
4. **Bug 1 (digest timezone).** `test/digest.test.js` was created: a
   `TZ=UTC` child-process test asserting exact IST window instants, plus an
   end-to-end test with a 01:00 IST lead. With `TZ=UTC` both failed on the
   original code (start `2026-01-01T00:00:00.000Z` instead of
   `2025-12-31T18:30:00.000Z`; digest contained only `['Midday']`). The
   fix added `+05:30` to the start boundary in `digest.js`. Committed
   `f8a0e35`. (Process note: the first version of this test hung after
   failing because an assertion threw before the test server closed; this
   was diagnosed in-session, the hung processes were stopped, and later
   tests close servers in `finally` blocks.)
5. **Bug 2 (in-memory counter).** `test/stats.test.js` was created
   (fresh-instance visibility via a second `createApp()` on the same DB,
   and IST-day boundaries with a fake clock). Both failed originally
   (`leadsToday: 0`). The in-memory counter was removed; `istDayWindow()`
   was added to `digest.js`; `/api/stats` now counts rows in SQLite for
   today (IST). Committed `16a53bc`.
6. **Bug 3 (N+1).** `db.prepare` wrapping was verified as a way to count
   queries, then `test/leads-list.test.js` was created (50 leads, ≤ 2
   queries asserted, owner/notes fields checked). The original code used
   77 prepared statements. The per-lead loop was replaced with one query
   using `LEFT JOIN users` and a grouped notes subquery. Committed
   `62c231c`.
7. **Bug 4 (manager access).** `test/access.test.js` was created covering
   admin / manager / member for list, detail, and note creation. All 3
   tests failed originally (sales manager saw accounts leads; detail 200
   not 404; notes 201 not 404). `leadScope()` was fixed (manager = own
   team) and applied to detail/notes via `visibleLead()` returning 404 for
   out-of-scope leads. Committed `275f908`.
8. **Bug 5 (notes migration).** `test/notes-migration.test.js` staged a
   production-like database (001–002, body-only note, then 003) with the
   real migration runner. It failed originally: no repair migration ran.
   `004_fix_notes_content.sql` was added (003 untouched) and `seed.js` was
   made to write both `body` and `content`. Committed `2d64ab4`.
9. **Bug 6 (duplicates).** `test/idempotent-leads.test.js` was created
   (sequential and concurrent duplicate `submission_id` submissions). Both
   failed originally (different ids returned). A unique-index migration
   was added, the handler returned the existing lead id (201, no second
   email) on duplicates, and insertion moved before emailing. Committed
   `8a66159`.
10. **Full verification.** All test files passed explicitly (15/15 in IST
    and with `TZ=UTC` at that stage). Clean-database migrations applied
    001–005; a seeded temp database had 400 leads / 399 notes all with
    content; the API started (`/api/health` OK) and the frontend built.
    A manual check confirmed submissions without a `submission_id` still
    create separate leads.
11. **`npm test` portability.** The test script was changed to
    `node --test test/**/*.test.js` so `npm test` works on Windows as well
    as Linux; verified via `npm test`. Committed `406d302`.
12. **Documentation and first push.** `INCIDENTS.md` and the first version
    of this file were written and the fork was pushed
    (`github.com/MauryaQbit/lead-desk`). No email was sent and nothing was
    submitted to Marketing Mojito. I then reviewed the completion report
    and issued Prompt 3.
13. **Existing-PR study.** Following my instruction, all 7 upstream PRs
    (6 open, 1 closed, 0 merged) were listed with the GitHub CLI; their
    descriptions, commit histories, server diffs, and reviews/comments
    were examined. There are no maintainer reviews on any PR; PR #2 had the
    only substantive bot review (CodeRabbit), other PRs only had
    "skipped review" bot comments, and PR #5's Copilot review could not run
    (quota). All seven PRs converged on the same core fixes. Approaches
    considered but not adopted included extra index migrations, a separate
    submissions table, an `Intl`-based timezone helper, a frontend
    in-flight guard, half-open digest windows, and CodeRabbit's
    pending-email and payload-conflict suggestions, as explained in my
    final report.
14. **PR-review improvements.** (a) Unknown roles fail closed (`1 = 0`) —
    new unit test failed before, passes after (`d3fdb83`). (b) Migration
    005 now clears `submission_id` on later duplicate rows (earliest kept,
    rows preserved) before creating the partial unique index — new staged
    test failed before with "UNIQUE constraint failed", passes after
    (`9acc3dc`). (c) The handler now claims submissions with one atomic
    `INSERT ... ON CONFLICT ... DO NOTHING`; behaviour unchanged
    (`3ddc17c`). (d) Comments that restated code were removed or trimmed,
    keeping only genuinely non-obvious ones, per my clean-code rules
    (`6fc38b1`, with documentation updates).
15. **Incident report and final verification.** I provided the report
    structure in Prompt 4, and the completed report was produced from the
    verified results: `npm test` passes 17/17 (4 pre-existing + 13 new) in
    local timezone and with `TZ=UTC`. Work stopped again for my review;
    still no email or submission to Marketing Mojito.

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

## What could not be verified

- There is no share link or unedited chat export available from this
  environment, so the summary log above cannot be replaced with a verbatim
  transcript here. The excerpts in the prompt sections are verbatim;
  everything else is labelled summary.
- My approximately 50% contribution figure is my own overall estimate as
  instructed above; no per-task time records were kept, so no finer split
  is claimed.
- Beyond the prompts, reviews, and decisions recorded in this conversation,
  I have no separate evidence (such as manually edited files outside this
  session) to claim, and I have not invented any.
