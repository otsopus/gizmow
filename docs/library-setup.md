# Activate the Supabase library

1. Open the SQL Editor in the same Supabase project used for Google sign-in. Run the [library migration](../supabase/migrations/20261207000100_library.sql) once. It depends on the owner check installed for Feature 2.
2. Apply the [study progress migration](../supabase/migrations/20261207000300_study_progress.sql) in the same project. Open the updated app and sign in. A new cloud library starts empty. On a browser with an existing library, open **Settings → Library backup → Import previous browser library**. This copies missing folders and decks with their original IDs. Study progress syncs with the card. Active quizzes and quiz history stay on that device.
3. Create a folder, deck, and flashcard. Open the library on another signed-in device and choose **Refresh library**. Edit the card there, then return to the first device and verify the edit. Refreshes also run when the app regains focus.

Library edits require a connection. Each save commits the related rows together. If another device has saved since this browser last loaded the library, the app refreshes and shows a conflict. Review the current data and submit the edit again if appropriate.

## Verify study sync

1. Open a deck on both devices with the owner account. On the first, reveal a card and mark it difficult. On the second, return to the app or choose **Refresh library**. Check the reviewed count, last-study time, and difficult flag.
2. Disconnect the first device during an open study session. Reveal another card and change its difficult flag. The pending count shows how many changes the browser has queued. Reconnect and check the second device after the queue clears.
3. Reveal the same card again. Its last-study time advances and the unique reviewed count stays the same. If two devices change the same difficult flag, the last change committed to Supabase wins.

Existing browser progress is queued once on the first visit after upgrade. Signing out retains queued changes for the same account. Clearing browser site data before reconnection removes that browser's pending changes.
