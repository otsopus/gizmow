# Enable visual PDF card generation

New imports send one rendered JPEG plus the available text for each selected page. Gemini identifies facts and generates their cards in the same request, using columns, bullet nesting, arrows, and formulas as context. Scanned pages are included. Cards whose evidence depends on visual interpretation, or whose claimed text quote cannot be matched to extracted text, start with `needs_review=true`; open **Edit**, check the source and choices, confirm the review, and save before using them in quizzes.

## Manual rollout

1. Download a library backup from the existing app before applying the migration.
2. In your Supabase project **SQL Editor**, run the entire [visual-generation migration](../supabase/migrations/20261208000200_visual_generation.sql) once. This assumes all earlier migrations are already applied, including generation, study progress, quiz history, backup restore, approved Google accounts, and the brand migration. Apply any missing earlier migrations in filename order first; do not rerun ones already applied. This migration adds evidence storage, updates the save/generation/restore functions, and adds the shared request budget. It preserves existing cards and study progress. If you manage migrations through a linked CLI project instead, use your normal migration deployment process rather than applying the same migration twice.
3. In **Edge Functions > Secrets**, keep your existing `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, and `ALLOWED_ORIGINS`. No new secrets or frontend environment variables are needed. Keep the Google project on its intended free tier.
4. Deploy **both** functions from the repository root. Replace the project reference if deploying to a different project:

   ```powershell
   npx.cmd supabase functions deploy generate-cards --project-ref yiecnflyprgqdarjutew --no-verify-jwt
   npx.cmd supabase functions deploy suggest-distractors --project-ref yiecnflyprgqdarjutew --no-verify-jwt
   ```

   Use `npx.cmd supabase login` first if the CLI is not signed in. These functions check the signed-in account and ownership themselves. The migration must be applied before either updated function is used; both functions must be deployed to share the request budget.
5. Build and publish the updated frontend using your existing hosting process:

   ```powershell
   npm.cmd run build
   ```

   Publish the resulting `dist` directory, then refresh the app. To test locally, use `npm.cmd run dev`. The `.cmd` forms work in PowerShell installations that block `npm.ps1`/`npx.ps1`; ordinary `npm`/`npx` also work where permitted.
6. Start with physical PDF pages **4, 9, and 20** of the inorganic chemistry sample. Check that carbonate aliases, properties in separate columns, and the two conductivity rankings stay attached to the correct subjects. Review source evidence and choices before quizzes. Try an image-only page too. Reload partway through an import, reselect the same original PDF, and confirm that resuming does not duplicate completed pages.

## Pacing and quota behavior

- The starting ceiling is **10 Gemini calls per minute**, enforced by database reservations spaced at least **six seconds** apart. It is shared across approved accounts, tabs, card generation, and wrong-choice suggestions in this Supabase project. Existing imports remain sequential: a slow Gemini response can produce a lower actual rate. There is no concurrent page generation in this release.
- Each new selected page normally uses one Gemini call. Empty/title-only pages can return zero cards but still consume a call. Retries also consume calls. Old text-only imports keep their original chunks and may use two calls when explicitly retried in smaller parts; each call obtains its own reservation.
- On temporary provider quota errors, generation retries the same page up to three times with increasing waits and jitter, respecting Google's retry delay. Other requests also observe the shared cooldown. Daily-limit errors, long waits, or repeated failures pause the import without discarding completed pages. Resume it later with the original PDF. Leaving the screen or selecting Pause stops subsequent requests; an already submitted page may still finish and save.
- The migration includes a conservative **500 reserved calls per Pacific calendar day** ceiling based on the supplied free-tier dashboard. This counts this app's attempts, including unsuccessful upstream calls. Calls from other apps sharing the Google project are invisible to this counter and can exhaust Google's allowance earlier. Do not treat the counter as Google's authoritative usage record.
- Actual input/output token counts are recorded from Gemini's usage metadata. Pages above 20,000 input tokens slow the next reservation, targeting 200,000 input TPM with headroom below the supplied approximately 250,000 TPM allowance. This is adaptive pacing, not an exact rolling token quota guarantee; provider throttles are still handled.
- The six-second spacing and 500-call ceiling are in `reserve_gemini_request()` in the migration. The browser also uses `REQUEST_INTERVAL_MS=6000` in `src/generationRunner.ts`. If you later change the rate, update both values through a new migration and frontend release. Recheck the Google project's actual allowances first.

For a read-only usage check in the SQL Editor:

```sql
select quota_day, requests_today, input_tokens_today, output_tokens_today, next_request_at
from public.gemini_request_budget;
```

Counters roll over on the first reservation after Pacific midnight. They are app-local operational counters, not billing records. Only aggregate counters are stored in this table.

## Compatibility and limits

New imports store `inputVersion: 2` in generation metadata and keep one batch per selected page, even without selectable text. Interrupted older imports resume with their original text-only chunking and validation. Reimport an older deck's PDF as a new deck to use visual understanding; existing cards are not regenerated automatically.

For image-backed imports, an unmatched text quote no longer rejects the entire page with “A text-based card could not be traced to the submitted page.” The card keeps its original claimed evidence and is saved with `needs_review=true`, just like visual interpretations. This is pending human verification, not an automatic confirmation that the quote or fact is supported. Other cards from the page save normally, and generation continues without an additional Gemini call. Invalid page references, missing evidence, and invalid choices still reject the batch. Deploy the updated `generate-cards` function to enable this recovery for existing imports, then resume with the original PDF; no database migration is needed. Publish the rebuilt frontend for clearer source-review labels and confirmation wording.

The original PDF, extracted text, and rendered images remain transient and are not uploaded to Supabase Storage or retained in the library. Short supporting quotes, a source fact, page locations, and the source page number are retained with cards and included in backups. Gemini receives the selected page images and text using the existing server-side key; document instructions are treated as untrusted source material. Free-tier processing follows Google's applicable terms.

Images are rendered lazily, one page at a time, with a maximum 2,200-pixel long edge and a bounded JPEG payload. Very small or unclear labels can still be misread. Supplementary text is capped at 32,000 characters per page; the complete page image is still submitted. Rendering failures stop the page rather than silently discarding visual context. At most 40 cards are requested per page to bound the response; this does not guarantee exhaustive coverage of unusually dense pages. Source evidence makes review easier but is not proof of semantic correctness. Visual evidence cannot be validated with an exact extracted-text substring check, so those cards require review.

Local checks do not establish live model accuracy. The hosted sample-page check in step 6 is required to assess the configured model's quality and actual quota usage.

## Gemini rejects a request

The original generic rejection message covered any non-quota HTTP failure from Google, including schema errors; it did not establish that the key was invalid. If text-only generation worked with the same key/model but visual generation fails, redeploy the latest `generate-cards` function. The visual response schema now leaves array-count limits to the prompt and application validation, avoiding constrained-decoding state expansion for a nested array of 40 cards. The app still enforces at most 40 cards and exactly three distinct wrong choices.

This backend-only correction needs no additional migration or frontend rebuild:

```powershell
npx.cmd supabase functions deploy generate-cards --project-ref yiecnflyprgqdarjutew --no-verify-jwt
```

Then resume the existing import, reselecting the original PDF if prompted. Saved pages do not need regeneration. If it fails again, note the displayed `Gemini HTTP ...` code and guidance. The function response also contains `upstreamStatus`, `upstreamCode`, and a request ID. Function logs include only the upstream HTTP/status codes, without raw Google messages, API keys, project details, or lecture content. Avoid changing keys without an error that identifies a key/access issue.
