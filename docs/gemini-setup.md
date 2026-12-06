# Set up Gemini for Recall Club

Gemini will run inside the Supabase `generate-cards` Edge Function. The browser will send selected, page-tagged text to that function using the owner's Supabase session. These steps prepare the provider configuration for that feature.

## 1. Create the Google key

Open Google AI Studio, choose **Create API key**, and select or import the Google Cloud project you want Recall Club to use. Copy the key into a password manager. Keep billing disabled for the project's free-only setup. [Google AI Studio keys](https://aistudio.google.com/apikey) · [Google key setup](https://ai.google.dev/gemini-api/docs/api-key)

## 2. Check model access

Look for the planned model, `gemini-3.5-flash-lite`, and check the project's free-tier request and token limits. Record the exact model ID. If the project has no free quota for that model, resolve the model choice before testing generation. [Model reference](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Gemini rate limits](https://aistudio.google.com/docs/rate-limits)

## 3. Configure Supabase

In Supabase, open project `yiecnflyprgqdarjutew`, go to **Edge Functions → Secrets**, and save both entries. [Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets)

| Secret name | Value |
| --- | --- |
| `GEMINI_API_KEY` | The key copied from Google AI Studio |
| `GEMINI_MODEL` | The model ID verified in step 2 |

Keep the Gemini key server-side. Vite embeds variables beginning with `VITE_` in the public browser bundle. For local function development, put both entries in the git-ignored `supabase/functions/.env.local`. Once the function exists, run `npx supabase functions serve generate-cards --env-file supabase/functions/.env.local` from the repository root. [Local and hosted secrets](https://supabase.com/docs/guides/functions/secrets)

## 4. Verify when generation is implemented

The function should verify the owner, read both values with `Deno.env.get`, and send the key in the Gemini REST request's `x-goog-api-key` header. To test, submit one page containing a known definition. Check that the saved card has the expected answer and page number. Browser network traffic should show the call to Supabase and keep the Google key private. [Gemini API authentication](https://ai.google.dev/gemini-api/docs/api-key)

If Gemini rejects the key, check that the deployed secret belongs to the intended Google project. For a model-access error, recheck the exact ID and its availability to that project. For a quota error, inspect AI Studio's limit and retry timing before sending another batch. [Gemini troubleshooting](https://ai.google.dev/gemini-api/docs/troubleshooting)
