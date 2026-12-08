# Activate the Supabase library

For the source audit and database cleanup guidance, see [Supabase cleanup](#supabase-cleanup-audit-8-december-2026) below.

1. Open the SQL Editor in the same Supabase project used for Google sign-in. Run the [library migration](../supabase/migrations/20261207000100_library.sql) once. It depends on the owner check installed for Feature 2.
2. Apply the [study progress migration](../supabase/migrations/20261207000300_study_progress.sql) and then the [quiz history migration](../supabase/migrations/20261207000400_quiz_history.sql) in the same project. Open the updated app and sign in. A new cloud library starts empty. On a browser with an existing library, open **Settings → Library backup → Import previous browser library**. This copies missing folders and decks with their original IDs. Study progress syncs with the card. Completed quizzes sync with their original answers. Unfinished quizzes stay on that device.
3. Create a folder, deck, and flashcard. Open the library on another signed-in device and choose **Refresh library**. Edit the card there, then return to the first device and verify the edit. Refreshes also run when the app regains focus.

Library edits require a connection. Each save commits the related rows together. If another device has saved since this browser last loaded the library, the app refreshes and shows a conflict. Review the current data and submit the edit again if appropriate.

## Verify study sync

1. Open a deck on both devices with the owner account. On the first, reveal a card and mark it difficult. On the second, return to the app or choose **Refresh library**. Check the reviewed count, last-study time, and difficult flag.
2. Disconnect the first device during an open study session. Reveal another card and change its difficult flag. The pending count shows how many changes the browser has queued. Reconnect and check the second device after the queue clears.
3. Reveal the same card again. Its last-study time advances and the unique reviewed count stays the same. If two devices change the same difficult flag, the last change committed to Supabase wins.

Existing browser progress is queued once on the first visit after upgrade. Signing out retains queued changes for the same account. Clearing browser site data before reconnection removes that browser's pending changes.

## Verify completed quiz sync

1. Apply the quiz history migration once in the hosted Supabase SQL Editor after the study progress migration. Deploy or run the updated frontend. Existing completed quizzes on each browser queue for upload on its first signed-in visit. If storage upgrade is blocked, close older WaniKnow? tabs and retry.
2. Start an exam on the first device. Answer one question, leave another unanswered, and disconnect before submitting. The result should open immediately with a pending submission. Reconnect and wait for the pending count to clear.
3. Open the same deck on a second signed-in device, refresh the library, and open **Quiz history**. Check the score, question order, displayed choices, and selected answers. Refresh again and confirm the attempt appears once.
4. Edit or delete an original card, then reopen the result. The saved result should still show the question as it appeared during the quiz. **Retry incorrect** uses surviving quiz-ready cards and links the new result to the previous attempt. Deleting the whole deck removes its history.
## Activate cloud backup and restore

Apply the [library backup migration](../supabase/migrations/20261207000500_library_backup.sql) in the Supabase SQL Editor after the quiz history migration. Run or deploy the updated frontend.

In **Settings → Library backup**, select **Export JSON backup** while connected. WaniKnow? syncs pending reviews and quiz submissions from this browser and downloads a point-in-time copy of the cloud library. Check the browser's Downloads location for `waniknow-YYYY-MM-DD.json`. On an iPad, use the Files app to open that location. If the automatic download does not start, select the download link in Settings. Before exporting, reconnect any other device that still has unsynced work.

To restore, choose **Import JSON backup** and select the downloaded file. Each folder, deck, card, and completed quiz gets a new ID. If a restore is interrupted, retry the same file in the same browser and owner account. Once a restore is confirmed, importing the file again creates another set of copies.

Verify the restored copy by opening a deck and checking its card wording, source pages, difficult flags, review times, and quiz history. For a partially generated deck, reselect the original PDF when you want to resume. Keep the PDF separately. The JSON file contains study content in plain text.

## Activate account deletion

1. In the hosted Supabase SQL Editor, apply the [account deletion migration](../supabase/migrations/20261207000600_account_deletion.sql) after the backup migration.
2. From the repository root, deploy the Edge Function to the same project as Google sign-in.

   ```powershell
   npx supabase functions deploy delete-account --project-ref yiecnflyprgqdarjutew --no-verify-jwt
   ```

3. In **Supabase Dashboard → Edge Functions → Secrets**, create `ALLOWED_ORIGINS` if it is missing, or edit it if you added it during Gemini setup. For local testing at the default Vite address, the value is `http://localhost:5173`. The functions already use that origin when the secret is absent. For a deployed frontend, enter its exact origin. To allow both, enter them in one comma-separated value, such as `http://localhost:5173,https://your-app.pages.dev`, replacing the example domain with yours. Use the scheme, hostname and port from the browser address bar. Omit paths and trailing slashes. Select **Save** and run or deploy the updated frontend. [Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets)

   The function forwards the user's bearer token to the Supabase Data API for verification. Only after the database verifies the Google owner and the current session does the function use the server-side `SUPABASE_SERVICE_ROLE_KEY` to delete that Auth user. Keep this key in the Edge Function environment. [Supabase Auth admin deletion](https://supabase.com/docs/reference/javascript/auth-admin-deleteuser)
4. Open **Settings → Account → Delete WaniKnow? account**. To check the confirmation screen with your real library, select **Cancel**. Test the final confirmation in a disposable Supabase project configured for its own test Google owner. After five minutes, confirming should ask you to sign in again. Returning from Google opens the review screen and requires a new confirmation.

Deleting the account removes its cloud library, study progress, quiz history and original answers. The browser used for deletion clears its session, cached library, unfinished quizzes and pending changes. Downloaded JSON backups remain in your files. To erase cached data on another device, clear this site's browser data there. Signing in again with the approved Google address creates a new account with an empty cloud library.

## Supabase cleanup audit (8 December 2026)

The app's tables are in use. The old `recall_approved_google_accounts` table can be removed by applying the [allowlist consolidation migration](../supabase/migrations/20261208000300_consolidate_google_allowlist.sql), which moves its addresses and authorization checks to `waniknow_approved_google_accounts` before dropping it. This audit traces the frontend, Edge Functions, and migrations; it does not inspect the live project's schema or deployed function versions. Extra objects created manually or by another app need separate inspection before removal.

| Public table | Current purpose |
| --- | --- |
| `waniknow_approved_google_accounts` | Approved Google emails, checked by both the signup hook and every server-side owner authorization check after consolidation. |
| `library_versions` | Serializes library writes and detects edits made on another device. |
| `folders` | Course folders. |
| `decks` | Deck metadata, selected pages, and generation progress. |
| `cards` | Flashcards, source evidence, difficult flags, and review times. |
| `generation_batches` | Generation leases, completed-batch receipts, and deduplication across retries. |
| `applied_study_events` | Prevents duplicate application of offline study events and remembers deleted-card outcomes. |
| `quiz_attempts` | Completed quizzes, frozen scores, and retry links. |
| `quiz_answers` | Original questions, answer choices, and selections, including after a card is edited or deleted. |
| `library_restores` | Prevents a retried or interrupted backup restore from creating duplicate copies. |
| `gemini_request_budget` | Coordinates generation and suggestion requests across users, tabs, and function instances. |

The allowlist is intentionally inaccessible directly to browser roles. Its RLS and revoked table permissions do not make it unused: the security-definer functions `recall_before_user_created` and `is_recall_owner` read it. Before consolidation those functions read `recall_approved_google_accounts`; afterward they read `waniknow_approved_google_accounts`. Their existing function names remain compatibility identifiers. To revoke one address, use the row-removal instructions in [Google sign-in setup](google-sign-in.md#manage-approved-accounts).

Keep all three Edge Functions: `generate-cards`, `suggest-distractors`, and `delete-account`. All are called by current screens. Keep the existing authentication hook, policies, indexes, and migration files.

Some SQL functions are used indirectly and must also stay:

- `read_library_with_history` calls `read_library`; `export_library_snapshot` calls `read_library_with_history`.
- `save_library_with_history` calls `save_library_with_progress`, which calls `save_library` and `apply_study_events`. The history wrapper also calls `submit_quiz_attempts`.
- `claim_generation_v2` calls `claim_generation`, including for current visual imports. `claim_generation` is not obsolete merely because its name lacks `v2`.
- Generation and suggestions use `reserve_gemini_request`, `cooldown_gemini_requests`, and `record_gemini_usage` through shared Edge Function code.
- Backup restore and account deletion use `restore_library_backup` and `authorize_account_deletion` respectively.

This app has no Supabase Storage uploads, downloads, or bucket references. PDFs stay on the device and selected page images are sent to the generation function; JSON backups download directly from the browser. The former Storage bucket connection checker has been removed. No bucket deletion is required by this cleanup. A bucket created solely for an abandoned prototype is a possible cleanup candidate only after confirming its contents and other consumers.

The superseded sample-import screen and filename-only PDF picker have also been removed. The landing-page demo remains. Existing sample decks can still resume, and old JSON backups and text-only imports remain supported. The test library factory now lives under `tests/fixtures`, while `src/samples.ts` retains the data needed for old sample decks.
