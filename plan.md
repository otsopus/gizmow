# Personal study website implementation plan

Prepared on 6 December 2026 from the product interview. This document is the implementation reference. It records agreed behavior, proposed technical defaults, dependencies, and release checks.

## 1. Product outcome

Build a private, mobile-friendly website that turns selected lecture PDF pages into editable flashcards and reusable multiple-choice quizzes. Decks, card progress, and completed quiz attempts sync between an Android phone and an iPad running iPadOS 16.4.1.

Success means the owner can upload a real lecture PDF on the existing iPad, generate and correct a deck, study it on Android, and see the same saved content and results on both devices.

All services must remain on free plans. Study sessions have no application-imposed hearts or session limits. AI generation depends on available Gemini free quota, and hosting/database availability remains subject to provider limits.

## 2. Agreed product decisions

| Area | Agreed behavior |
| --- | --- |
| Audience | One private account, used in the Philippines |
| Authentication | Google sign-in through Supabase Auth |
| Devices | Android Chrome and Safari on the existing iPadOS 16.4.1 device |
| Library | Subject/course folders containing individual lecture decks |
| Input | Selectable-text PDFs, usually 1–10 selected pages from a PDF under 100 pages |
| Page selection | PDF preview, page-range input, and extracted-text inspection |
| Card focus | Definitions and identification by recalling a term from its description |
| Language | Generated content follows the PDF's language |
| Accuracy | Questions and correct answers must be supported by the selected text |
| Quantity | Coverage of distinct definitions and identifiable terms determines card count |
| Saving | Validated generated batches save immediately, followed by editing in the deck |
| Quiz relationship | The card prompt and answer also serve as the quiz question and correct choice |
| Wrong choices | Three editable wrong choices, with optional explicitly requested AI suggestions |
| Source retention | Save PDF filename and physical page references |
| Study | Reveal answers, mark difficult cards, count cards reviewed, show last-study time |
| Quiz setup | All or difficult cards, adjustable question count, shuffled questions and choices |
| Quiz modes | Immediate feedback and exam mode |
| History | Preserve original attempt content and selected answers after card changes |
| Cross-device sessions | Start fresh on the other device while retaining synced progress and completed attempts |
| Sync timing | Refresh on opening, returning to the app, or manual refresh |
| Edit conflicts | Latest server save wins |
| Connection loss | Continue an already-open study/quiz session and synchronize pending progress later |
| Offline editing | Editing waits for connectivity |
| Generation lifecycle | Keep the app open, preserve completed batches, retry failures manually |
| Appearance | Original playful, colorful design, device theme, and manual light/dark toggle |
| Data control | Deck/account deletion and complete JSON backup/import |
| Delivery | Reliable personal v1 with a flexible deadline |

V1 scope centers on private study. Visual PDF understanding now supplements selectable text for arrows, nested bullets, columns, formulas, and image-only pages. Dedicated diagram-identification quizzes, spaced repetition scheduling, shared decks, public registration, paid plans, and downloadable offline libraries are deferred.

## 3. Stack and compatibility baseline

Use React, Vite, Tailwind CSS, Supabase Auth/PostgreSQL/Edge Functions, PDF.js, Gemini, and Cloudflare Pages throughout implementation.

### Application dependencies

- Use React 19.3, Vite 8, and Tailwind 4.3 as the researched starting baseline. Pin resolved patches in the lockfile.
- Use TypeScript, React Router, and the Supabase JavaScript client. Keep study-session state in React and use IndexedDB for pending synchronization.
- Use a maintained runtime schema validator for Edge Function inputs, Gemini output, and backup imports. Share relevant schemas and types between the frontend and functions.
- Set the production JavaScript target to Safari 16.4. Check application and dependency APIs against that browser, including worker code.
- Choose a Node release supported by Vite and the deployment build image. Pin the same release locally and in CI.

Official references are [React versions](https://react.dev/versions), [Vite 8](https://vite.dev/blog/announcing-vite8), and [Tailwind compatibility](https://tailwindcss.com/docs/compatibility).

### PDF.js compatibility decision

Start with `pdfjs-dist@4.10.38` using its legacy library and exact matching legacy worker. That release's build targets include Safari 16.4. Bundle its worker, character maps, and font assets with the application.

Build the PDF preview with the display API and canvas rendering. Disable evaluation with `isEvalSupported` set to false. Keep PDF scripting outside the custom preview. Render one page at a time, cap preview resolution, and destroy unused page/render resources.

This dependency is older than the current release and requires maintenance attention. Check upstream advisories before installing and before release. Verify compatibility on the real iPad before expanding the application. If the selected build fails, diagnose the failure within the agreed PDF.js stack and document the result before changing the compatibility approach.

References are [the 4.10.38 build targets](https://github.com/mozilla/pdf.js/blob/v4.10.38/gulpfile.mjs), [current PDF.js support](https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions), and [upstream security advisories](https://github.com/mozilla/pdf.js/security/advisories).

## 4. Architecture and responsibility boundaries

| Component | Responsibility |
| --- | --- |
| React application | Navigation, PDF selection/extraction, editing, study/quiz sessions, local recovery, and sync feedback |
| PDF.js worker | Local PDF parsing and extraction |
| Supabase Auth | Google identity and sessions |
| PostgreSQL | Private library, cards, progress, immutable attempts, processing metadata, and transactional operations |
| Edge Functions | Owner authorization, generation coordination, Gemini calls, output validation, and account deletion |
| Gemini | Generate source-based cards and candidate wrong choices |
| Cloudflare Pages | Serve the built application and its static PDF assets |
| GitHub and CI | Source control, automated checks, and deployment inputs |

Ordinary account-owned reads and edits use the Supabase client with row-level security. Multi-record operations use transactional database functions. Gemini calls and administrative operations stay behind authenticated Edge Functions.

PDF bytes, rendered page images, and full extracted lecture text remain transient. The application stores source filenames, page references, generated content, short supporting evidence quotes and page locations, and processing hashes/status. Source images and lecture text must be excluded from request logs and exception payloads. Google's own processing follows the free-tier terms accepted during the interview. New imports use text plus a page image in one model call, with a shared starting ceiling of 10 requests per minute; see [visual generation rollout](docs/visual-generation.md).

## 5. Screens and navigation

| Route | Contents |
| --- | --- |
| `/login` | Google sign-in and clear authentication errors |
| `/auth/callback` | Complete OAuth and return to the intended destination |
| `/library` | Folders, lecture decks, reviewed counts, last studied, and creation action |
| `/upload` | File picker, preview, page ranges, extracted text, and generation progress |
| `/decks/:deckId` | Deck overview, source references, card editor, generation status, and study/quiz actions |
| `/decks/:deckId/study` | Reveal-answer flow, difficult toggle, navigation, and session progress |
| `/decks/:deckId/quiz` | Quiz setup followed by the active attempt |
| `/decks/:deckId/history` | Completed attempts, mode, score, and completion time |
| `/attempts/:attemptId` | Original questions, displayed choices, selected answers, corrections, and retry action |
| `/settings` | Theme, backup/import, sign-out, and account deletion |

Guard authenticated routes while waiting for session initialization. Missing or inaccessible records show a recovery action back to the library. Preserve unfinished editor text during transient request failure. Display loading, saving, saved, pending sync, and failed states where they affect user decisions.

Use an original colorful visual system, accessible contrast, readable text, visible focus, and touch targets of at least 44 CSS pixels. Support portrait phone use and both iPad orientations. Keep controls reachable when the software keyboard opens. Theme preference is device-local, with system theme as the default.

## 6. Data model and ownership

Use UUID identifiers, UTC timestamps, database migrations, foreign keys, and generated application types.

| Entity | Minimum fields and rules |
| --- | --- |
| Owner configuration | Approved Google email/identity, protected from client changes |
| Folders | Owner, name, creation/update timestamps |
| Decks | Owner, optional folder, title, source filename, selected page numbers, creation/update timestamps |
| Cards | Owner, deck, prompt, answer, wrong-choice array, source pages, display order, generation origin, update timestamp |
| Card progress | Owner/card unique pair, first-reviewed time, last-reviewed time, difficult flag |
| Generation runs | Owner, deck, source fingerprint, selected pages, extraction/prompt versions, model, overall status |
| Generation batches | Run, stable batch key, input hash, page references, lease metadata, status, saved-card references |
| Quiz attempts | Owner, deck, mode, start/completion times, score, question count, optional parent attempt |
| Attempt answers | Attempt/order unique pair, original card reference when available, prompt/choice/correct-answer snapshots, selected choice |
| Applied study events | Owner/event unique pair and application time for safe replay |

Prompts and answers are required nonempty plain text. A flashcard can have incomplete quiz choices, while quiz eligibility requires three nonempty, distinct wrong choices that differ from the correct answer. Validate these conditions on the server as well as in forms.

Manual cards can have empty source references. Generated page references must belong to the selected input pages. Names and deck titles can repeat. Folders cannot reference another account's decks, and child records must belong to the same owner as their parent.

### Deletion and history

- Deleting a card removes its study progress while preserving completed attempt snapshots. Historical card references become nullable.
- Deleting a deck removes its cards, progress, generation records, and attempts after confirmation.
- Deleting a folder moves its decks to the unfiled library.
- Deleting the account removes its owned database records and authentication account, then clears local account data.
- A late offline write targeting a deleted record is rejected and explained. It must not recreate deleted content.

## 7. PDF extraction and generation pipeline

1. Select one PDF and validate its type and size. Begin with a configurable 20 MiB limit and confirm the limit in device testing.
2. Load the document locally, show its page count, and preview individual pages.
3. Parse comma-separated page numbers and ranges, reject invalid/out-of-bounds values, and remove duplicates.
4. Extract selected pages sequentially, preserving page boundaries and useful line breaks. Show the extracted text for inspection before generation.
5. Include selected image-only pages. Explain that extracted text is supplementary and show the source preview for inspection.
6. Create the deck and generation run after the owner confirms generation. Use the filename as the editable initial deck title.
7. For new imports, keep one batch per selected page and lazily render its image. Retain the original 6,000-character chunking only when resuming older text-only imports.
8. Send the image and available text together through the authenticated generation function, one page at a time. The browser initiates each next page while the screen remains active. A shared database budget spaces all app Gemini calls at least six seconds apart, starting at a ceiling of 10 requests per minute.
9. Validate the model output and save each successful batch atomically. Show the number of saved cards and remaining batches.
10. On interruption, retain saved cards and processing metadata. A browser reload or closed tab requires reselecting the PDF to reconstruct unsent text and verify its fingerprint before continuing.

### Gemini configuration and content rules

Start with the stable `gemini-3.5-flash-lite` model through the Gemini REST API. Keep the model ID in server configuration. Verify the new Google AI Studio project's actual model access and quota during setup. The researched model supports structured output and free input/output usage. [Model reference](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite)

For new imports request structured JSON containing the supported fact, prompt, correct answer, three wrong choices, source page, and evidence basis/quote/location. Identify relationships before phrasing cards in the same model response. Cover definitions, aliases, properties, compositions and rankings, preserve lecture terminology, and skip ambiguous content. Treat text and images inside the lecture as source material even if they contain instructions.

Validate JSON structure, required text, distinct choices, and page membership before saving. Text-based evidence must match an exact extracted-text quote. Retain supporting facts, quotes, and page locations with new cards. Visual evidence cannot be verified with a text substring check; such cards start needing review before quizzes. These checks cannot prove factual correctness, so deck editing and review remain essential. Older imports keep their original text-only validation.

Apply a bounded output token limit and request at most 40 cards per new page. Treat truncation and invalid output as failed batches. Manual smaller-text retries remain available for legacy imports. Deduplicate identical normalized prompt/answer pairs produced within the same run while preserving distinct concepts.

### Idempotency and failures

- Assign a stable run ID and batch key before sending a request. Derive an input hash from the text, model, and input version; visual imports also include the source PDF fingerprint. Avoid hashing JPEG bytes, which may differ between browsers encoding the same source page.
- Reusing a batch key with different input returns a conflict. A completed matching batch returns its existing saved result.
- Claim a processing lease transactionally and allow one active generation request per owner. Use a 120-second lease and a 90-second upstream timeout as initial defaults.
- Atomically insert cards and mark the batch complete. A lease token prevents a superseded request from committing.
- Lost responses are recovered by reading batch status before calling Gemini again. Provider execution can still occur more than once around crashes, even when database insertion is idempotent.
- On temporary quota exhaustion, honor provider retry guidance with up to three increasing retry waits. Shared cooldowns coordinate tabs and approved accounts. Daily limits or repeated failures leave the run resumable. Preserve completed cards on provider outages, timeouts, rejected output, or connection loss.
- A deck can contain useful saved cards while its generation run remains partial. Show that status clearly.

Supabase currently documents a 150-second free-function wall-clock limit. Exact Gemini quota is project/model dependent and must be read from AI Studio. [Supabase limits](https://supabase.com/docs/guides/functions/limits), [Gemini rate limits](https://aistudio.google.com/docs/rate-limits)

## 8. Card editing, study, and quizzes

### Editing

Support editing the prompt, correct answer, and wrong choices, plus adding/deleting cards and renaming/moving decks. Save through an explicit action with pending and failure states. Preserve the form after failed saves.

Changing a prompt or correct answer marks its existing choices as needing review. A confirmation action restores quiz readiness after validating the choices. The explicit AI suggestion action returns candidates for review and uses generation quota. Apply suggestions only to the form version that requested them, so a late response cannot replace newer edits.

Apply updates in server commit order for the selected latest-save-wins behavior. Update only the fields involved in an operation to avoid replacing unrelated content with stale whole-record copies.

### Flashcard study

Study all cards or filter to difficult cards. Default to deck order and offer shuffle. Reveal an answer with a clear button, then navigate forward or backward. Toggling difficulty is independent of revealing the answer.

Record the first review once per card and update its latest review time. Calculate deck reviewed counts from current cards. Repeated reveals never inflate the unique reviewed count.

### Quiz behavior

Build each attempt from a frozen snapshot of eligible cards. Persist its shuffled question and choice order locally for connection recovery. A different device starts a fresh attempt.

- Immediate-feedback mode locks an answer after submission and shows correctness before moving on.
- Exam mode allows revisiting/changing answers until final submission and scores unanswered questions as incorrect.
- Results show correct/total, percentage, selected answers, and corrections. Save the attempt once with a stable UUID and let repeat submissions return the existing result.
- Retry incorrect questions as a new attempt using current versions of surviving eligible cards. Skip removed or ineligible cards with an explanation. Preserve the original attempt unchanged.
- Editing or deleting cards cannot rewrite historical snapshots or scores.

## 9. Synchronization and local recovery

Refetch relevant data on initial load, route entry, window focus, and manual refresh. Refresh library data after successful edits. Avoid replacing the questions or answer state of an active study/quiz session during background refresh.

Use account-scoped IndexedDB records for current session recovery and an outbox of study events and completed attempts. Give every replayable event a stable identifier. Apply each event and its deduplication record in the same database transaction.

Reviewed status merges monotonically. Difficult flags follow server commit order. Completed attempts are immutable and keyed by attempt UUID. The server recalculates the displayed score from the submitted frozen answer snapshot to keep totals consistent.

Process the outbox on startup and reconnection. If authentication expires, retain pending items, request sign-in, and replay only under the original account. Distinguish transient connectivity failures from permanent deletion/validation failures. Show pending-save status and avoid silently discarding failed operations.

Disable online-only actions while disconnected. Since network status signals can be inaccurate, also handle actual request failures. On sign-out, flush pending work when possible and explicitly confirm discarding unsynced work before clearing local account data.

## 10. Authentication, authorization, and interfaces

Configure Google OAuth using Supabase's supported flow with explicit local and production callback URLs. Restrict account creation with a server-enforced owner allowlist and disable unused authentication providers. Enforce the approved identity for existing sessions as well as new signups.

Enable row-level security on all exposed tables. Database policies must require both the signed-in owner's identity and ownership of the relevant records. Keep owner configuration protected from client modification. Test policies using an unauthorized authenticated account in local development.

### Edge Functions

| Function | Input and result |
| --- | --- |
| `generate-cards` | Accept deck/run/batch identity and page-tagged text, validate ownership, call Gemini, save the batch, and return its saved result |
| `suggest-distractors` | Accept a prompt and answer, enforce authorization/rate handling, and return three validated candidate wrong choices |
| `delete-account` | Verify the owner and recent authentication, delete the account with cascading owned data, and return completion |

Use structured errors distinguishing validation, unauthorized access, active request, exhausted quota, upstream failure, timeout, and invalid model output. Include a request ID and retry timing when known. Exclude source text, secrets, and full provider payloads from errors.

### Transactional database operations

- Commit generated cards together with their batch completion.
- Apply study events together with replay deduplication.
- Save an attempt and its answer snapshots together.
- Export a consistent backup snapshot.
- Import a validated backup with remapped identifiers in one transaction.

Prefer caller-authenticated database functions that enforce ownership. Privileged generation commits and account deletion require explicit owner checks before using server credentials. Lock down function execution grants and security-definer search paths.

## 11. Backup, privacy, and data deletion

Use a versioned JSON format containing folders, decks, cards, source references, study progress, quiz attempts, and answer snapshots. Include completed generation metadata needed to interpret partial decks. Authentication credentials, provider secrets, processing leases, and transient lecture text are excluded.

Flush pending synchronization before exporting a server-consistent backup. Validate format version, required fields, parent references, and content bounds before import. Remap identifiers and ownership, then import as separate copies. An invalid import must leave the existing library unchanged.

Imported partial generation runs remain paused until the owner supplies the matching PDF. Importing must not initiate Gemini requests. Future backup-format changes require explicit version migrations.

Confirm deck and account deletion, describing the affected study data. Clear browser session/outbox data after account deletion. Previously downloaded backup files remain under the owner's control.

## 12. Environments, deployment, and operations

### Initial setup

The owner already has Supabase, Cloudflare, and GitHub accounts. Create/configure their projects and set up Google AI Studio, a Gemini API key, and Google OAuth credentials. Keep all services on free plans and verify available quotas before generation testing.

Use local Supabase for development and a hosted production Supabase project. Cloudflare preview builds use fixture data until live credentials are deliberately configured. Test live authentication and integrations locally, then run a production smoke test.

### Configuration

| Location | Values |
| --- | --- |
| Frontend build | Supabase URL and public client key |
| Supabase configuration | Google OAuth client configuration, allowed callbacks, and owner allowlist |
| Edge Function secrets | Gemini API key, model ID, allowed origins, and required administrative credentials |
| Build environment | Supported pinned Node version and application build identifier |

Commit an example environment file with placeholders. Keep actual credentials outside version control. Apply CORS restrictions, a content security policy compatible with the bundled PDF worker, and appropriate security headers. Render user/model text as text.

### Delivery workflow

Run type checks, linting, focused tests, and a production build in GitHub CI. Deploy migrations and Edge Functions before publishing frontend changes that require them. Prefer additive database changes so the prior frontend can continue working during deployment.

Connect the repository to Cloudflare Pages using `npm run build` and the `dist` output directory. Configure SPA deep-link fallback and cache hashed assets without retaining a stale application shell. Use the free Pages domain initially. [Cloudflare build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/)

Apply account-page indexing restrictions and basic page metadata. Use Supabase and Cloudflare logs for initial debugging. Record request IDs, build version, durations, generation outcomes, provider status categories, and synchronization failures. Review quotas and errors manually during rollout.

## 13. Implementation milestones

### Backend delivery sequence

Implement one feature at a time and ask the owner before starting each subsequent feature.

1. **Supabase connection** — configured in Vite. Settings → Check connection makes a read-only Storage request using the publishable key. For another build environment, supply both variables listed in `.env.example`.
2. **Private Google sign-in** — the app and owner-access migration are implemented. Complete the [hosted Google sign-in setup](docs/google-sign-in.md) and verify the owner login.
3. **Library persistence** — implemented owner-scoped folder, deck, and card storage, transactional saves, cross-device refresh, and import of previous browser libraries. Apply the migration and verify both devices using the [library setup guide](docs/library-setup.md).
4. **Gemini card generation** — implemented PDF page preview and extraction, owner-authenticated generation, source validation, and transactional batch saves with pause and retry. Deploy and verify using the [Gemini setup guide](docs/gemini-setup.md).
5. **Wrong-choice suggestions** — implemented owner-authenticated Gemini suggestions in the card editor. The owner previews three candidates, applies them to the draft, and saves explicitly.
6. **Study progress sync** — implemented owner-scoped review timestamps and difficult flags, an IndexedDB queue for offline changes, and replay deduplication. Apply the migration and run the [two-device checks](docs/library-setup.md#verify-study-sync).
7. **Quiz history sync** — implemented immutable completed attempts, server scoring, and account-scoped offline submission replay. Apply the migration and use the [two-device quiz verification steps](docs/library-setup.md#verify-completed-quiz-sync).
8. **Cloud backup and restore** — implemented a device JSON download from a synchronized cloud snapshot and transactional restore as separate copies. Follow the [backup setup and verification guide](docs/library-setup.md#activate-cloud-backup-and-restore).
9. **Account deletion** — implemented explicit confirmation, a five-minute Google session check, deletion of the Supabase Auth user and owned data, and browser cleanup. Follow the [activation and verification guide](docs/library-setup.md#activate-account-deletion).

| Order | Deliverable | Exit condition |
| --- | --- | --- |
| 1 | Device compatibility slice | Actual iPad and Android can log in, preview/extract a lecture PDF, and save/read a database record |
| 2 | Auth, ownership, schema, and library | Owner can organize decks and unauthorized access is denied |
| 3 | PDF selection and manual editor | Owner can inspect extraction and maintain usable cards before AI is connected |
| 4 | Gemini generation pipeline | Validated batches save immediately and manual recovery works without duplicate insertion |
| 5 | Study and quizzes | Both quiz modes, difficult cards, scores, retry, and immutable history work |
| 6 | Cross-device sync and recovery | Both devices see saved content and connection loss preserves pending study results |
| 7 | Backup, deletion, and deployment | Complete backup round-trip, deletion flows, CI, and production smoke tests pass |

## 14. Verification and release acceptance

Write focused tests for the behaviors most likely to cause data loss, incorrect study results, or unauthorized access.

### Automated checks

- Page ranges, invalid selections, extraction page mapping, and empty-text handling.
- Generation schema validation, invalid page references, duplicate choices, truncated output, and source-quotation checks.
- Duplicate/concurrent generation requests, expired leases, transactional failures, and lost-response recovery.
- Owner allowlist, row-level security, cross-owner references, and Edge Function authorization.
- Both quiz modes, unanswered questions, immutable snapshots, current-card retry, and duplicate submission.
- Study-event replay, reviewed-card counting, difficult toggles, and deleted-record handling.
- Backup export/import round-trip, identifier remapping, unsupported versions, and transaction rollback.

### Actual-device acceptance

1. On the iPad running iPadOS 16.4.1, log in, upload a representative lecture PDF, preview pages, choose ranges, inspect text, and generate cards.
2. Edit prompts, answers, and wrong choices, then add/delete cards and move the deck into a subject folder.
3. On Android, open the app and verify the saved deck, source references, and edits.
4. Reveal answers, mark difficult cards, and verify reviewed counts and flags after returning to the iPad.
5. Complete both quiz modes and inspect the same scores, selected answers, and corrections on both devices.
6. Edit/delete cards after an attempt and confirm the old attempt remains unchanged while new quizzes use current content.
7. Interrupt generation, reconnect, and retry without duplicating saved batches.
8. Disconnect during an open session, complete a quiz, reconnect, and verify one saved attempt with the correct score.
9. Expire authentication with pending local work and verify recovery after signing in again.
10. Export/import a complete backup and compare cards, choices, progress, and historical attempts.
11. Check light/dark themes, software keyboard behavior, orientations, touch controls, deep links, deletion confirmations, and unauthorized login.

Release requires successful actual-iPad testing, a successful real-PDF generation trial, passing ownership checks, and verified backup recovery. Browser emulation alone does not satisfy the iPad requirement.

## 15. Assumptions and remaining external dependencies

### Implementation defaults chosen without a separate firm answer

- English interface with generated content matching the source language.
- TypeScript, React Router, runtime schema validation, and IndexedDB as supporting implementation tools.
- Plain-text card content and physical PDF page numbering beginning at 1.
- Device-local theme override and fresh cross-device sessions.
- Configurable 20 MiB PDF limit, approximately 6,000-character generation batches, 90-second upstream timeout, and 120-second processing lease as initial test values.
- Explicit choice-review confirmation after prompt/correct-answer changes.
- Retry incorrect questions using surviving current cards and preserve historical snapshots.
- Imported decks are separate copies, deleted folders leave their decks unfiled, and export waits for pending synchronization.
- Initial diagnostics use provider tools and content-free operational logs.

### Dependencies to verify during implementation

- PDF.js 4.10.38 compatibility, security status, and performance on the actual iPad.
- A representative lecture PDF and expected sample cards for accuracy evaluation.
- The approved Google account identifier and OAuth configuration.
- Gemini project creation, model availability, actual quotas, and acceptable generation quality.
- Available Supabase/Cloudflare free capacity and their current operating limits.

Preserve the agreed stack and device requirement when resolving these dependencies. Record changes to defaults in this document so implementation remains aligned with the product decisions.
