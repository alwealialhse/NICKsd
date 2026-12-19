# Supabase and Preview verification

## Scope

Cloud changes for this branch are limited to Vercel Preview and the Supabase Preview project. Production was not deployed or modified.

## Current Preview configuration

- Vercel project: `nic-ksd`; the latest Preview is deployed from the active branch.
- Supabase Preview project: `dvzgzmejudpxqvlpmvpn`.
- Auth, Postgres, REST, and Storage report `ACTIVE_HEALTHY`.
- Supabase Edge Function `app-api` is active at version 6 with gateway JWT verification disabled so preflight can reach the handler. Every POST is still authenticated inside the function.
- The browser uses a same-origin Vercel API route on `.vercel.app` deployments. That route accepts only POSTs from the same origin, requires a user bearer token, and forwards the token and publishable key to the fixed Supabase Edge Function URL. It never uses or forwards the service-role key. Local and non-Vercel deployments continue to call Supabase directly.
- Vercel Preview variable `VERCEL_PREVIEW_FEEDBACK_ENABLED=0` is scoped to `arena/47f9562d-nicksd`; Production toolbar behavior is unchanged.

## Administration status

The owner claim remains server-authoritative: the Edge Function verifies the Supabase user, verified Google identity, designated owner email, profile, and project-owner setting before returning the owner role. No role was granted directly from the browser or by manual database mutation.

A read-only check after the user's report found no profile row for the designated account and no `project_owner` setting. The bootstrap had not completed. The screenshot's `supabase/function-unreachable` code indicates the browser could not complete its direct cross-origin function request; the same-origin Vercel route is intended to bypass that browser CORS/network path while retaining the same signed-in user's authorization.

## Local checks and remaining verification

`npm test` and `npm run build` should be run after code changes. Unit tests verify the same-origin proxy's method, origin, token forwarding, and error handling. They do not prove that the deployed Vercel function can reach Supabase or that the signed-in owner can open the panel. Confirm that flow in Preview; do not treat healthy service status as an end-to-end test.
