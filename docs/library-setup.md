# Activate the Supabase library

1. Open the SQL Editor in the same Supabase project used for Google sign-in. Run the [library migration](../supabase/migrations/20261207000100_library.sql) once. It depends on the owner check installed for Feature 2.
2. Open the updated app and sign in. A new cloud library starts empty. On a browser with an existing library, open **Settings → Library backup → Import previous browser library**. This copies missing folders and decks with their original IDs. Quiz attempts, active quizzes, and study progress stay on that device. The original browser storage is retained.
3. Create a folder, deck, and flashcard. Open the library on another signed-in device and choose **Refresh library**. Edit the card there, then return to the first device and verify the edit. Refreshes also run when the app regains focus.

Library edits require a connection. Each save commits the related rows together. If another device has saved since this browser last loaded the library, the app refreshes and shows a conflict. Review the current data and submit the edit again if appropriate.
