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
development, the reset command applies `src/db/baseline.sql` for database
functions, triggers and other SQL behavior, then uses Drizzle Kit to apply the
current Drizzle schema. PostgreSQL 14 or newer is required. Keep the baseline
and Drizzle schema in sync when changing database behavior. The baseline was
consolidated from earlier migrations; it is not generated from the Drizzle schema.

`pnpm db:generate --name=initial --explain` previews SQL generated from the
Drizzle schema without writing a migration. Generated SQL does not replace the
baseline's functions and triggers; review it before adopting migrations.

### Resetting a disposable database

`pnpm db:reset --confirm=<database name>` is for disposable development databases
only. Set `NODE_ENV=development` and `DATABASE_URL` in `.env` or the process
environment. Next.js environment loading applies: process environment values
take precedence, and other Next.js `.env` files may take precedence over `.env`.
The confirmation must match the connected database's actual name:

```sh
pnpm db:reset --confirm=trails_dev
```

The command drops **all non-system schemas and their contents**, including
unrelated data and migration history. It recreates `public` and applies the
baseline in a transaction, then runs `drizzle-kit push --force` to synchronize
the current schema. The push can remove baseline objects not represented in the
Drizzle schema; keep both definitions aligned and review schema changes.
The push runs after the transaction commits: if it fails, the database remains
reset to the baseline and the command reports an error. Migration files in
`drizzle/` are not modified.

PostgreSQL roles, large objects and other database-level objects are not reset,
and schema permissions and ownership are not preserved. This is a schema reset,
not a complete replacement of the database. The environment check does not prove
the target is safe: verify the connection and use a dedicated disposable database,
never a shared or production database. The connecting role must be able to drop
and create schemas and create all schema objects. Stop other application
connections first. Before retaining real data, adopt reviewed, versioned
migrations and test upgrades rather than using this reset.

To test the reset, run
`TEST_DATABASE_URL=<PostgreSQL URL> node --test tests/legacy/drizzle-reset.integration.mjs`.
The test role needs `CREATEDB` privileges; the test creates and drops a uniquely
named temporary database.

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

Trail report creation and reading combine the tenant's public permissions with
the actor's organization-role permissions. Signed-in non-members are treated
as public. New tenants permit public submission but not public reading by
default; public access also applies to private and archived trail IDs. The
separate `trail_reports_create`, `trail_reports_read`, and
`trail_reports_mark_unreliable` permissions apply to members, and
`public_permissions_manage` controls changes to public access. New Staff roles
receive the first three but not public-permission management. Existing custom
roles do not gain these permissions automatically. Only staff with reliability
permission can mark or restore reports. Create, update and delete permissions
also grant read access to that resource; read-only access is granted separately.
See [data-model.md](./data-model.md)
for the API, author visibility, and delegation rules.

Public submissions are unauthenticated when enabled. No application-level
rate limiting or abuse prevention is currently implemented; deploy appropriate
trusted edge controls before exposing this capability publicly.

## Current scope

Email/password sign-up, sign-in, session lookup, and sign-out are provided by
Better Auth. After sign-up users go to `/onboarding`, where they can create an
organization or accept an invitation. Organization creation asks for at least
one supported content language (English and French are selected by default);
owners can change that choice later in Organization settings. Sign-in normally goes to `/dashboard`;
after creating an organization, users are taken to its Organization dashboard.
Users carrying an invitation continue to onboarding. The dashboard checks the
session on the server, redirects unauthenticated users to `/login`, and sends
users without organization membership to onboarding. It provides sign-out.
The dashboard shows the signed-in user's name in the top-right menu, which
opens User preferences and sign-out. Users can change their display language
between English and French. The preference is saved to their account and
applies across the app; English is used until a preference is saved.
Preference changes are captured by the data audit log.
The homepage also links signed-in users to the dashboard. Timeline, Access
points, and Roads are placeholder views; they do not yet manage data. Displays lets members with `displays_read` view display
configuration and members with the display write permissions add, edit and
delete displays. In Trails, members with `trails_read` can view
active trails; owners and members with the corresponding custom-role permissions
can create, edit, and permanently archive trails. A searchable hierarchy groups
trails by parent, with details for one selected trail at a time. Archiving also
archives descendants. Active public trails have a public page that shows only their
current trail condition report; archived and private trails are never exposed. In
Organization,
members can select among their organizations and view their members, roles,
and required languages. Owners can manage custom roles, members and assignments.
These capabilities can also be granted separately to custom roles.
The `roles_assign` permission lets
members assign custom roles whose permissions they already hold to non-owner
members, or remove their roles, including their own. The `members_manage`
permission allows inviting and removing non-owner members; choosing a role for an invitation also requires
`roles_assign`. Removing a member requires confirmation in a modal and removes
their organization membership, not their user account. The `roles_manage` permission allows creating, editing and
deleting custom roles. A role's saved permissions must be a subset of the
editor's permissions; the same restriction applies when assigning a role to a
member or invitation. Members cannot grant themselves additional permissions
or change the permissions of a custom role assigned to them.
Only an owner can change another owner's role or remove them, and the last
owner cannot be removed or downgraded.
Members without a role have no write permissions. A role assigned to a
member or a pending invitation cannot be deleted. Owners cannot be removed or
have their role changed through this module. Only owners can change
required languages, which must include at least one of English and French.
Organization has Members, Roles (for role managers), and owner-only Languages
sub-pages. Trails groups trail management, condition reports, and report options
into permission-dependent sections. Owners and members with the corresponding custom-role permissions
can create, edit, and delete organization-specific trail statuses and trail
conditions; members with the corresponding read permissions can view them. Report options are
searchable, filterable by missing required translations, and paginated in
groups of 25. Add and edit forms are shown on demand. Names require
translations for all required organization languages, and edits affect past
report labels. Deleting options in use by reports or scheduled updates is
prevented by database constraints. In the trail condition reports section, members can view
active trails' reports and report history for one selected trail. Members with
`trail_condition_updates_create` can select multiple trails and publish an immediate update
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

Creating an organization atomically provisions its creator as owner and adds
editable, deletable Administrator and Staff custom roles. Administrator starts
with all current permissions; Staff starts with all trail, report, trail-status,
trail-condition and display permissions, but no member or role management
permissions. Only the owner role is assigned to the creator. These defaults
apply to newly created organizations, not existing ones. Organization names are
required and limited to 120 characters.
The creator selects at least one of English and French during onboarding.

The owner is a protected system role with the same permissions and translated
names in every organization; membership and role assignment are still scoped
to the organization. The Roles page lists roles beside the selected role's
editor, with an add button below the list. The owner is read-only, including all
supported names and permissions. Owner permission columns are kept true for
consistency, while `organization_can` remains the authorization authority and
rejects unknown permission names.

The condition-tag and condition-update rename requires database
reinitialization; there is no data-preserving migration from the old names.
The initial Drizzle snapshot has been regenerated for the new schema and is
not an upgrade for a database that has already applied the earlier snapshot.
Do not use the historical scripts below as a migration for this rename.
For schemas already using the new names, the historical permission upgrades
are described here for reference.

Existing databases created before the owner-permission change need the non-destructive
`tests/sql/upgrade-owner-permissions.sql` applied once by the schema owner after
review and backup. Run it against the intended database with its application
schema on the PostgreSQL search path, for example
`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/sql/upgrade-owner-permissions.sql`.
This backfills existing owner rows and installs the trigger without resetting
accounts or organizations. The development reset already includes the trigger.
The upgrade also supports the earlier `statuses_*`/`comments_*` permission
columns, but it does not migrate that older database schema to the current
`trail_statuses`/`trail_condition_tags` application schema; that requires a
separately reviewed schema upgrade.

Existing current-schema databases also require
`tests/sql/upgrade-role-assignment-permission.sql`, run by the schema owner after
review and backup, using the application schema on the PostgreSQL search path.
It adds the permission disabled for existing custom roles, enables it for
owners, and updates authorization policies. Run the owner permissions upgrade
first if needed. Older schemas with `statuses_*` or
`comments_*` columns must first be migrated to the current schema.

Next apply `tests/sql/upgrade-member-role-management.sql` as the schema owner.
It adds `members_manage` and `roles_manage`, disabled for existing custom roles,
updates owner permissions and policies, and can be rerun. Do not rerun the older
role-assignment upgrade afterward; it refuses to downgrade the newer schema.
Review and back up the database before either upgrade.
The permission-subset rule requires the current baseline and database
reinitialization; those older upgrade scripts do not install it.

The trail-report schema is also available as
`drizzle/20261211104541_trail_reports/migration.sql` for databases already on
the immediately preceding schema. Review and back up the target before
applying it as the schema owner, with the application schema on the search
path. It backfills public settings and owner permissions, leaves existing
custom roles' new permissions disabled, and installs the required functions
and triggers. Grant the application role access to the new tables as needed.
Do not rerun the older role-upgrade scripts afterward: they replace
authorization functions with older definitions.

A member manager opens the invitation modal using Add member, enters one email
address and, if also permitted to assign roles, an optional custom role.
Addresses already belonging to the organization are rejected. The underlying
invitation service also supports atomic batches, validating all addresses and
ignoring duplicates case-insensitively; a batch containing an existing member
is rejected. The manager privately shares the generated link with its recipient;
no email is sent. Links expire after seven days and
are single-use. The recipient must sign in or register with the matching email
and explicitly accept or decline; the invitation page identifies the organization
and distinguishes expired, revoked or declined, and already accepted links.
Existing members can also accept invitations from the
Organization module. Possession of the link is required: email verification is
not configured, so matching an email address alone does not establish ownership
of that address. Share links only with the intended recipient. The token is in
the URL fragment, temporarily stored in the browser tab's session storage while
signing in or registering, and cleared on successful acceptance or organization
creation. Only its hash is stored in the database. New links are derived from
the invitation ID using a domain-separated HMAC with `BETTER_AUTH_SECRET`, so
member managers can copy them later without storing the token. Links created
before this change cannot be recovered, and rotating the secret prevents
recovering existing links (though previously shared links remain valid until
expiry or revocation). Create a new invitation if the link is unavailable.
Closing and reopening the modal preserves the link while the form remains mounted. Member managers
can see pending and expired invitations separately from members and revoke
either; each invitation shows its recipient and status, and can be expanded to
view dates, sharing information, and available actions. Revocation requires
confirmation in a modal. Revoked links cannot be accepted. Invitation dates for records created
before the invitation-management upgrade are unknown. No invitation email is
sent, so the last-sent date is always shown as never; resend is unavailable.
An invitation refers to a live role, so its
permissions at acceptance may differ from those when the invitation was created.
Role edits are subject to the editor's current permissions.

Existing databases need `tests/sql/upgrade-invitation-management.sql` applied by
the schema owner after review and backup, with the application schema on the
PostgreSQL search path. For example, run
`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/sql/upgrade-invitation-management.sql`.
The development reset baseline already includes this change.

Organization management checks the current session, tenant membership and role
on each operation; the database policies provide additional isolation when
using a non-owner, non-superuser database role. Table owners and superusers
bypass row-level security, and database credentials must remain trusted because
the application sets actor and tenant context. Security-definer database
functions bootstrap organizations and accept valid invitations atomically.
The schema-creation role owns these functions and must own the relevant tables (or
otherwise bypass their RLS); application database roles need permission to
execute them and insert invitations. Trail, report-option, and trail-condition-report
operations check the corresponding permission on each write and use
tenant-scoped row-level policies. Update creation checks `trail_condition_updates_create` in
both the server-side write path and database policy. Membership alone does not
authorize publishing updates. `trail_condition_updates_update` and `trail_condition_updates_delete` remain
reserved for future scheduled-report operations.
