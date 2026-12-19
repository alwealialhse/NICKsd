# Anmessa — Supabase application

Anmessa is a Vite single-page application. Authentication, application records, storage, realtime features, and administration use Supabase. Browser code uses only the public Supabase configuration; privileged operations are handled by the `app-api` Edge Function.

## Development

Use Node `24.12.0` (pinned in `.nvmrc`) and provide a local `.env.local` based on `.env.example`:

```sh
nvm use
npm install
npm run dev
```

Available checks:

```sh
npm test
npm run build
```

The Edge Function source is in `supabase/functions/app-api/index.ts`. Local Supabase schema changes are tracked in `supabase/migrations/`; do not apply migrations to a remote database without reviewing its migration history first.

## Administration

The administration interface is code-split into `admin.js` and reads/writes application data through Supabase. Records are stored in Postgres tables such as `profiles`, `catalog_items`, `system_settings`, and `admin_logs`. Management requests are authorized on the server against the current profile role; the browser cannot grant itself a role.

Moderators, administrators, and the verified project owner can open the panel. The verified owner also sees an entry while the initial role check is pending; selecting it asks `app-api` to verify the signed-in identity and claim the owner role in Supabase before opening the panel. Database roles remain the source of authorization.

## Supabase configuration and secrets

Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and optionally `VITE_WEB_PUSH_PUBLIC_KEY` for the intended environment. These browser settings are public. Never put a service-role key, OAuth client secret, or other server credential in a `VITE_` variable, browser code, Git, or chat. Store server credentials only in Supabase Edge Function secrets.

The repository does not publish Production automatically. For this task, changes and verification are limited to the active branch preview and its Supabase preview project.

## Verification status

`npm test` and `npm run build` cover the local application and its Supabase contracts. They do not prove that a live account can reach an Edge Function. The current Preview reported an Edge Function request failure, so verify the sign-in, owner claim, and database-backed administration flow in the Preview before treating it as operational. See [Supabase verification](docs/supabase-verification.md) and [authentication implementation](docs/auth-implementation.md).
