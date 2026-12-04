# Learner-journey simulation: results (step 3 of 3)

Every persona of `docs/testing/learner-journey-scenarios.md` (P1–P3, E1–E10) was replayed day by day from
1 Dec 2023 to 25 Jan 2027 through the app's own code, and the catalogue's 145 test cases were run against it.
Report only: no app code was changed in that run. The fixes that followed are in "Fix round" below.

- **Code under test:** `test/learner-journey` at `4ebe884`. That is step 1 (`c398849`), the catalogue (`7568802`)
  and PR #32 (`feat/school-year-calendar`) up to `eb40490`. While this run was in progress, PR #32 gained the
  fixes `c2bfe68` (B0), `32769e8` (B1), `06dc624`, `8688b11` and `eb40490` (B2), and they were merged into this
  branch. The results below are for that code.
- **Decisions checked:** 0039, 0040, 0045 (accepted). Tests assert the behaviour those decisions and the
  catalogue call correct, so **a failing test is a finding**. Tests whose correct behaviour depends on an open
  owner question are `todo` (Q1–Q12).

## How to run

| Command | What it does |
|---|---|
| `npm run journey:simulate` | Replays all 13 personas (about 8 s) and writes `tests/journey/output/<persona>.json` (one row per day) and `<persona>-weekly.md` (one row per week). |
| `npm run test:journey` | Runs the 145 catalogue cases plus 2 extra checks and writes `output/summary.md`. Exits non-zero while findings fail. CI runs `npm test`, which does not include this suite. |
| `npm run journey:db` | Starts a throwaway **local** Postgres (Supabase image `17.6.1.155`, bound to 127.0.0.1) and applies every migration. Without it, the 7 database cases are skipped. |
| `npm run journey:screens` | Takes the 375 px screenshots (see "UI evidence"). Needs `next dev` on port 3417 pointed at `http://supabase.journey.invalid`, and `PLAYWRIGHT_CORE` (and optionally `CHROMIUM_PATH`) set to a local Playwright install. The repo does not depend on Playwright. |

## How the simulation works

- **Real code, injected dates.** A settable clock replaces the global `Date`, so the code's own `new Date()`
  calls in route handlers, `snoozeUntil` and the home page's `today` all see the simulated time. Timezone is
  `Africa/Johannesburg` (catalogue A2), except in the B8 check, which runs in UTC.
- **What is called:**
  - The route handlers themselves: `GET/POST /api/report-prompt`, `GET /api/alerts`, `POST /api/analyze` and
    `GET /api/exam-dates`.
  - The lib functions: `school-calendar`, `school-progress`, `report-prompt`, `festive-plan`, `quest`,
    `quest-data`, `exam-dates`, `alerts` and `enrolment-history`.
  - The logic that lives inside components, evaluated from the source files themselves
    (`tests/journey/harness/source.mjs` strips the TypeScript types and runs the slice):
    - the home page computations (`app/page.tsx`, from `today` to the quests);
    - AppShell's `termLabel`;
    - the setup and profile enrolment writes;
    - the uploader's default term, `filing` and `termOptions`;
    - Progress's `monthGrid` and accuracy.

    When that code changes, the simulation follows it.
  - Only the home page's header sentence and mission paragraph (JSX) are transcribed by hand.
  - `RolloverDialogView`, `ReportBannerView`, `FestivePlanView` and `FestiveCard` are rendered to HTML with
    `react-dom/server`.
- **The database is an in-memory fake** (`tests/journey/fakes/db.mjs`). It answers the PostgREST queries the
  code sends: selects with embedded relations, filters, order and limit, single/maybeSingle, upsert with
  `onConflict`/`ignoreDuplicates`, and the migrations' unique keys. It differs from the real database in three
  ways:
  - It has no RLS. Each persona has its own database.
  - `confirm_enrolment` and `answer_rollover` are JavaScript ports of the SQL in migration `20261203130000`.
  - It can play "migration missing" (missing tables and columns, the `report_needed` kind rejected).
- **The real SQL** (RLS, grants, the RPCs, unique keys and both backfills) runs on the throwaway local Postgres
  for TC-002, TC-071 to TC-075, TC-101 and TC-126.
- **Fixtures** stand in for production-only data: the CAPS catalogue (12 subjects per grade, with Term 1 topics
  for all but History and Tourism) and a 2026 NSC paper timetable inside the verified 13 Oct – 26 Nov window
  (P3's last paper is 20 Nov; P1's and E2's is 26 Nov). Report marks are given to the analysis job directly,
  so the AI reader (`report-analysis-worker`) is never called.
- **Safety:** nothing ran against a remote database or a deployed app. The Supabase modules are swapped for the
  fake. Screenshots point the app at `http://supabase.journey.invalid`, and every request that is not
  localhost is answered locally or aborted.

## Totals

| | Count |
|---|---|
| Catalogue cases | **145** |
| Passed | **128** |
| Failed (findings) | **13** |
| Todo (owner question) | **4** |
| Skipped / errors | 0 / 0 (local Postgres was up) |
| Extra checks (B8, B17) | 2, both failed (bugs confirmed) |

## Failing cases

"Date" is when the case was observed in the replay. In the "Where" column, file:function is where the
behaviour comes from.

| ID | Persona | Date | Expected | Actual | Where | Bug |
|---|---|---|---|---|---|---|
| TC-018 | P2 | 2026-11-28 | App bar "Year-end exams done · school closes 9 Dec (provisional)": the Grade 10–11 window is unverified | "Year-end exams done · school closes 9 Dec" | `lib/school-calendar.ts:rawCalendarStatus` (uses `academic_years.verified`) | B10 |
| TC-044 | P3 | 2026-11-21 … 26 | Own last paper 20 Nov: home and app bar both show results pending from 21 Nov | 21 Nov: home has no stage and the app bar says "Term 4 · Week 7 of 10". 22–26 Nov: home says pending, the app bar still says "Term 4 · Week 7/8 of 10" | `components/AppShell.tsx:termLabel` (no `papersDone`); `lib/exam-dates.ts:getExamDates` | B7, B17 |
| TC-045 | E3 | 2026-12-03 | Late-joining Grade 12 treated one way: no results stage and no "exams done" for an NSC they did not write | No stage, but the app bar says "Year-end exams done · school closes 9 Dec" | `lib/school-calendar.ts:matricStage` vs `calendarStatus(12)` | B14 |
| TC-075 | (local DB) | migration time | Every Grade 10–12 learner active in 2026 has a 2026 enrolment (0039 Consequences) | A learner created in June 2025, still Grade 11 in 2026, gets a **2025** row | migration `20261203130000` backfill (`school_year_of(created_at)`) | **B18 (new)** |
| TC-079 | P2-like | 2027-01-20 | A skipped year still gets its enrolment row (0039: one row per learner per school year) | Rows 2025 and 2027 only; asked once "Did you pass to Grade 11?" from Grade 10 | `lib/school-progress.ts:rolloverPrompt`; `answer_rollover` | B15 |
| TC-080 | P2-like | 2027-01-13 | After "Change answer" and a reload, the question shows again | The picker resumes with the old answer (`onBack` writes nothing) | `components/RolloverDialog.tsx` `onBack` | B16 |
| TC-118 | P2 | 2026-10-20 | With no asked report (migration missing) in Term 4, the uploader defaults to Term 3 | "Term 4" | `components/DocumentUploader.tsx` default term (`currentTerm`) | B16 |
| TC-131 | E5 | 2027-03-22 | Once Fundza stops asking (after Term 1), its report alerts are no longer left unread | `report:2026:t3` and `report:2026:t4` still unread | `lib/report-prompt.ts:closeUploadedReportAlerts` (only on upload) | B11 |
| TC-154 | P2 | 2024-12-20 | With "I'm repeating Grade 10" on, the home card says "Get ready for Grade 10", like the page title | Card "Get ready for Grade 11" | `components/FestivePlan.tsx:FestiveCard` | B6 |
| TC-176 | P3, P1 | 2026-12-03 | XP, level and days practised count every quiz | P3 shows 49,840 XP (L32) against a real 100,440 (L45). P1 shows 45,000 (L30) against 62,820 (L35), and Progress shows 500 days against 698 | `app/page.tsx`, `app/progress/page.tsx`, `lib/quest-data.ts:loadQuestStats` (`limit(500)`) | B3 |
| TC-179 | P1 | 2026-03-30, 03-31, 08-31, 11-30 | The Progress month grid has a cell for today | No cell on those four days (35 cells only) | `app/progress/page.tsx:monthGrid` | B4 |
| TC-180 | P1 | 2026-11-30 | "N days practised" under "November 2026" counts November (19) | 500 (all-time, latest 500 quizzes) | `app/progress/page.tsx` | B4 |
| TC-183 | E8 | 2026-08-09 23:55 → 00:05 | A home page left open past midnight resets "Today" and "practised today" | Still 10 questions and practised (`today` memoised at mount) | `app/page.tsx` `useMemo(() => new Date(), [])` | B9 |
| X-B8 | E8 | 2026-12-09 00:30 SAST | On a UTC server, `/api/report-prompt` on closing day asks for the Term 4 report | Term 3 (the server is still on 8 Dec) | `app/api/report-prompt/route.ts` (`new Date()` on the server) | B8 |
| X-B17 | P3 | 2026-11-21 | In SAST, `/api/exam-dates` on 21 Nov no longer lists the 20 Nov paper | Lists "2026-11-20 English Home Language Paper 3" as upcoming | `lib/exam-dates.ts:getExamDates` (`fromIso` = `toISOString()` of local midnight) | **B17 (new)** |

### New bugs

- **B17. `getExamDates` is a day late east of UTC.** `fromIso = new Date(localMidnight).toISOString()` is the
  previous day in SAST, so yesterday's papers count as upcoming. `papersDone` (and with it the results-pending
  stage and exam mode) then flips a day late. It does not happen in a UTC process (Vercel), but it does in
  local development and in any SAST process. This is the first half of TC-044.
- **B18. The enrolment backfill uses the year the learner joined, not 2026.** A learner created before
  14 Jan 2026 gets a backfilled row for that earlier year, against 0039's "Learners active in 2026 get a 2026
  enrolment". The 2027 rollover still asks from the right grade only if their current grade did not change
  since they joined, and `gradeIn(2026)` falls back to the current grade. Impact is likely small: production
  learners appear to date from Sep 2026 (the baseline migration), but this was not checked against data.

## Suspected bugs B0–B16: confirmed or not reproduced

| Bug | Result | Evidence |
|---|---|---|
| B0 new Grade 12 gets last year's NSC stage | **Not reproduced (fixed by `c2bfe68`)** | TC-046, TC-117 pass. P2 (19 Jan 2027) and E1 (13 Jan 2027) are Grade 12 with no stage and can still file the Grade 11 Term 4 report. |
| B1 December sign-up promoted twice | **Not reproduced (fixed by `32769e8`)** | TC-077 passes. P1 picks "2024: the grade I start on 17 Jan" at setup and gets a 2024 enrolment, no 2023 report prompt, no festive card in Dec 2023 and no rollover in Jan 2024. |
| B2 no closing-day Term 4 reminder for diligent learners | **Not reproduced (fixed by `05ad523`/`eb40490`)** | TC-120, TC-121 pass: P1 (2025) and P2 (2026) get `report:Y:t4` "School closes today…" on closing day. The catalogue's `…:t4:reminder` key no longer exists; the Term 4 alert on closing day is the reminder. |
| B3 500-quiz cap | **Confirmed** | TC-176 |
| B4 no weekly figure, month grid and day count wrong | **Confirmed** (grid, count); the weekly figure is todo Q10 | TC-179, TC-180, TC-181 |
| B5 nothing works before 2026 | **Not reproduced (step 1 seeded 2023–2025)** | TC-014, TC-016, TC-023, TC-094, TC-112, TC-159 pass |
| B6 failed report treated like none; card ignores "repeating" | **Confirmed** (card); the failed-report part is todo Q3 (still says "assumes you pass to Grade 11") | TC-154, TC-149 |
| B7 app bar and home disagree for an early finisher | **Confirmed** | TC-044 |
| B8 server dates in UTC | **Confirmed in a UTC process** (assumes the Vercel function runs in UTC, the platform default; the deployed `TZ` was not checked) | X-B8 |
| B9 home keeps yesterday after midnight | **Confirmed** (AppShell recomputes correctly: TC-031 passes) | TC-183 |
| B10 exams-done label not provisional | **Confirmed** | TC-018 |
| B11 report alerts never expire | **Confirmed** | TC-131 |
| B12 pre-migration uploads filed by calendar year | **Not reproduced (fixed by the backfill in `51ec9c7`)** | TC-101 passes on local Postgres (a Term 4 job sent 5 Jan 2027 is backfilled to 2026). `reportPrompt` still falls back to the `created_at` year for a null `academic_year`, but after the migration no such rows remain. |
| B13 matric has nowhere to go after re-marks | Todo Q8 (observed: E2 sees "Term 1 · Week 2 of 10" on 26 Jan 2027) | TC-053 |
| B14 late-joining matric half this year, half next | **Confirmed** | TC-045 |
| B15 a skipped year is lost | **Confirmed** | TC-079 |
| B16 smaller items | **Partly confirmed:** "Change answer" not saved (TC-080) and uploader defaults to Term 4 (TC-118). **Fixed:** the Term 4 alert now has the provisional note (TC-124 passes). **By design:** an unfinished quiz earns 10 XP per correct answer and no completion bonus, as `lib/quest.ts` documents (TC-170 passes; the owner may still want it changed). **Not simulated:** AppShell's grade-less label while the grade loads. | |

## Fix round (3 Dec 2026)

The findings above were then fixed on `test/learner-journey`, test-first, one commit per bug, with decision
0050 (accepted) implemented. Before starting, the latest `origin/feat/school-year-calendar` was merged
(`605461f`, clean): it brought PR #32's own fixes for B3 (`09d8b8e`), B4 (`3a05784`) and B6 (`e10c0a7`), so
the harness was updated to follow that code rather than fixing them again. While this round ran, PR #32 also
fixed B8 (`e2ff0a3`, `lib/sa-time.ts`), B9 (`2a57463`, `lib/use-today.ts`) and B7 (`675faa7`). This branch had
its own fixes for those three (`94bbe88`, `ba87fa4`, `b314edf`); on the coordinator's call the second merge keeps
PR #32's versions and drops this branch's duplicate helpers (`lib/sa-date.ts`, `examPapersLeft`), keeping only
the South African day for quiz attempts in `lib/quest.ts` (on top of `sa-time.ts`), the two-zone extra checks and
the harness changes. PR #32 then also fixed B10 (`2bfe8b3`), B11 (`83417ef`) and B12 (`c479759`) and moved the
next-year `confirm_enrolment` into migration `20261203150000` (`89fa534`); a third merge keeps those and drops
this branch's B10 and B11 code. A fourth merge keeps PR #32's B13 "finished" stage (`931b33c`) and build fix (`fb416ce`)
and drops this branch's `matric_done` stage; a fifth merge brings `d3d1e2b` (NSC results for 2023-2025). Decision 0049 (festive plan and a
failing Term 4 report) is only proposed, so TC-149 stays todo Q3.

| Bug | Commit | Case now passing | What changed |
|---|---|---|---|
| B3, B4, B6 (PR #32) | `b1a4d22` | TC-176, TC-179, TC-180, TC-154 | Harness only: attempts read through `loadAllAttempts` (the fake caps each request at `max_rows` 1000 and supports `range`), Progress evaluated from its own source, festive card rendered from `FestiveCard`. B3 is paged reads, not an aggregate query: that is PR #32's choice. |
| B8, B17 | PR #32 `e2ff0a3`; this branch `94bbe88` (extra checks, quest days), merge | X-B8, X-B17 (each in a UTC and an SAST process) | PR #32's `saWallClock`/`saToday` give the server the South African day, and `getExamDates`' from-date now uses it (B17). This branch adds: quiz attempts count on their South African day (`lib/quest.ts`), sign-up instants compared as SA days, and both extra checks run in UTC and SAST. |
| B7 | PR #32 `675faa7` | TC-044 | `ownPapersDone` in `lib/school-calendar.ts`, used by the home page and AppShell. |
| B9 | PR #32 `2a57463` | TC-183 | `lib/use-today.ts:useToday` moves on at midnight and when the tab is shown or focused; home, Progress and AppShell use it. |
| B10 | PR #32 `2bfe8b3` | TC-018 | `yearEndWindowDone`: "Year-end exams done" is provisional when the exam window or the year is unverified. This branch's `7d6d289` was dropped in the third merge; its B14 rule (never for Grade 12) stays. |
| B11 | PR #32 `83417ef` | TC-131 | `closeStaleReportAlerts` with `openReportAlertPrefix`: every unread report alert except the one asked for now (none while snoozed). This branch's `1b18a2d` was dropped in the third merge. |
| B12 | PR #32 `c479759` | TC-101 | Uploads without `academic_year` count under the backfill's year (`reportAcademicYear`). |
| Next-year `confirm_enrolment` | PR #32 `89fa534` | TC-077 | Moved from `20261203130000` into its own migration `20261203150000`; this branch's backfill fix was renumbered to `20261203155000` to keep timestamps unique and in order. |
| B14 | `9353f78` | TC-045 | `calendarStatus` never says "Year-end exams done" to Grade 12: writers get the matric stage, so only non-writers saw it. |
| B18 | `b4f65e5` | TC-075 | New migration `20261203155000`: the backfill year is the school year of the latest sign-up, quiz or report upload (capped at today's). `20261203130000` is not edited. |
| B16 (uploader) | `01a3f8e` | TC-118 | `defaultUploadTerm`: Term 3 during Term 4 until closing day. |
| B16 (change answer) | `fd569da` | TC-080 | New migration `20261203160000`: `withdraw_rollover_answer(p_year)`, a checked RPC; the dialog calls it. |
| B15 | `be21d6c` | TC-079 | New migration `20261203170000`: `answer_missed_year()`. Each missed year is asked first, oldest first, and saved confirmed with no subjects; then this year as before. |
| 0050 weekly figure | `d996a97` | TC-181 (was todo Q10) | `weekPractice`: this Monday-to-Sunday week (SAST), days of 7, questions and accuracy, on Progress. |
| 0050 matric done (B13) | PR #32 `931b33c` | TC-053 (was todo Q8), TC-043 updated | `matricStage` stage `finished` after `remarkClose` for a learner who wrote that NSC (needs enrolments; none later): app bar "NSC 2026 completed", next steps "Add your NSC results" and "Plan a rewrite", no Grade 12 missions or exam alerts. This branch's `matric_done` (`75647f6`, with an APS/rewrite summary and a tertiary-applications step) was dropped in the fourth merge. |

### Totals before and after

| | Report above (`4ebe884`) | After the merge, before fixes | After the fix round |
|---|---|---|---|
| Catalogue cases | 145 | 145 | 145 |
| Passed | 128 | 127 | **143** |
| Failed | 13 | 11 | **0** |
| Todo | 4 | 4 | **2** (TC-078 Q1, TC-149 Q3) |
| Errors | 0 | 3 (harness out of date) | 0 |
| Extra checks (X-B8, X-B17) | 2 failed | 2 failed | **2 passed** |
| `npm test` | 124 passed | 124 passed | **160 passed** (after the fifth merge of PR #32) |

TC-078 (Q1) stays todo: decision 0047 now asks at setup which year the grade is for, and E9 answers "2026", so
the observed question is the expected one; the case was left for the owner to close.

### Choices beyond the decisions (for the decision log)

- **B8/B17 timezone rule:** PR #32's rule stands (server code passes `saWallClock()`; the calendar helpers
  read local fields). On top of it, quiz attempts and sign-up instants are turned into South African days with
  `saToday`, so streaks and "practised today" do not depend on the browser's zone. `tsconfig.json` gains
  `allowImportingTsExtensions` so `lib/school-calendar.ts`, `school-progress.ts` and `quest.ts` can import
  `./sa-time.ts` and still load in `node --test`.
- **B15:** missed years are asked about one by one, oldest first ("In 2026, did you pass to Grade 11?"),
  through a new checked RPC `answer_missed_year` (0045 is kept: `answer_rollover` still only takes the current
  year). A missed year is confirmed with no subjects; reaching Grade 12 in a missed year ends the rollover.
- **B16:** `withdraw_rollover_answer` is a new checked RPC (only the learner's own unconfirmed rollover row for
  the current year).
- **B18:** a new migration rather than editing `20261203130000`; the year is the school year of the learner's
  latest sign-up, quiz or report upload, never later than today's. If it is applied after 13 Jan 2027, a
  learner who practised in January before rolling over would get the new year with last year's grade.
- **B10:** PR #32's rule (provisional if either the exam window or the academic year is unverified).
- **B14:** no Grade 12 ever gets "Year-end exams done".
- **0050 matric done:** PR #32's `finished` stage is kept. It has no results summary (APS, subjects below the pass mark) and no tertiary-applications step, which 0050 mentions; that gap is open.
  (Life Orientation excluded); the stage lasts until the learner is enrolled in Grade 12 again.

## Todo cases by owner question

Q1 and Q3 were closed on 4 Dec 2026 (branch `fix/q1-q3-journey-questions` off `develop-v2`); with the database
cases the suite is 145 of 145 catalogue cases passing, no todo, plus the extra checks X-B8, X-B17 and X-Q3.

- **Q1 (TC-078, now a normal case):** decision 0047's setup question answers it. E9 answering "2026: the grade
  I'm finishing" is asked "Did you pass to Grade 12?" on 13 Jan; the same sign-up answering "2027" gets a 2027
  Grade 11 enrolment and no question. The case checks both, and that the question is only asked from Term 4 to
  the next school year.
- **Q3 (TC-149, now a normal case; X-Q3 new):** decision 0049 answers the plan part: a report below the
  promotion rule says so, is not the official result, leads with "I'm repeating", and never switches the plan by
  itself. The rollover part is new (proposed decision 0054): "Did you pass to Grade N+1?" shows the same note
  under the question when last year's Term 4 report in Fundza is below the rule. Both answers stay, in the usual
  order.

| Question | Case | Observed today |
|---|---|---|
| Q8 (post-matric state) | TC-053 | From 26 Jan 2027, E2 (a 2026 matric) sees "Term 1 · Week 2 of 10" and Grade 12 teaching missions. |
| Q10 (weekly figure on Progress) | TC-181 | No weekly figure. The expected "days practised this week" is in every `<persona>-weekly.md`. |

Related questions with no todo case: Q7 (independent schools: TC-030 passes because 0039 says to use the public
calendar, so E10 is asked to roll over on 13 Jan, a week before their school opens). Q11 (inactivity nudge:
TC-175 passes on streak and XP; no alert exists). Q12 (E7's plan skips public holidays by default).

## Persona journeys

Weekly tables: `tests/journey/output/<persona>-weekly.md`. "Real" XP counts every quiz; "shown" is what the
home page shows, capped at the latest 500 quizzes (B3).

- **P1, steady progresser.** Signs up on 15 Dec 2023 and, since setup now asks which year the grade is for,
  enrols for Grade 10 in 2024. No prompts in the Grade 9 holidays. Uploads every term report on the term's
  last day, so the report banner never appears. Gets the closing-day Term 4 alert in 2024 and 2025. Rolls
  over on 15 Jan 2025 (Grade 11) and 14 Jan 2026 (Grade 12), keeping all 7 subjects. Writes the NSC until
  26 Nov.
  - **3 Dec 2026:** Grade 12. App bar "NSC done · results in 40 days"; home "NSC 2026 finished. Here's what to
    do while you wait." No report prompt or plan. Shown 45,000 XP (L30) against a real 62,820 (L35). Streak 4,
    4 days this week.
  - **12 Jan 2027:** "NSC results out · re-marks until 25 January", mission "Add your NSC results". Uploads the
    statement (filed 2026, Grade 12). XP still frozen at 45,000 against a real 64,980.
- **P2, struggling learner.** Signs up 20 Jan 2024 as Grade 10 and practises 1–2 days a week.
  - 2024: snoozes the 2024 Term 3 prompt (1 Oct) and the Term 4 prompt (12 Dec). Each snooze comes back as an
    `…:after-<date>` alert. Uploads a failing Term 4 report on 17 Dec (HL 35%) and switches the plan to
    "repeating". The home card still says "Get ready for Grade 11" (B6).
  - 2025: answers "I'm repeating Grade 10" on 18 Jan (the persona's Saturday practice makes that their first
    sign-in, not 21 Jan as the catalogue says).
  - 2026: "Yes, Grade 11" on 17 Jan (not 20 Jan as the catalogue says). Uploads the 2025 Term 4 report on
    10 Feb, which closes those alerts. Snoozes the 2026 Term 3 prompt twice: the row is upserted and the later
    end wins.
  - **3 Dec 2026:** Grade 11. "Year-end exams done · school closes 9 Dec" (not marked provisional: B10).
    "Term 3 now (2026, Gr 11)". Card "Get ready for Grade 12": the plan assumes a pass and has 30 study days
    (34 with public holidays). 8,580 XP, L13.
  - **12 Jan 2027:** still Grade 11 in the holidays, "Term 4 required (2026, Gr 11)" after a snooze on 15 Dec.
    One study day left.
  - Moves to Grade 12 on 19 Jan 2027 with no NSC stage (B0 fixed), still asked for the Grade 11 Term 4 report,
    and `/upload` offers Term 4.
- **P3, fast catch-up.** Joins 6 Nov 2024 in Grade 10 ("current" year) and uploads Term 3 at once.
  - Plan gaps come from that report (Physical Sciences 35% first). The passing Term 4 report on 11 Dec turns
    on "pass shown".
  - Rolls over on 15 Jan 2025, swapping Accounting for Geography, and to Grade 12 on 14 Jan 2026. The 2025
    "Final Exam" report counts as Term 4.
  - Own last paper 20 Nov. Results pending shows on the home page from 22 Nov (21 Nov is lost to B17); the app
    bar keeps "Term 4 · Week 7/8 of 10" until 27 Nov (B7).
  - **3 Dec 2026:** "NSC done · results in 40 days". Shown 49,840 XP (L32) against a real 100,440 (L45).
  - **12 Jan 2027:** results out, NSC statement uploaded. Shown 50,000 against a real 107,440.
- **E1** (joins Grade 11 on 2 Feb 2026, no report). Snoozed on 5 Feb.
  - **3 Dec 2026:** "Term 3 now"; card "Get ready for Grade 12".
  - **12 Jan 2027:** "Term 4 required (2026, Gr 11)".
  - 13 Jan: rolls over to Grade 12 with no NSC stage.
- **E2** (Grade 12, joins 17 Aug 2026). `window:nsc-2026` alert on 29 Sep. Exam mode from 6 Oct. Trial report
  filed under 2026.
  - **3 Dec 2026:** results pending, 40 days.
  - **12 Jan 2027:** results out, statement uploaded.
  - From 26 Jan 2027: a 2027 Grade 12 again (Q8).
- **E3** (Grade 12, joins 30 Nov 2026).
  - **3 Dec 2026:** no stage, but "Year-end exams done · school closes 9 Dec" (B14).
  - **12 Jan 2027:** "School holidays · Term 1 starts 13 Jan", no results stage.
- **E4** (subject changes). Mathematics → Mathematical Literacy (2025) and Geography → Tourism (2026), both
  saved. In Term 1 of 2026 still asked for the 2025 Grade 11 Term 4 report.
  - **3 Dec 2026:** Grade 12, results pending.
  - **12 Jan 2027:** results out.
- **E5** (never uploads).
  - **3 Dec 2026:** "Term 3 now (2026, Gr 10)".
  - **12 Jan 2027:** "Term 4 required (2026, Gr 10)".
  - Rolls over to Grade 11 on 13 Jan. After Term 1 its report alerts stay unread (B11).
- **E6** (inactive for all of Term 2). Streak 1 on return (21 Jul) and XP unchanged by the gap. No inactivity
  alert (Q11).
  - **3 Dec 2026:** Grade 11, "Term 3 now".
  - **12 Jan 2027:** "Term 4 required".
- **E7** (weekends and public holidays only). Streak 4 on Family Day, 0 on the Wednesday after.
  - **3 Dec 2026:** Grade 10, streak 0.
  - **12 Jan 2027:** "Term 4 required (2026, Gr 10)". The festive plan skips the public holidays it practises
    on (Q12).
- **E8** (across midnight). 9 Aug 23:50 and 10 Aug 00:10 count as two days (streak 3). The app bar switches to
  "(observed)" after midnight. A home page left open does not (B9). On a UTC server at 00:30 SAST on closing
  day, the prompt is still Term 3 (B8).
- **E9** (account 1 Jan 2027). Grade 11 for 2026: card "Get ready for Grade 12" and "Term 4 required (2026,
  Gr 11)" on 12 Jan. Asked "Did you pass to Grade 12?" on 13 Jan, then Grade 12 with no NSC stage (Q1).
- **E10** (independent school). Follows the public calendar (0039): "Term 3 now" on 4 and 7 Dec after their
  school has closed, and the rollover on 13 Jan, a week before their school reopens (Q7).

## UI evidence

Screenshots at 375 px (device scale 2, Africa/Johannesburg, clock faked to the moment) of the real app running
locally with `next dev`. They are in `tests/journey/output/screens/` and are not committed. File names are
`<persona>-<moment>-<date>.png`. The list is in the step 3 hand-off. P2 and P3 have no account for the Dec 2023
sign-up; for "first day of Grade 10" P2 is shown on its sign-up day (20 Jan 2024) and P3 on its join day
(6 Nov 2024). Full-page shots show the fixed bottom navigation and Next's dev indicator overlapping content.
No fixture route was added to the app.

## What could not be simulated

- **Production-only data:** the real CAPS catalogue, the topic tree and the 2026 exam timetable (fixtures stand
  in), and real report extraction (marks are given to the job directly).
- **Vercel's runtime timezone:** B8 is shown in a UTC process; the deployed function's `TZ` was not checked
  (no remote calls).
- **RLS on the fake:** row-level security is checked only on the local Postgres (TC-074). The fake does not
  enforce it.
- **Live UI timing:** AppShell's grade-less label before the grade loads (B16), and a real tab left open past
  midnight. B9 is shown by re-evaluating the home logic with the memoised `today`.
- **After the timeline:** days after 25 Jan 2027 appear only in targeted cases (E5 on 20–22 Mar 2027, E2 on
  26 Jan, the 2027 rewrite alerts).
