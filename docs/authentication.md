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

The Better Auth tables are defined in `src/db/schema/auth.ts`. During disposable
development, the complete PostgreSQL schema is built from
`src/db/baseline.sql`, which also contains functions, triggers and policies.
PostgreSQL 14 or newer is required. Keep the baseline and the Drizzle schema in
sync when changing database behavior. The baseline was consolidated from the
existing migrations and contains their ordered SQL; it is not automatically
generated from the Drizzle schema.

`pnpm db:generate --name=initial --explain` previews SQL generated from the
Drizzle schema without writing a migration. The existing SQL-only migrations
have no Drizzle snapshots, so generation treats the schema as new and produces
table-creation statements rather than an upgrade from the existing database.
Do not apply that initial migration to a database already built from the
baseline. Generated SQL also does not replace the baseline's functions,
triggers and policies; review and reconcile it before adopting migrations.

### Resetting a disposable database

For development or testing, `pnpm db:reset --confirm=<database name>` rebuilds
the database from the SQL baseline without seeding application data.
It drops **all non-system schemas and their contents**, including unrelated
objects and the Drizzle migration history, then creates `public` and applies
the baseline in a single transaction.
PostgreSQL roles, large objects and other database-level objects are not reset,
and schema permissions and ownership are not preserved. This is a schema
reset, not a complete replacement of the PostgreSQL database itself. Use a
dedicated, disposable database, never a shared or production database.
If the baseline inserts application rows, the reset fails and rolls back instead
of leaving seeded data.

The command loads `NODE_ENV` and `DATABASE_URL` using the same Next.js
environment loading as `pnpm db:migrate`. Set `NODE_ENV=development` or
`NODE_ENV=test` and point `DATABASE_URL` to a disposable database in `.env`
or the process environment. Process environment values take precedence over
`.env` files; other Next.js `.env` files may also take precedence over `.env`.
The `--confirm` value must match the connected database's actual name. For
example, with those values configured in `.env`:

```sh
pnpm db:reset --confirm=trails_dev
```

**After the database transaction commits, the command also deletes every file
and subdirectory inside `drizzle/`, including untracked files.** Back up anything
you want to keep. This filesystem deletion cannot be rolled back with the
database transaction; if it fails, the command reports that the database was
reset but some files may remain. A failed database reset leaves the files alone.
The baseline lives outside `drizzle/` and is not deleted. Before resetting,
each `drizzle/<directory>/migration.sql` must already be included in the
baseline; the command refuses to reset if it finds an unincorporated migration.
Other files in `drizzle/` are still deleted, so review them before running it.

These safeguards do not prove that the target is safe: a production database
can still be reached with development environment variables. Verify the
connection before running the command. The connecting role must be able to
drop the non-system schemas and create schemas and all migration objects. Stop
other application connections first. Changing the Drizzle schema alone does not
update the baseline or a rebuilt database. The legacy `pnpm db:migrate` command
does not apply the baseline and fails when the migrations folder is empty.
Before production or retaining real data, adopt reviewed, versioned migrations
and test upgrades; do not use this destructive reset for production.

To test the reset itself, run
`TEST_DATABASE_URL=<disposable PostgreSQL URL> node --test tests/reset-database.integration.mjs`.
The test role needs `CREATEDB` privileges; the test creates and drops two
uniquely named temporary databases.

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
Better Auth. After sign-up users go to `/onboarding`, where they can create an
organization or accept an invitation. Sign-in normally goes to `/dashboard`;
users carrying an invitation continue to onboarding. The dashboard checks the
session on the server, redirects unauthenticated users to `/login`, and sends
users without organization membership to onboarding. It provides sign-out.
The dashboard shows the signed-in user's name in the top-right menu, which
opens User preferences and sign-out. Users can change their display language
between English and French. The preference is saved to their account and
applies across the app; English is used until a preference is saved.
Preference changes are captured by the data audit log.
The homepage also links signed-in users to the dashboard. Timeline remains a
placeholder view; Displays lets owners and members with the displays permissions
add, edit and delete displays. In Trails, members can view
active trails; owners and members with the corresponding custom-role permissions
can create, edit, and permanently archive trails. A searchable hierarchy groups
trails by parent, with details for one selected trail at a time. Archiving also
archives descendants. Active public trails have a public page that shows only their
current condition report; archived and private trails are never exposed. In
Organization,
members can select among their organizations and view their members, roles,
and required languages. Owners can create, edit and delete custom roles, assign
at most one role to each non-owner member, invite members, and remove non-owner
members. Members without a role have no write permissions. A role assigned to a
member or a pending invitation cannot be deleted. Owners cannot be removed or
have their role changed through this module. Only owners can change
required languages, which must include at least one of English and French.
Organization has Members, Report options, and owner-only Roles and Languages
sub-pages. Owners and members with the corresponding custom-role permissions
can create, edit, and delete organization-specific report statuses and comment
labels; members can view them. Report options are
searchable, filterable by missing required translations, and paginated in
groups of 25. Add and edit forms are shown on demand. Names require
translations for all required organization languages, and edits affect past
report labels. Deleting options in use by reports or scheduled updates is
prevented by database constraints. In Conditions Reports, members can view
active trails' reports and report history for one selected trail. Members with
`reports_create` can select multiple trails and publish an immediate update
atomically, creating one report per trail. They can set or retain the status,
and keep, add, remove, or replace condition labels. Selecting a parent does not
select its descendants. Keeping both fields unchanged confirms current conditions
and publishes a freshly dated snapshot. Publishing replaces each current snapshot and preserves
the previous report for organization members. Effective reports cannot be edited or deleted;
corrections are published as a new report. The public trail page exposes only
its current report. The first report for a trail must include a status. Future
scheduling, editing, and cancellation are not available yet. Report effective
times are stored as timezone-aware database instants and displayed in the
viewing browser's local timezone.
Invitations replace immediate account additions. New passwords must be 8 to 128
characters long.
Email verification, password reset delivery, and OAuth providers are not
configured.

Creating an organization atomically provisions its creator as owner, with no
custom roles. Organization names are required and limited to 120 characters.
English and French are required initially.

An owner enters the invited person's email and optional custom role and privately
shares the generated link; no email is sent. Links expire after seven days and
are single-use. The recipient must sign in or register with the matching email
and explicitly accept; existing members can also accept invitations from the
Organization module. Possession of the link is required: email verification is
not configured, so matching an email address alone does not establish ownership
of that address. Share links only with the intended recipient. The token is in
the URL fragment, temporarily stored in the browser tab's session storage while
signing in or registering, and cleared on successful acceptance or organization
creation. Only its hash is stored in the database. A link cannot be recovered
after leaving the invitation form; generate another if needed. Outstanding links
cannot yet be revoked individually.

Organization management checks the current session, tenant membership and role
on each operation; the database policies provide additional isolation when
using a non-owner, non-superuser database role. Table owners and superusers
bypass row-level security, and database credentials must remain trusted because
the application sets actor and tenant context. Security-definer database
functions bootstrap organizations and accept valid invitations atomically.
The schema-creation role owns these functions and must own the relevant tables (or
otherwise bypass their RLS); application database roles need permission to
execute them and insert invitations. Trail, report-option, and condition-report
operations check the corresponding permission on each write and use
tenant-scoped row-level policies. Report creation checks `reports_create` in
both the server-side write path and database policy. Membership alone does not
authorize publishing reports. `reports_update` and `reports_delete` remain
reserved for future scheduled-report operations.
