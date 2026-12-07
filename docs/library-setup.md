# Activate the Supabase library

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

1. Apply the quiz history migration once in the hosted Supabase SQL Editor after the study progress migration. Deploy or run the updated frontend. Existing completed quizzes on each browser queue for upload on its first signed-in visit. If storage upgrade is blocked, close older Recall Club tabs and retry.
2. Start an exam on the first device. Answer one question, leave another unanswered, and disconnect before submitting. The result should open immediately with a pending submission. Reconnect and wait for the pending count to clear.
3. Open the same deck on a second signed-in device, refresh the library, and open **Quiz history**. Check the score, question order, displayed choices, and selected answers. Refresh again and confirm the attempt appears once.
4. Edit or delete an original card, then reopen the result. The saved result should still show the question as it appeared during the quiz. **Retry incorrect** uses surviving quiz-ready cards and links the new result to the previous attempt. Deleting the whole deck removes its history.
## Activate cloud backup and restore

Apply the [library backup migration](../supabase/migrations/20261207000500_library_backup.sql) in the Supabase SQL Editor after the quiz history migration. Run or deploy the updated frontend.

In **Settings → Library backup**, select **Export JSON backup** while connected. Recall Club syncs pending reviews and quiz submissions from this browser and downloads a point-in-time copy of the cloud library. Check the browser's Downloads location for `recall-club-YYYY-MM-DD.json`. On an iPad, use the Files app to open that location. If the automatic download does not start, select the download link in Settings. Before exporting, reconnect any other device that still has unsynced work.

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
4. Open **Settings → Account → Delete Recall Club account**. To check the confirmation screen with your real library, select **Cancel**. Test the final confirmation in a disposable Supabase project configured for its own test Google owner. After five minutes, confirming should ask you to sign in again. Returning from Google opens the review screen and requires a new confirmation.

Deleting the account removes its cloud library, study progress, quiz history and original answers. The browser used for deletion clears its session, cached library, unfinished quizzes and pending changes. Downloaded JSON backups remain in your files. To erase cached data on another device, clear this site's browser data there. Signing in again with the approved Google address creates a new account with an empty cloud library.
