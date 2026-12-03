# Fundza Architecture: Evidence-Led Exam Preparation

Status: **Proposed**. Drafted 2026-11-09. Owner: Fundza engineering.
Supersedes the phase order in `blueprint.md` for all work after the V2 release. It keeps the stack boundary from that document: Next.js, Supabase and Gemini.

## 1. What Fundza is for

> Fundza knows where each learner stands against what the Department of Basic Education (DBE) will examine at this point in the school year, and gives them the next thing to practise.

Five commitments follow from that:

1. **Real exam questions come first.** Practice is built on official past papers and memos. AI-generated questions are a supplement, never the backbone.
2. **The learner's own evidence drives the picture.** School reports, marked tests and exam scripts are the strongest signal of where a learner stands. Fundza asks for as much of it as possible and keeps it current.
3. **The curriculum is the spine.** Every question, guide, piece of evidence and mastery score is tagged to the same CAPS curriculum tree and to the DBE Examination Guidelines.
4. **The calendar is live.** Fundza always knows the current term, the next assessment and what it covers, including for learners who register before their year starts.
5. **The learner does the work.** AI explains, hints and checks. It does not answer for the learner before they have attempted the question.

Grade 12 is the only grade open at launch. Grades 10 and 11 use the same model and open once the intake funnel meets its targets (see §9).

## 2. The core loop

```mermaid
flowchart LR
  A[Intake<br/>who, where, which subjects] --> B[Evidence<br/>reports, tests, exams]
  B --> C[Learner model<br/>mastery per curriculum node]
  K[Curriculum spine<br/>CAPS + Exam Guidelines + ATP] --> C
  Q[Question bank<br/>past papers + memos] --> D
  CAL[Academic calendar<br/>terms + assessment windows] --> D
  C --> D[Plan<br/>what to do today]
  D --> E[Practice<br/>attempt → mark → explain]
  E --> C
  E --> F[Next school result arrives]
  F --> B
```

Two kinds of evidence close the loop:
- **Fundza practice**, which updates the learner model continuously.
- **New school results**, which recalibrate it. Fundza predicts each term mark, and the next uploaded report shows how accurate the prediction was. That prediction error is how we measure whether the model works.

## 3. Domain model

### 3.1 Bounded areas

| Area | Owns | Changes when |
|---|---|---|
| **Calendar** | academic years, provinces, terms, assessment windows, exam timetables | DBE/PED publishes a calendar or timetable |
| **Curriculum** | subjects, papers, curriculum nodes, exam weightings | CAPS, ATP or Exam Guidelines are revised |
| **Content** | sources, documents, past papers, memos, questions, study guides | new papers or guides are ingested and verified |
| **Learner** | account, guardian consent, enrolment per year, subjects, targets | the learner signs up or changes their details |
| **Evidence** | uploaded files, extraction jobs, confirmed results | the learner uploads something |
| **Mastery** | per-learner node estimates, predictions | any evidence or practice event |
| **Practice** | sessions, attempts, answers, explanations | the learner practises |
| **Analytics** | funnel and outcome events | everything |

Each area has one owner module in `lib/<area>/`. API routes call those modules; they don't query another area's tables directly.

### 3.2 Key entities

```mermaid
erDiagram
  ACADEMIC_YEAR ||--o{ TERM : has
  TERM ||--o{ ASSESSMENT_WINDOW : contains
  ASSESSMENT_WINDOW ||--o{ EXAM_TIMETABLE : schedules
  SUBJECT ||--o{ SUBJECT_PAPER : "examined as"
  SUBJECT ||--o{ CURRICULUM_NODE : "taught as"
  CURRICULUM_NODE ||--o{ CURRICULUM_NODE : parent
  SUBJECT_PAPER ||--o{ PAPER_WEIGHTING : "weights topics"
  CURRICULUM_NODE ||--o{ PAPER_WEIGHTING : weighted
  CURRICULUM_NODE }o--o{ ATP_SLOT : "taught in term/week"
  SOURCE ||--o{ DOCUMENT : provides
  DOCUMENT ||--o{ PAST_PAPER : "is a"
  PAST_PAPER ||--o{ QUESTION : contains
  QUESTION ||--|| MEMO_ANSWER : "marked by"
  QUESTION }o--o{ CURRICULUM_NODE : "tests"
  LEARNER ||--o{ ENROLMENT : "per year"
  ENROLMENT ||--o{ ENROLLED_SUBJECT : takes
  LEARNER ||--o{ GUARDIAN_CONSENT : "authorised by"
  LEARNER ||--o{ EVIDENCE_ITEM : uploads
  EVIDENCE_ITEM ||--o{ EVIDENCE_RESULT : yields
  EVIDENCE_RESULT }o--o| CURRICULUM_NODE : "about"
  LEARNER ||--o{ MASTERY : has
  MASTERY }o--|| CURRICULUM_NODE : for
  LEARNER ||--o{ ATTEMPT : makes
  ATTEMPT }o--|| QUESTION : answers
```

**Glossary**

- **Curriculum node:** one item in the CAPS tree for a subject and grade: topic → sub-topic → learning objective. It is tagged with the term(s) in which the Annual Teaching Plan (ATP) teaches it and the paper(s) that examine it. Today's `topics` table becomes this.
- **Paper weighting:** the mark share a topic gets in a paper, taken from the DBE Examination Guidelines. For example, Mathematics P1 gives algebra, functions and calculus fixed mark ranges. This tells a learner what to expect in an exam.
- **Assessment window:** a dated period with a known scope, such as the Term 1 test, June examination, preparatory (trial) examination or NSC final examination. Its scope is the set of curriculum nodes taught up to that point, according to the ATP.
- **Enrolment:** a learner in a grade for one academic year. A learner who registers in November 2026 for Grade 12 in 2027 gets a 2027 enrolment and is "pre-season" until Term 1 starts.
- **Evidence item:** anything the learner uploads, such as a school report, marked test, marked exam script, assignment or teacher feedback. It always ends in learner-confirmed results.
- **Mastery:** Fundza's estimate, from 0 to 1 with a confidence value, of how well a learner can do one curriculum node.

### 3.3 Calendar facts the model must hold

These are seeded as data, never hard-coded, with a source URL and the date each was verified.

- **Public school terms for 2027**, from Government Gazette 52178: Term 1 13 Jan–19 Mar, Term 2 6 Apr–25 Jun, Term 3 20 Jul–22 Sep, Term 4 5 Oct–8 Dec. Independent schools may differ, so the learner's school can override these dates.
- **NSC 2026:** written papers started 13 October 2026 and run until late November.
- **Grade 12 assessment structure:** school-based assessment (SBA) counts 25% and the external final examination 75%. The preparatory exam is part of the SBA. Life Orientation is assessed internally.
- **Typical Grade 12 assessment windows:**
  - Term 1: tests and tasks.
  - Term 2: June examination.
  - Term 3: preparatory (trial) examination, set by the province, in August and September.
  - Term 4: NSC final examination, with results in January.

### 3.4 What changes from today

| Today | Target |
|---|---|
| Core tables (`students`, `subjects_catalog`, `student_subjects`, `grades`, `papers`, `knowledge_*`) exist only in the live database | A baseline migration taken from production (`supabase db pull`), so every environment can be rebuilt |
| `topics` with optional term and grade columns | `curriculum_nodes` as a tree, plus `atp_slots` and `paper_weightings` |
| `students.grade_id` is a single value | `enrolments(learner, academic_year, grade, school, province)` |
| `analysis_jobs`, which only handles school reports | `evidence_items` and `evidence_jobs`, covering every evidence type |
| `student_progress`, which only tracks quiz percentages | `mastery(learner, node, estimate, confidence, last_evidence_at)` and `predictions` |
| Exam timetable rows hard-coded for 2026 | `academic_years`, `terms` and `assessment_windows` seeded per year and province |
| Report jobs started only by the upload request | Supabase Cron calls the worker every minute with the worker secret. Free, and doesn't need a Vercel plan change |

## 4. Content pipeline (official material in)

```mermaid
flowchart LR
  S[Source registry<br/>DBE NSC papers, Exam Guidelines,<br/>ATP, CAPS, PED prelims,<br/>Mind the Gap, Siyavula] --> F[Fetch + store<br/>original PDF, hash, licence]
  F --> X[Extract<br/>Gemini multimodal → normalised questions + memo]
  X --> T[Tag<br/>curriculum nodes, cognitive level, marks]
  T --> R{Human review<br/>admin console}
  R -- approve --> P[Published<br/>visible to learners]
  R -- fix --> T
```

Rules:
- **Every row records where it came from:** source, URL, file hash, page number, licence, extraction model and reviewer.
- **Only `published` content reaches learners.** Ingestion can no longer self-certify content as `verified`, which today's ingest route does.
- **Licences are recorded per source, and redistribution follows them.** Where a source's licence doesn't allow us to host a file, we link to the original instead.
- **Question tags are required:** at least one curriculum node, the marks, and a cognitive level using the DBE taxonomy for that subject.
- **Exam intelligence is calculated from published questions.** For each topic and paper it counts how often the topic appears, its average marks and when it was last examined. Combined with the Exam Guidelines weightings, this produces "what to expect".

The source priority for the Grade 12 pilot:
1. DBE NSC November and May/June papers, with their memos, for the last five years.
2. DBE Examination Guidelines and the ATP for each pilot subject.
3. Provincial preparatory papers where they are published.
4. Study guides: DBE Mind the Gap and Siyavula open textbooks, once each one's licence has been checked.

The **pilot subjects** for Grade 12 are Mathematics, Mathematical Literacy, Physical Sciences, Life Sciences, Geography and English First Additional Language. They were chosen because many learners take them and their papers have clear structure. More subjects are added only once the pipeline's review time per paper is known.

## 5. Evidence pipeline (learner material in)

```mermaid
sequenceDiagram
  participant L as Learner
  participant App
  participant St as Storage (own folder)
  participant W as Evidence worker
  participant AI as Gemini
  L->>App: Upload report / test / exam script (+ type, subject, date)
  App->>St: Save to {uid}/evidence/...
  App->>W: Queue evidence_job
  W->>AI: Extract (type-specific schema)
  AI-->>W: Marks per subject, or per question
  W->>App: Draft results (status: needs_confirmation)
  App->>L: "Is this right?" editable table
  L->>App: Confirm / correct
  App->>App: Write evidence_results → update mastery + predictions
```

Evidence types and what each one yields:

| Type | Yields | Maps to |
|---|---|---|
| School report | Subject mark and term | Subject level, and checks the prediction |
| Marked test or exam script | Mark per question, plus the question text if readable | Curriculum nodes, by matching to the bank or tagging |
| Assessment schedule from school | Dates and topics of upcoming tests | Assessment windows for that learner |
| Teacher feedback | Free text | A note attached to a subject |
| Self-report (typed) | Subject mark | Subject level, with low weight |

Rules:
- **The learner always confirms extracted results** before they affect mastery. This keeps the data accurate and keeps the learner involved.
- **Uploads stay in the learner's own storage folder,** and the worker refuses any other path. The security fix that does this is already committed.
- **The upload screen shows freshness:** "Your last Maths result is from Term 2. Upload your Term 3 test to update your plan." Each assessment window that passes without new evidence becomes a prompt.

## 6. Learner model and plan

**Mastery update.** Each piece of evidence moves the estimate for a node towards the observed score. How far it moves depends on the evidence weight and on how recent it is:

| Evidence | Weight |
|---|---|
| Official exam (NSC, provincial preparatory) | 1.0 |
| School test or exam | 0.8 |
| Fundza timed past-paper attempt | 0.6 |
| Fundza practice question | 0.3 |
| Self-reported mark | 0.2 |

Confidence grows with the amount of evidence and decays over time, with a half-life of about one term. This is simple, explainable and good enough to start; we change it only when prediction error says we should.

**Prediction.** The predicted mark for a subject in the next assessment window adds up, over each node in that window's scope, the node's paper weighting multiplied by the learner's mastery. When a real mark arrives, `prediction_error` is stored.

**Plan ("what to do today").** Candidate nodes are ranked by:

`priority = weighting in next window × (1 − mastery) × urgency(days until window) × (1 − recent practice fatigue)`

The top three nodes become today's plan. Each item is a set of past-paper questions on that node. A study-guide section and the AI tutor are available alongside.

**Pre-season learners** (registered before their year starts) plan against the first assessment window of the new year. They get a bridging set built from their previous grade's weaknesses, found through prerequisite links between curriculum nodes.

**AI tutor rules:**
- The learner must submit an attempt before getting a hint, and needs two hints before seeing the worked solution.
- Answers are grounded in the memo or study guide for that question.
- A timed exam attempt never shows the memo before it is submitted. That fix is already committed.

## 7. Intake: how a learner is taken in

The registration funnel is the first thing we build and measure. It is designed so a learner reaches value (a plan built on their own marks) in under 10 minutes, and so we are allowed to hold their data.

```mermaid
flowchart TD
  A[Landing] --> B[Sign up<br/>email or Google]
  B --> C[Date of birth + grade + year]
  C -->|under 18| D[Guardian consent<br/>guardian name + email/phone<br/>verification link]
  C -->|18+| E
  D -->|consent pending: limited mode<br/>no uploads, no profile data stored| D2[Wait screen + resend]
  D -->|confirmed| E[School<br/>EMIS search → province, calendar]
  E --> F[Subjects<br/>with level/language: Maths vs Maths Lit, HL/FAL]
  F --> G[Targets<br/>APS / university / career, optional]
  G --> H[Baseline evidence<br/>upload latest report, or type marks]
  H --> I[Confirm extracted marks]
  I --> J[10-minute diagnostic<br/>past-paper questions, top 2 subjects]
  J --> K[First plan<br/>tied to the current term + next window]
  K --> L[First session]
```

Design decisions:

- **Guardian consent is a hard gate for minors.** The Protection of Personal Information Act (POPIA) requires a competent person's consent before a child's personal information is processed, and the current Terms promise this but nothing in the app enforces it. We store consent in `guardian_consents` with the method, a timestamp and the policy version. Until it is confirmed:
  - We hold only the auth account, the date of birth and the guardian's contact details.
  - No profile data or uploads are stored.
  - This needs legal review before launch.
- **The identity photos step comes out of intake.** Asking minors for two face photos at sign-up adds friction and privacy risk without serving the learning loop. It becomes optional in the profile, or is removed. **Owner decision required.**
- **School and province come from the EMIS register** (the `schools` table already exists). They set the learner's calendar and preparatory-exam timetable.
- **Subjects record their exact variant,** such as English HL vs FAL and Maths vs Maths Lit, so each subject maps to the right papers.
- **Early registration is a normal path, not an error.** The academic-year step defaults according to the date. From November to January it asks: "Are you starting Grade 12 in 2027?"
- **The baseline can be skipped,** but it is the strongest nudge in the funnel. Without it the plan runs on the diagnostic alone and says so.
- **Every step is resumable.** `intake_progress` stores the furthest step reached, so a learner who leaves comes back to the same place.

## 8. Platform

- **Stack:** Next.js 16 (App Router) on Vercel, Supabase (Postgres, Auth, Storage, RLS), Gemini through `lib/ai.ts`. No provider change.
- **Background work:** A Vercel Schedule (`analysis-recovery` in `vercel.json`) runs the private function `app/api/analyze/recover` every 15 minutes, the shortest cadence on the Hobby plan, and picks up analyses whose `after()` run never finished. Future evidence and content workers follow the same pattern. `/api/analyze/worker` stays for manual runs with the worker secret. The `after()` call is kept for low latency on the happy path.
- **Admin console:** `/admin` for the content review queue, source registry and calendar data. Access needs an `admin` role claim and an RLS check. Shared-secret headers are for machines only.
- **Security baseline:**
  - Every table has RLS.
  - Service-role queries only after an ownership check, with storage paths scoped to `{uid}/`.
  - Rate limits on AI routes, using Upstash or Vercel KV.
  - Learner-facing errors never mention providers.
- **Environments:**
  - `develop-v2` is production today. Pick one production branch and protect it.
  - Previews come from feature branches.
  - The Supabase baseline migration makes local and preview databases reproducible.
- **Testing:**
  - Unit tests for the mastery, prediction and plan functions. These are pure functions with no I/O.
  - Contract tests per API route.
  - Playwright for the intake funnel.

## 9. Measures

| Funnel step | Metric | Pilot target |
|---|---|---|
| Sign-up → consent confirmed (minors) | consent completion rate | ≥ 70% within 48 h |
| → profile + subjects done | intake completion | ≥ 80% |
| → baseline evidence confirmed | evidence rate | ≥ 60% |
| → first plan session completed | activation | ≥ 60% |
| Week-1 return | W1 retention | ≥ 40% |
| Evidence items per learner per term | evidence depth | ≥ 3 |

Outcomes:
- **Prediction accuracy:** the median absolute error between the predicted and actual term mark. Target ≤ 8 percentage points by the second report a learner uploads.
- **Improvement:** the change in subject mark between consecutive reports for active learners, compared with inactive ones.
- **Content quality:** the share of practice questions shown that come from verified official papers. Target ≥ 80%.

**Gate for opening Grades 10 and 11:** intake targets met for two consecutive weeks with real Grade 12 learners, the prediction-error target met, and the content pipeline averaging under 30 minutes of review per paper.

Events are written to an `events` table with a fixed schema (`learner_id`, `name`, `props`, `at`). Fundza owns its own funnel numbers.

## 10. Build order

| Step | Deliverable | Done when |
|---|---|---|
| 0 | Schema baseline from production plus a migration-drift check in CI | `supabase db reset` rebuilds a working local database |
| 1 | Calendar: academic years, terms and windows for 2026 and 2027, by province | The "current term" and "next window" APIs return the correct values for any date |
| 2 | Curriculum spine for the 6 pilot subjects, from CAPS, the ATP and the Exam Guidelines | Every pilot topic has its term and paper weighting |
| 3 | Intake v2, including guardian consent, run locally end to end | The Playwright funnel test passes and is demoed live |
| 4 | Evidence pipeline: school reports and marked tests, with confirmation | A learner's confirmed marks appear on their profile |
| 5 | Content pipeline and admin review queue; 5 years of NSC papers for the pilot subjects | ≥ 80% of the pilot subjects' questions are published and tagged |
| 6 | Mastery, prediction and the daily plan | The plan reflects the current window, and the prediction is stored |
| 7 | Interactive practice and the attempt-first AI tutor | Practice sessions write attempts that move mastery |
| 8 | Event tracking and a measures dashboard | The funnel and outcome numbers above are live |

Each step is its own branch and commit series. Steps 1 and 2 can run alongside 3. All UI work is shown running locally before it is committed.

## 11. Open decisions for the owner

1. **Identity photos:** keep them as optional, or remove them?
2. **Guardian consent method:** an email link only, or also SMS or WhatsApp, which costs money?
3. **Legal review:** who reviews POPIA consent wording and content licensing, and when?
4. **Pilot schools or learners:** who are the first 50–100 Grade 12s, and are they from one province?
5. **Production branch:** should `develop-v2` officially become production, with `main` retired or fast-forwarded?

## Sources

- [DBE published 2027 school calendar](https://www.education.gov.za/portals/0/documents/publications/2025/Published%202027%20School%20Calendar.pdf)
- [DBE NSC past examination papers](https://www.education.gov.za/Examinations/NSCPastExaminationpapers/tabid/593/Default.aspx)
- [Statement on the weighting of the Grade 12 preliminary exam (gov.za)](https://www.gov.za/news/media-statements/statement-weighting-given-grade-12-preliminary-examination-17-sep-2010)
- [2026 NSC timetable summary (ECR)](https://www.ecr.co.za/lifestyle/family/matric-2026-final-exam-timetable/)
