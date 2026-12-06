# Activate private Google sign-in

The approved Google account is `tjvina0151@gmail.com`. Use the Supabase project `yiecnflyprgqdarjutew` for the following steps.

1. In the Supabase SQL Editor, run the entire [owner auth migration](../supabase/migrations/20261206000100_owner_auth.sql). It installs a signup hook and a function that verifies an existing session against the caller's Google identity.
2. Under **Authentication → Hooks**, add a **Before User Created** Postgres hook and select `public.recall_before_user_created`. Enable the hook before allowing Google signups. Keep new-user signup enabled so the owner can complete the first login. Disable email, anonymous sign-in, and unused providers. [Supabase hook setup](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook)
3. In Google Cloud's Google Auth Platform, configure the consent screen. If using an external app in testing mode, add the approved address as a test user. Create a **Web application** OAuth client. Enter the app origin (locally, `http://localhost:5173`) under authorized JavaScript origins. Set the authorized redirect URI to `https://yiecnflyprgqdarjutew.supabase.co/auth/v1/callback`. [Supabase Google provider guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
4. Under Supabase **Authentication → Sign In / Providers → Google**, enable Google and save the OAuth client ID and secret there. Keep the secret out of Vite and source control.
5. In **Authentication → URL Configuration**, set the Site URL to the app origin. Add `http://localhost:5173/auth/callback` to the redirect allowlist. For production, set the Site URL to the deployed origin, add its exact `/auth/callback` URL, and add the deployed origin to the Google OAuth client. [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)

## Verify access

Start the app with `npm run dev -- --port 5173 --strictPort`. Open `http://localhost:5173/settings` in a private window and sign in with the approved account. You should return to Settings. Reload and confirm Settings opens again, then sign out of this device and revisit Settings to confirm it requires sign-in. Existing library data stays in the same browser.

In a separate browser session, try another Google account. Confirm it cannot open the library and that a new unauthorized user does not appear under **Authentication → Users**. A Google consent screen in testing mode may reject that account before Supabase receives it.
