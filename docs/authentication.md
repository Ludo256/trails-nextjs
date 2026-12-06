# Authentication and authorization

The app uses Better Auth with email/password authentication and PostgreSQL
sessions. Authentication is available at `/api/auth/**`; the Better Auth
client is exported from `src/lib/auth-client.ts`.

## Configuration

Copy `.env.example` to `.env.local` and set:

- `DATABASE_URL` to the PostgreSQL connection string.
- `BETTER_AUTH_URL` to the canonical application URL (for local development,
  `http://localhost:3000`). Production deployments must use HTTPS.
- `BETTER_AUTH_SECRET` to a unique, high-entropy secret of at least 32
  characters. Generate one with `openssl rand -base64 32`.

The Better Auth tables are defined in `src/db/schema/auth.ts`. Apply the
authentication, audit, and user-preference migrations with `pnpm db:migrate`.
These do not create or migrate the rest of the domain schema. Add future
database changes as timestamped SQL migrations under
`drizzle/<timestamp>_<name>/migration.sql` and apply them with the same command.
The migration command uses development `.env` files by default; set
`NODE_ENV=production` when migrating a production deployment so the same
production environment files are used. Ensure the command and the running
application use the same `DATABASE_URL`.

Authentication security events and user-record changes are audited; see
[auditing](./auditing.md) for scope, privacy, trusted proxy configuration, and
limitations.

## Server-side guards

Use `getSession` from `src/lib/auth-guard.ts` to read the current session in a
Server Component, Server Action, or Route Handler. Use `requireSession` when
authentication is mandatory; it throws `AuthenticationRequiredError` when the
request is unauthenticated. Callers should translate that into the response
appropriate to their surface (for example, a 401 for a Route Handler or a
redirect for a page).

These guards establish identity only. They do not authorize organization or
resource access.

## Current scope

Email/password sign-up, sign-in, session lookup, and sign-out are provided by
Better Auth. The `/login` and `/signup` pages use the Better Auth client and
send users to `/dashboard` on success. The dashboard checks the session on the
server, redirects unauthenticated users to `/login`, and provides sign-out.
Signed-in users can open User preferences from the top-right menu to change
their display language between English and French. The preference is saved to
their account and applies across the app; English is used until a preference is
saved. Preference changes are captured by the data audit log.
The homepage also links signed-in users to the dashboard. Its navigation rail
switches between placeholder views for Trails, Conditions Reports, Timeline,
Displays, and Users; it does not provide module functionality or authorization
checks. New passwords must be 8 to 128 characters long.
Email verification, password reset delivery, and OAuth providers are not
configured.

Organization membership and role tables exist in the domain schema, but
organization endpoints, membership checks, and role-based authorization are
not implemented. Add those separately before exposing organization or
tenant-owned data. In particular, membership alone must not be treated as
authorization to modify reports.
