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

The Better Auth tables are defined in `src/db/schema/auth.ts`. Apply their
migration with `pnpm db:migrate`. This migration is intentionally limited to
the authentication tables; it does not create or migrate the rest of the
domain schema. Add future database changes as timestamped SQL migrations
under `drizzle/<timestamp>_<name>/migration.sql` and apply them with the same
command.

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
Better Auth. Email verification, password reset delivery, OAuth providers,
and authentication UI are not configured.

Organization membership and role tables exist in the domain schema, but
organization endpoints, membership checks, and role-based authorization are
not implemented. Add those separately before exposing organization or
tenant-owned data. In particular, membership alone must not be treated as
authorization to modify reports.
