# Set up Gemini for WaniKnow?

Gemini runs inside the Supabase `generate-cards` Edge Function. For new imports the browser renders each selected PDF page locally and sends its image, available text, and physical page number using the signed-in approved account's Supabase session. See [visual generation rollout](visual-generation.md) for the required migration, both function deployments, and the shared 10-request-per-minute budget. Older interrupted text-only imports remain resumable.

## 1. Create the Google key

Open Google AI Studio, choose **Create API key**, and select or import the Google Cloud project you want WaniKnow? to use. Copy the key into a password manager. Keep billing disabled for the project's free-only setup. [Google AI Studio keys](https://aistudio.google.com/apikey) · [Google key setup](https://ai.google.dev/gemini-api/docs/api-key)

## 2. Check model access

Do this for the **same Google Cloud project that owns the key from step 1**. A model appearing in AI Studio's model list does not, by itself, establish that this project has usable free API quota.

1. In [Google AI Studio's API keys page](https://aistudio.google.com/apikey), find the key created in step 1 and note its Google Cloud project. When you open the rate-limit dashboard, select that project. Quotas belong to the project, so creating another key in the same project does not give it a separate allowance.
2. Open the [Gemini 3.5 Flash-Lite model reference](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite). Under **Model code**, confirm the exact stable API ID: `gemini-3.5-flash-lite`. This is the value to put in `GEMINI_MODEL` in step 3; use the code, not the display name or the `models/` prefix. Confirm that **Structured outputs** are supported, since card generation will need a predictable response format.
3. On that model page, inspect **Pricing → Standard → Free Tier**. Both input and output tokens are listed as free for this model. This describes the model's free-tier pricing, **not** an unlimited allowance or a guarantee that your particular project can use it. Keep the project on its intended free setup from step 1; do not enable paid billing merely to pass this check.
4. Open [AI Studio's active rate limits](https://aistudio.google.com/rate-limit?timeRange=last-28-days). With the key's project selected, find `gemini-3.5-flash-lite` and the **Free** tier. Record the limits shown for **RPM** (requests per minute), **TPM** (input tokens per minute), and **RPD** (requests per day), plus any other limit shown for that model. A request can be rejected as soon as *any one* limit is exceeded. These are shared by all keys in the project; the daily request allowance resets at midnight Pacific time. Google can change limits, so use the dashboard's current values instead of copying numbers from another project or a guide. [How Gemini rate limits work](https://aistudio.google.com/docs/rate-limits)

Before continuing, you should have the project name or ID, the exact model ID, and the project's current free-tier limits written down. The model page's **input/output token limits** describe the maximum size of one request and response; they are different from the project's **TPM** throughput quota. If the model is absent from the project's rate-limit view, the free limits are zero or unavailable, or the project requires verification, resolve that access issue in AI Studio before testing generation. If this project cannot use the planned model for free, choose another model only after checking its structured-output support, free pricing, and project-specific limits; then update `GEMINI_MODEL` and the model choice in the project plan together.

## 3. Configure Supabase

Open the [Supabase dashboard](https://supabase.com/dashboard), select project `yiecnflyprgqdarjutew`, then open **Edge Functions → Secrets**. Add and save each name and value below. The model value must be the exact ID confirmed in step 2, and the API key must come from that same Google project. [Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets)

| Secret name | Value |
| --- | --- |
| `GEMINI_API_KEY` | The key copied from Google AI Studio |
| `GEMINI_MODEL` | The model ID verified in step 2 |
| `ALLOWED_ORIGINS` | Comma-separated app origins, for example `http://localhost:5173,https://your-app.pages.dev`. Substitute your deployed origin and omit trailing slashes. |

Check the secret names carefully: they are case-sensitive, and the values should contain no surrounding quotes or extra spaces in the dashboard. Do not paste the key into source code, browser storage, a `VITE_` variable, or a committed `.env` file. Vite embeds `VITE_` variables in the public browser bundle. The hosted function reads these Supabase secrets at runtime; save updated secrets before testing the deployed function.

For local function development, create the git-ignored `supabase/functions/.env.local` with `GEMINI_API_KEY=<your key>` and `GEMINI_MODEL=gemini-3.5-flash-lite` on separate lines. Replace the example model value if step 2 established a different ID. Run `npx supabase functions serve generate-cards --no-verify-jwt --env-file supabase/functions/.env.local` from the repository root. Local environment values and hosted Supabase secrets are separate: setting one does not configure the other. Never paste the contents of the local file into a bug report or terminal transcript. [Local and hosted secrets](https://supabase.com/docs/guides/functions/secrets)

## 4. Deploy generation

1. In the hosted SQL Editor, apply the [generation migration](../supabase/migrations/20261207000200_generation.sql) after the owner-auth and library migrations. It adds batch leases, retry receipts, and the transaction that saves cards. Apply the remaining migrations in order through [visual generation](../supabase/migrations/20261208000200_visual_generation.sql), which also requires the intervening study, history, backup, and account migrations.
2. From the repository root, sign in to the Supabase CLI with `npx supabase login`. Run `npx supabase functions deploy generate-cards --project-ref yiecnflyprgqdarjutew --no-verify-jwt`. The function forwards the caller's bearer token to the Supabase Data API, which verifies the JWT. The database checks owner identity and deck ownership before the function calls Gemini. [Supabase function authentication](https://supabase.com/docs/guides/functions/auth)
3. Deploy `suggest-distractors` as described below so it shares the database request budget, then publish the updated frontend or run it locally with `npm run dev`. Open **Import lecture**, select your PDF and page range, inspect the page preview and supplementary text, and choose **Generate cards with Gemini**. Leaving the deck stops subsequent requests. To continue after a reload, reselect the same PDF on the deck screen and choose **Resume generation**. Cards based on visual interpretation require review in the editor before quizzes.

## 5. Verify the hosted integration

After deployment, verify the full path with the owner account. The function should validate the caller's Supabase session and ownership of the requested deck or run **before** calling Gemini. It should read `GEMINI_API_KEY` and `GEMINI_MODEL` with `Deno.env.get`, fail clearly if either is missing, and send the key only in the server-side Gemini REST request's `x-goog-api-key` header. It should validate the model response before saving cards and avoid logging the key or source lecture text. [Gemini API authentication](https://ai.google.dev/gemini-api/docs/api-key)

1. Sign in as the owner and submit a single short page with a definition whose answer you already know. Note the source page number before submitting.
2. Confirm the generation request succeeds and the saved card contains the expected question, answer, and source page number. Reload the app to confirm the result was persisted, rather than only displayed in memory.
3. In the browser's Network panel, inspect the request to the Supabase function. It should carry the owner's Supabase authentication, but must not expose `GEMINI_API_KEY` or call Google's Gemini endpoint directly from the browser. Inspect function logs for errors without printing secrets or source text.
4. Try a request without an owner session, or against a deck the caller does not own. The function should reject it before any Gemini request or card write. Check that no card was added.

If the test fails, use the first failing boundary to narrow it down. A Supabase authorization failure points to the session or owner check. A missing-secret failure points to the hosted secrets or local `.env.local`, depending on where the function ran. If Gemini rejects the key, confirm that the deployed secret belongs to the Google project checked in step 2. For a model-access error, recheck the exact ID and that project's availability. For a quota error, inspect AI Studio's current limits and retry timing before sending another batch. [Gemini troubleshooting](https://ai.google.dev/gemini-api/docs/troubleshooting)
## Activate wrong-choice suggestions

The card editor uses the `suggest-distractors` Edge Function. It shares the Gemini key, model, allowed origins, and owner check configured above. From the repository root, deploy the function to the same project and run or publish the updated frontend.

```powershell
npx supabase functions deploy suggest-distractors --project-ref yiecnflyprgqdarjutew --no-verify-jwt
```

Open a deck, edit a card, and choose **Suggest choices with Gemini**. Each request uses Gemini quota and sends the current prompt and correct answer. Review the three candidates, select **Use these three choices**, edit any wording, and choose **Save card**. To check that drafts are kept separate from saved cards, apply suggestions and choose **Cancel**, then reopen the card and verify its original choices.
