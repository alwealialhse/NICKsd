# Supabase and Preview verification

## Scope

Cloud changes for this branch are limited to Vercel Preview and the Supabase Preview project. Production was not deployed or modified.

## Current Preview configuration

- Vercel project: `nic-ksd`; the latest Preview is deployed from the active branch.
- Supabase Preview project: `dvzgzmejudpxqvlpmvpn`.
- Auth, Postgres, REST, and Storage report `ACTIVE_HEALTHY`.
- Supabase Edge Function `app-api` is active at version 8 with gateway JWT verification disabled so preflight can reach the handler. Every POST is still authenticated inside the function. Version 8 is a Preview-only, self-contained bundle built from commit `7409dad2412f5260de287606c68af2680bda5ce4`; it removes the runtime GitHub source import while retaining Deno `npm:` imports. This diagnostic bundle was deployed out-of-band and is not committed as a generated artifact; if it resolves the failure, the source change should be made reproducibly in Git.
- The browser uses a same-origin Vercel API route on `.vercel.app` deployments. That route accepts only POSTs from the same origin, requires a user bearer token, and forwards the token and publishable key to the fixed Supabase Edge Function URL. It never uses or forwards the service-role key. Local and non-Vercel deployments continue to call Supabase directly.
- Vercel Preview variable `VERCEL_PREVIEW_FEEDBACK_ENABLED=0` is scoped to `arena/47f9562d-nicksd`; Production toolbar behavior is unchanged.

## Administration status

The owner claim remains server-authoritative: the Edge Function verifies the Supabase user, verified Google identity, designated owner email, profile, and project-owner setting before returning the owner role. No role was granted directly from the browser or by manual database mutation.

Read-only checks found the designated account exists in Supabase Auth and has a confirmed Google identity, but it has no application profile and `system_settings.project_owner` is absent. The `bootstrap_profile` and `claim_project_owner` functions are owned by `postgres`, run as `SECURITY DEFINER`, and are executable by `service_role` only; `anon` and `authenticated` cannot execute them. RLS is enabled for `profiles` and `system_settings`. This does not show a missing database grant: it shows that the authenticated bootstrap has not completed. Do not loosen RLS or assign the owner role directly to hide this symptom.

The user reported `BOOT_ERROR · HTTP 503` after version 7. A Git comparison confirmed that `supabase/functions/app-api/index.ts` has the same Git blob (`bf1f666952cfc29ec3ee52c35b5b16c9e53cd88a`) at the older pinned commit `65bbc8c9ed7a69655bd0c1d4c90957a248ad3cb9` and the current branch commit, so the old SHA did not represent different function source. As a targeted Preview-only diagnostic, I deployed version 8 as a self-contained bundle to remove a runtime GitHub source fetch. Deno 2.9.9 type-check passed, and a local Deno module smoke test returned HTTP 200 for OPTIONS. Neither verifies the live function's environment secrets or an authenticated `ensureUserProfile`/owner-claim request. The Supabase connector exposes no Edge Function invocation or runtime-log tool, so the root cause and live outcome remain unconfirmed; only a fresh signed-in Preview request plus its sanitized response/runtime log can establish whether the 503 is resolved.

## Entry feedback and remaining verification

Successful sign-in and automatic profile-bootstrap failures no longer create transient entry toasts. Bootstrap failures remain in the diagnostic console, and the designated owner's setup card still shows the actionable status and retry control. Explicit user actions continue to show their own feedback.

`npm test` and `npm run build` should be run after code changes. Unit tests verify the same-origin proxy's method, origin, token forwarding, and error handling. They do not prove that the deployed Vercel function can reach Supabase or that the signed-in owner can open the panel. Confirm that flow in Preview; do not treat healthy service status as an end-to-end test.
