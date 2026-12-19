# Supabase and Preview verification

## Scope

Cloud changes for this branch are limited to the Vercel Preview and Supabase Preview. Production was not deployed or modified.

## Current Preview configuration

- Vercel project: `nic-ksd`; Preview deployment `dpl_Dnbr9JqdYmTh39jhpUhCsKmfDRHr` is `READY` from commit `65bbc8c9ed7a69655bd0c1d4c90957a248ad3cb9`.
- Supabase Preview project: `dvzgzmejudpxqvlpmvpn`.
- Auth, Postgres, REST, and Storage report `ACTIVE_HEALTHY`.
- `app-api` is active at version 6 with `verify_jwt=false`; every POST still validates the Supabase user inside the function. CORS now follows the Supabase SDK header list and allows the current Vercel Preview origin.
- Vercel Preview variable `VERCEL_PREVIEW_FEEDBACK_ENABLED=0` is scoped to `arena/47f9562d-nicksd`; Production toolbar behavior is unchanged.

## Administration status

The owner claim remains server-authoritative: the Edge Function verifies the Supabase user, verified Google identity, designated owner email, profile, and project-owner setting before returning the owner role. No role was granted directly from the browser or by manual database mutation.

The user reported that the Preview still shows a Supabase bootstrap error after the latest deployment. A read-only database check found no profile row for the designated account and no `project_owner` setting, so owner setup has not completed. This does not by itself distinguish a browser transport/preflight failure from an Edge Function authorization or runtime failure.

The client now reports a safe failure stage, error code, and HTTP status for bootstrap failures without exposing raw server details. The next signed-in Preview attempt should identify whether the failure is at `owner-claim`, `ensure-user-profile`, or `load-user-preferences`, and whether it is transport, authorization, or server-side.

## Local checks

`npm test` passes 39 tests and `npm run build` succeeds. These checks do not prove an authenticated browser request to the remote Edge Function. No live owner session is available in this workspace, so the final signed-in panel flow still needs confirmation in the Preview.
