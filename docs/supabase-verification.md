# Supabase and Preview verification

## Scope

Cloud verification for this branch is restricted to the Vercel Preview and its Supabase Preview project. Production was not deployed or modified as part of this task.

## Current Preview configuration

- Vercel project: `nic-ksd`; the active branch deployment is a Preview deployment from commit `e1c5398d48b15982dbdcd24f8c55e32b9bc26f5c`.
- Supabase Preview project: `dvzgzmejudpxqvlpmvpn`.
- Supabase Auth, Postgres, REST, and Storage services reported healthy.
- `app-api` is active at version 5. Gateway JWT verification is disabled so browser `OPTIONS` preflight can reach the handler; every `POST` is still authenticated inside the function with `admin.auth.getUser(token)` before an action runs. Requests without a valid Supabase user receive `401`.
- The database includes the application schema, verified-profile bootstrap, and owner-claim function. Administration records and settings are stored in Supabase Postgres.
- Supabase Auth redirect settings include the active branch Preview URL.

## Administration status

The application contains a code-split administration panel. Moderation, user, content, system-setting, wallet, and audit-log operations are routed through `app-api`; server-side role checks remain mandatory. The owner-claim database function verifies the authenticated account before assigning the owner role.

A screenshot from the Preview reported `Failed to send a request to the Edge Function` during owner setup. This indicates a transport/request problem, not a confirmed role denial. This change makes the owner entry available to the verified designated account while setup is pending and keeps all authorization server-side. The API transport and complete panel data flow still require a live Preview check with the signed-in account; `ACTIVE` function status and healthy service checks do not prove that end-to-end flow.

## Local checks

`npm test` passes 38 tests and `npm run build` succeeds. These verify local code and contracts only; they do not create accounts, change cloud records, or prove a successful live sign-in or Edge Function call. Do not treat a successful local build as a substitute for testing the Preview with an authorized account.
