# Activate private Google sign-in

Use the Supabase project `yiecnflyprgqdarjutew`. If private sign-in already works, go directly to **Manage approved accounts** below.

1. In the Supabase SQL Editor, run the entire [owner auth migration](../supabase/migrations/20261206000100_owner_auth.sql). It installs a signup hook and a function that verifies an existing session against the caller's Google identity.
2. Under **Authentication → Hooks**, add a **Before User Created** Postgres hook and select `public.recall_before_user_created`. Enable the hook before allowing Google signups. Keep new-user signup enabled so the owner can complete the first login. Disable email, anonymous sign-in, and unused providers. [Supabase hook setup](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook)
3. In Google Cloud's Google Auth Platform, configure the consent screen. If using an external app in testing mode, add the approved address as a test user. Create a **Web application** OAuth client. Enter the app origin (locally, `http://localhost:5173`) under authorized JavaScript origins. Set the authorized redirect URI to `https://yiecnflyprgqdarjutew.supabase.co/auth/v1/callback`. [Supabase Google provider guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
4. Under Supabase **Authentication → Sign In / Providers → Google**, enable Google and save the OAuth client ID and secret there. Keep the secret out of Vite and source control.
5. In **Authentication → URL Configuration**, set the Site URL to the app origin. Add `http://localhost:5173/auth/callback` to the redirect allowlist. For production, set the Site URL to the deployed origin, add its exact `/auth/callback` URL, and add the deployed origin to the Google OAuth client. [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)

## Manage approved accounts

Apply the [approved accounts migration](../supabase/migrations/20261207000700_approved_google_accounts.sql) once in the Supabase SQL Editor after the existing migrations. It keeps the original Google address approved and updates the existing signup hook and session check. Keep the Before User Created hook enabled.

After applying migrations in order through visual generation, run the entire [allowlist consolidation migration](../supabase/migrations/20261208000300_consolidate_google_allowlist.sql). It reuses `public.waniknow_approved_google_accounts` if present, merges addresses from `public.recall_approved_google_accounts`, redirects the existing signup hook and owner check, and drops the old table in one transaction. Fresh installations create the branded table automatically. Both lists' approved addresses are retained; remove any address you no longer want approved using the query below.

An existing branded table must have a unique, non-null `email` column containing lowercase, trimmed addresses. Any additional required columns need defaults for migrated rows. Unexpected schema differences, invalid rows, or remaining dependencies stop the transaction; roll it back before correcting the issue and retrying. Keep the original migration files as deployment history. Apply the consolidation migration instead of dropping the old table manually. The hook stays configured as `public.recall_before_user_created`; the frontend continues calling `is_recall_owner`.

To approve someone, replace the example address with their Google sign-in email and run this in the SQL Editor:

```sql
insert into public.waniknow_approved_google_accounts (email)
values (lower(trim('friend@example.com')))
on conflict (email) do nothing;
```

If your external Google OAuth app is in testing mode, add the address to its test users too. They can now open WaniKnow? and select **Sign in with Google**. Their first login creates their account.

To revoke cloud access, run:

```sql
delete from public.waniknow_approved_google_accounts
where email = lower(trim('friend@example.com'));
```

Removal takes effect on the next server-side access check. It preserves the user's cloud library and any copies already on their devices. Approving the same address again restores access to the existing account.

## Verify access

For an existing deployment, apply the [WaniKnow? brand migration](../supabase/migrations/20261208000100_waniknow_brand.sql) after the approved accounts migration to update the signup rejection message. Redeploy the `delete-account` Edge Function to update its confirmation message. Existing auth hook names, database identifiers, and browser storage keys remain compatible with saved accounts and study data.

Start the app with `npm run dev -- --port 5173 --strictPort`. Open `http://localhost:5173/settings` in a private window and sign in with the approved account. You should return to Settings. Reload and confirm Settings opens again, then sign out of this device and revisit Settings to confirm it requires sign-in. Existing library data stays in the same browser.

In a separate browser profile, sign in with a newly approved account and create a deck. Verify each account sees only its own decks. Try an unlisted address and confirm it cannot open the library and that a new unauthorized user does not appear under **Authentication → Users**. A Google consent screen in testing mode may reject that account before Supabase receives it.
