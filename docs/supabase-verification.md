# Supabase and Preview verification

## Scope

Cloud verification for this branch is restricted to the Vercel Preview and its Supabase Preview project. Production was not deployed or modified as part of this task.

## Current Preview configuration

- Vercel project: `nic-ksd`; the branch deployment is a Preview deployment.
- Supabase Preview project: `dvzgzmejudpxqvlpmvpn`.
- Supabase Auth, Postgres, REST, and Storage services reported healthy.
- The `app-api` Edge Function is active with JWT verification enabled. Its deployed status alone does not prove that browser requests are succeeding.
- The database includes the application schema and the verified-profile bootstrap migration. Administrative records and settings are stored in Supabase Postgres.
- Supabase Auth redirect settings include the active branch Preview URL.

## Administration status

The application contains a code-split administration panel. Moderation, user, content, system-setting, wallet, and audit-log operations are routed through `app-api`; server-side role checks remain mandatory. The owner-claim database function verifies the authenticated account before assigning the owner role.

A screenshot from the Preview reported `Failed to send a request to the Edge Function` during owner setup. This indicates a transport/request problem, not a confirmed role denial. Function status and service health do not establish successful browser connectivity, so the owner-claim and panel data flow still require a live Preview check after the code changes.

## Local checks

Run `npm test` and `npm run build`. These verify the local code and contracts only; they do not create accounts, change cloud records, or prove a successful live sign-in or Edge Function call. Do not treat a successful local build as a substitute for testing the Preview with an authorized account.
