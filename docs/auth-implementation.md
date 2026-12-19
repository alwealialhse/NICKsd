# Supabase Auth implementation

## Client flows

The Vite SPA uses `@supabase/supabase-js` v2. Shared client setup is in `supabase-client.js`, and browser authentication actions are isolated in `supabase-auth.js`.

The application supports:

- Email registration and sign-in.
- Email confirmation and password-reset links.
- Password updates through a valid recovery session.
- Google sign-in through Supabase Auth using the PKCE flow.
- Arabic and English feedback for authentication errors.

The browser only receives the public Supabase URL and publishable key. Server-side credentials are not part of the client configuration.

## Profile and owner role setup

After sign-in, the application calls `app-api` to create or refresh the Supabase profile and load the user's role. The project owner is verified server-side using the authenticated Supabase user and the configured Google identity. The owner claim is saved to `profiles` and `system_settings`; the Edge Function enforces permissions for subsequent administration requests.

A verified owner sees an administration entry while role setup is pending. Opening it calls the owner-claim action and opens the panel only after Supabase confirms the owner role. This UI visibility is not an authorization grant; all administrative reads and writes are checked again by the Edge Function.

## Environment and testing

Configure the exact Preview or local site URL in Supabase Auth redirect settings before testing sign-in. Do not use Production credentials or deploy Production as part of this branch task. OAuth has not been tested live in this task.

Local tests use mocks for authentication behavior. They verify request construction and client-side feedback, but do not prove real email delivery, OAuth completion, or Edge Function connectivity. Use `npm test` and `npm run build` for local verification, then separately test the signed-in Preview flow.

## Relevant files

- `supabase-auth.js`: isolated Supabase Auth actions and localized messages.
- `supabase-client.js`: client configuration, session state, profile role lookup, and Edge Function calls.
- `script.js`: authentication UI, profile bootstrap, and owner setup flow.
- `supabase/functions/app-api/index.ts`: server-side profile bootstrap, owner claim, and application API.
- `scripts/test/supabase-auth.test.mjs`: mocked Auth contract tests.
