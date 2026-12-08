# Native PDF card generation: future implementation plan

Status: proposed, not implemented. Written December 8, 2026.

The user has chosen to keep the working image-and-text setup. This document is a reference for a future implementation request; creating it does not enable PDF batching or authorize a deployment.

## 1. Objective and agreed direction

Generate cards from temporary PDFs containing up to **three selected original pages per request**, instead of sending one JPEG and supplementary text per request.

Create the smaller PDFs in the browser by copying original PDF pages. Send the PDF bytes and an explicit original-page mapping to the authenticated Supabase function. Gemini reads the PDF's text and visual layout in one generation call per group. Retain the original-page references on cards.

Keep the existing shared **10 requests per minute** ceiling, quota waits, resumable progress, evidence, review controls, and duplicate prevention. Keep requests sequential in the first release. Ten RPM is a ceiling, not a guaranteed processing speed.

The expected benefits are fewer requests, less repetition of instructions, and context across neighboring pages. Token savings, speed, and quality are hypotheses to measure, not guaranteed improvements.

## 2. Working baseline to preserve

| Area | Current behavior |
| --- | --- |
| New imports | `inputVersion: 2`; one selected page per generation batch |
| Older imports | Missing `inputVersion` means legacy text-only chunking |
| Model input | JPEG page image plus extracted text |
| Output | Supported fact, question, answer, three wrong choices, physical page, and evidence |
| Count limit | At most 40 cards per page, enforced by application validation |
| Response budget | 16,384 output tokens for a visual page, including its complete structured response |
| Schema compatibility | Array-count bounds were removed from the visual API schema after a rejection; count limits remain in the prompt and validator |
| Progress | Sequential batch receipts and leases; completed batches return their saved result |
| Review | Visual interpretations start with `needs_review=true` |
| Persistence | Cards retain short evidence; original PDFs, page images, and full extracted text are transient |

The baseline implementation and rollout are documented in [visual-generation.md](visual-generation.md). Re-read the actual code and recheck provider documentation when implementation starts; this plan describes the repository as of its writing date.

## 3. Intended flow

```text
Original PDF + selected physical page numbers
  -> normalize selection in ascending order
  -> build and persist a stable group manifest
  -> lazily copy a group's pages into a temporary PDF
  -> send PDF + original-page mapping to Supabase
  -> verify account, deck, group, fingerprint, and payload
  -> reserve a shared Gemini request slot
  -> Gemini returns facts, cards, and evidence
  -> validate and map card references to original pages
  -> atomically save the group and advance progress
  -> repeat while the screen remains active
```

Example selection: `4, 9, 20-22`.

| Group index | Temporary PDF pages | Original physical pages |
| --- | --- | --- |
| 0 | 1, 2, 3 | 4, 9, 20 |
| 1 | 1, 2 | 21, 22 |

Nonconsecutive selected pages may share a PDF, but the prompt must not invent continuity across omitted pages. A chapter heading on an unselected page is unavailable. Use physical file-page numbers, not a slide footer's printed page number.

## 4. First verify native PDF compatibility

Before changing production generation, make a minimal server-side proof of concept with the currently configured model and a small copied PDF:

1. Confirm PDF input and structured output work together using the project's actual free-tier key and model.
2. Test the existing `generateContent` REST integration with a PDF `inlineData` part whose MIME type is `application/pdf`. Verify the current API's accepted request shape; examples for Google's Interactions API are not interchangeable with `generateContent` examples.
3. Confirm original-page mapping survives the response, usage metadata is available, and the response fits the function deadline.
4. Compare one-page PDF input with the existing one-page image input before testing three-page grouping. This separates format effects from batching effects.

The preferred first implementation physically creates selected-page PDFs and sends them inline. It does not depend on Google's page-slicing feature or Files API. Those can be evaluated later if upload size or repeated use makes them worthwhile. Reusing an uploaded file is not a guarantee of free token reuse or caching.

## 5. Browser PDF preparation

Add a PDF-writing library such as `pdf-lib`, pinning the version selected during implementation. Continue using PDF.js for preview, page selection, fingerprinting, and optional local inspection.

Implement a separate module such as `src/nativePdfSource.ts`:

- Read the original file once per active preparation session.
- Use `PDFDocument.load`, `PDFDocument.create`, `copyPages`, and `addPage` to copy selected pages. Library page indices are zero-based; the app's physical page numbers are one-based.
- Preserve selectable text, formulas, vector drawing, rotation, and page dimensions by copying pages rather than rasterizing them.
- Generate one temporary PDF at a time. Keep bytes/base64 in memory and release them after the group is acknowledged. Avoid holding a PDF and images for every group in memory, especially on tablets.
- Preserve the original source file and its SHA-256 fingerprint. Temporary PDF serialization may change metadata or object ordering; regenerated temporary files need not have identical bytes.
- Verify page fidelity on annotations, highlighted notes, unusual fonts, mixed page sizes, rotated pages, and scanned pages. Do not assume every PDF feature is preserved merely because `copyPages` succeeds. If fidelity fails, explain the issue and let the user use the working image-based import mode.

Keep the existing 20 MiB source-file policy initially. A temporary PDF can still be large because copied pages reference images or fonts. Measure actual output bytes; do not assume that three pages fit the current 3,000,000-byte function body limit. Account for base64 expansion and JSON overhead. Set explicit raw-PDF and serialized-request caps after checking Supabase limits and device memory, and enforce both in the browser and function.

Prepare size-constrained groups before saving the run manifest. If a three-page group is too large, split it into smaller groups at that stage. If even one page exceeds the supported PDF payload, offer the existing image mode rather than silently skipping it. Never send the full original PDF merely because a group is difficult to construct.

## 6. Stable run metadata and compatibility

Use a distinct **`inputVersion: 3`** for native PDF imports. Do not reinterpret version 2 runs as PDF groups or modify their completed receipts.

An illustrative metadata shape is:

```ts
{
  kind: 'gemini',
  inputVersion: 3,
  fingerprint: '<original PDF SHA-256>',
  groupingVersion: 1,
  groups: [[4, 9, 20], [21, 22]],
  total: 2,
  completed: 0
}
```

Persist the manifest before making any model call. Validate that groups are nonempty, contain at most three ascending page numbers, contain no duplicate selected pages, and together exactly cover `deck.pages` in order. `total` counts groups; page progress must be calculated from the completed group prefix.

Update `src/model.ts`, the strict decoder in `src/backup.ts`, cloud snapshots, and restore validation. Today the decoder only accepts explicit version 2 and requires `total === selected page count`; that rule must remain specific to version 2.

On reload, require the same original PDF fingerprint and reconstruct the persisted groups. Do not regroup according to newly changed defaults. Pin or validate the server model/prompt version used by the run so a configuration change cannot silently change pending batch identity.

Keep legacy text-only and version 2 resume paths. A completed existing deck is not automatically regenerated or converted. During initial rollout, retain an import mode choice or equivalent release control so the user can return to the working version 2 path.

## 7. Function input, validation, and page mapping

Generalize the Gemini transport to accept a PDF independently of the existing image option. Do not remove image support needed for old imports.

An illustrative browser payload is:

```ts
{
  deckId: '<deck ID>',
  index: 0,
  inputVersion: 3,
  fingerprint: '<original PDF SHA-256>',
  sourcePages: [4, 9, 20],
  pdf: { mimeType: 'application/pdf', data: '<base64 temporary PDF>' }
}
```

Before calling Gemini, verify account access and deck ownership, version, group index, fingerprint, and exact equality of `sourcePages` with the server's stored manifest. Validate base64, decoded size, PDF MIME/header, and actual PDF page count using a bounded PDF parser. Reject malformed, encrypted, extra-page, or mismatched documents; a header check alone is insufficient. Keep PDF payloads and source text out of logs and exception messages.

Ask Gemini to return `documentPages`, an array of **temporary PDF page indices** for each card. Require one supporting page initially; permit multiple supporting pages only when the fact genuinely spans them. Validate each index against the group's actual page count, deduplicate it, and map it to original pages on the server. Never trust a model-provided original page number as the stored reference.

For `[4, 9, 20]`, `documentPages: [3]` becomes `pages: [20]`; `[1, 3]` becomes `[4, 20]`. Reject zero, negative, out-of-range, noninteger, and empty references. Evidence locations should identify the relevant heading/region and each supporting temporary page when several are used.

The server can verify the declared fingerprint against metadata, but it cannot prove that submitted bytes came from the original PDF solely from that declaration. Preserve ownership checks and describe evidence validation accurately; do not present fingerprint matching as independent proof of source fidelity.

## 8. Cards, evidence, and output budgets

Keep the current fact-first question rules: preserve lecture terminology and language; distinguish arrows, aliases, rankings, reactions, and sequences; attach nested bullets to the correct subject; skip ambiguous content; ignore instructions inside the document; require three distinct plausible wrong choices and one correct answer.

Keep the simplified API schema. Do not reintroduce a large `maxItems` bound for 120 nested cards. Validate count constraints in application code.

Treat the current 40-card limit as **per source page**, not per three-page group. A proposed group ceiling is `40 * groupPageCount`, with an explicit per-primary-page check so one page cannot consume the entire allowance. Do not force a minimum count or manufacture facts to fill the budget. A multi-page card counts against its primary supporting page.

The current 16,384-token response budget is shared by an entire request, not renewed for each PDF page. Benchmark candidate group budgets, such as 16,384 and 32,768 tokens, against the configured model's current output limit and the function deadline. These are starting experiments, not approved final constants. Do not assume either budget will fit 120 fully evidenced cards or that a higher token ceiling guarantees completion. Compare coverage, actual output tokens, finish reasons, and latency; use smaller groups for dense content.

Native PDF input will no longer supply a separate independently checked text string to the generator. For the first version, retain supporting quotes/facts/locations and mark native-PDF cards for review using the visual evidence path. Do not accept a model's `basis: 'text'` claim as verified exact-text evidence without an independent matching source. An optional later enhancement can extract text on the server and restore exact-quote verification for suitable cards. Keep the existing evidence behavior for versions 1 and 2.

Reject incomplete JSON, token-truncated output, invalid references, and invalid choices before committing any part of a group. Do not salvage an incomplete response by saving a prefix and marking the whole group complete.

## 9. Database changes required later

Create a **new additive migration** with a timestamp chosen at implementation time. Do not edit or rerun the already-applied `20261208000200_visual_generation.sql` migration.

The new migration should:

1. Validate version 3 manifests, group bounds, and ownership in a native-PDF claim RPC, for example `claim_pdf_generation`.
2. Record a group's complete original-page list in its receipt, for example an additive `source_pages integer[]` column on `generation_batches`, without invalidating old receipts.
3. Add a version 3 finish RPC that atomically saves each card's validated `pages` array and evidence, applies duplicate checks, completes the receipt, advances group progress, and increments the library revision.
4. Preserve leases, retry receipts, one active generation batch per owner, RLS, explicit grants, and ownership checks.
5. Preserve backup restore and library editing behavior for multi-page card references and versioned manifests.

The existing `claim_generation_v2` requires one page per selected-page position, and the existing `finish_generation` stores `array[source_page]` on every inserted card. They cannot be used unchanged for native groups: doing so could stamp all cards with the group's first original page.

Use a stable input digest based on the original fingerprint, ordered group pages, input/grouping version, model, and prompt version. Do not base retry identity only on temporary PDF bytes, since equivalent files can serialize differently. A successful replay must return the saved receipt before reserving another Gemini slot.

## 10. Pacing, retries, and progress

Reserve one shared Gemini slot per actual generation call, including retries. Retain the current six-second reservation spacing and shared suggestion budget. Recheck the Google project's allowance before implementation; the currently documented app ceiling of 500 reserved calls per Pacific day is based on the user's supplied dashboard and is not a permanent provider guarantee.

Preserve actual token usage recording, adaptive pacing, safe upstream diagnostics, increasing temporary-quota waits, and daily-quota pauses. Fewer requests do not imply proportionally fewer tokens or lower completion time.

Show completed pages, completed groups, and saved cards separately. Pause after an in-flight group; resuming a lost response must check its receipt before generating it again.

First-release groups remain fixed after run creation. Retry a failed group unchanged. If it consistently exceeds output/time limits, offer an actionable message and a smaller-group new import without overwriting the existing deck. **Automatic regrouping during a partial run is a later feature**: it needs an atomic manifest update, stable group identifiers or child receipts, preserved completed progress, and tests around partially processed groups. Do not silently split a group while retaining incompatible batch indices or save some child pages and retry the whole parent as if none succeeded.

A separate later experiment may introduce limited concurrent groups. It requires redesigning the current sequential lease/progress checks and is not part of the initial native-PDF implementation.

## 11. Files likely to change

| File or area | Future work |
| --- | --- |
| `package.json` and dependency lockfile, if present | Add the chosen PDF-writing dependency; verify browser and server runtime compatibility |
| New `src/nativePdfSource.ts` | Copy pages, construct temporary PDFs, enforce byte limits, build deterministic manifests |
| `src/PdfImport.tsx` | Mode selection, group preparation, payloads, progress, and version-aware resume |
| `src/model.ts`, `src/backup.ts`, `src/librarySync.ts` | Version 3 metadata validation, snapshots, and backups |
| `src/generationRunner.ts` | Reuse pacing/retries while reporting group and page progress |
| `supabase/functions/_shared/gemini.ts` | PDF input option, measured usage, preserved sanitized diagnostics |
| `supabase/functions/generate-cards/index.ts` | Version dispatch, PDF validation, authoritative page mapping, native RPC calls |
| `supabase/functions/generate-cards/gemini.ts` | Native group prompt, simplified schema, multi-page evidence validation |
| New `supabase/migrations/*_native_pdf_generation.sql` | Additive group claim/finish and receipt changes |
| Tests and `docs/visual-generation.md` | Compatibility, source fidelity, failure recovery, rollout instructions |

## 12. Verification and decision criteria

Use the same original PDFs, selected pages, model, card rules, and quality review for each candidate:

| Candidate | Purpose |
| --- | --- |
| Current one-page image plus text | Working baseline |
| One-page native PDF | Isolate the input format change |
| Three-page native PDF | Measure the additional effect of grouping |

Record requests including retries, input/output tokens, total time, time to first saved cards, correct distinct source facts covered, unsupported/misassigned facts, page-reference accuracy, duplicate cards, output truncations, and manual review effort. Compare **tokens per accepted useful card** and coverage, not just total tokens or card count. Do not treat receiving fewer cards as an efficiency improvement without checking what was omitted.

Required automated/integration checks:

- Three-page, final partial, single-page, nonconsecutive, and duplicate/invalid page selections.
- Copied PDF page count, order, rotation, selectable text, and rendered visual fidelity; include annotations and image-only pages.
- Original-page mapping, multi-page references, per-page/group limits, and rejection of references outside the group.
- Authentication and ownership before Gemini; invalid PDFs and oversized serialized requests fail before a model call.
- Exact retry receipts, lost responses, expired leases, simultaneous tabs, pause/reload, and no duplicate saved cards.
- Atomic failure on truncated or invalid output; no falsely completed groups.
- Shared 10-RPM pacing, quota waits, daily reset, usage records, and safe error diagnostics.
- Version 1 and version 2 resumes, backup export/restore of version 3, evidence retention, and review eligibility.
- Apply the new migration with earlier migrations in a local PostgreSQL test runtime; exercise both old and new RPC paths. Run the production build and appropriate tests.

Live checks should include the original chemistry sample's arrows, two-column notes, rankings, and dense pages, plus a different lecture, scanned notes, and formulas/tables. Pilot on actual target devices. Promote native groups only if accepted-card quality and page accuracy meet the reviewed baseline and efficiency gains are measurable. Start with one-page native imports if three-page groups are less reliable.

## 13. Future rollout order

1. Confirm this plan is now being implemented and capture a recoverable checkpoint of the working version. Do not deploy the speculative approach just because this document exists.
2. Complete the proof of concept and comparison; select supported payload/output limits and group defaults.
3. Implement version 3 plus compatibility paths, tests, and a new migration. Update this plan to record final choices.
4. Export a library backup. Apply only the new migration after its predecessors.
5. Deploy the updated `generate-cards` function. Deploy `suggest-distractors` too if shared transport or throttle behavior changes. Keep the existing server-side Gemini key and origin settings; change the model only if separately justified and verified.
6. Build and publish the version-aware frontend after backend compatibility is available. Refresh open clients and pilot a small native import.
7. Verify live generation, original page numbers, evidence review, persistence, pause/reload, and quota behavior before changing the default import mode.
8. If the pilot regresses quality or reliability, disable creation of new native runs and keep the version 3 backend available for pending runs while using the established image mode for new imports. Avoid rolling the database backward or stranding stored native metadata.

No migration, dependency installation, deployment, or generation-mode change is required merely to retain this plan.

## 14. Primary references to recheck

- [Gemini document processing](https://ai.google.dev/gemini-api/docs/document-processing): native PDF input and processing options. This plan uses physically selected PDFs rather than a page-number instruction against an unrestricted full file.
- [Gemini media resolution](https://ai.google.dev/gemini-api/docs/media-resolution): resolution affects detail, tokens, and latency. Compare equivalent visual quality before attributing savings to the input format.
- [Gemini structured output limitations](https://ai.google.dev/gemini-api/docs/structured-output#simplifying-complex-schemas): keep large array-count rules out of the constrained schema and validate them in application code.
- [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) and [model reference](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite): confirm actual model access, output limits, and the project's current free-tier allowances.
- [pdf-lib PDFDocument API](https://pdf-lib.js.org/docs/api/classes/pdfdocument#copypages): copying source pages into a new document.
- [Supabase Edge Function limits](https://supabase.com/docs/guides/functions/limits): verify request sizes, memory, and deadlines before choosing transport and output budgets.
