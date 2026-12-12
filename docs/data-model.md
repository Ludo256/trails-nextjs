# Data model

This document records the agreed target domain model and notes which behaviors
are not yet implemented. Verify the implementation against the schema and tests.

## Purpose and tenancy

The application helps organizations that maintain and operate trail networks
communicate trail conditions to the public. Each organization is a tenant with
its own trails, staff, trail statuses, and trail conditions. Only staff may update trail
conditions; anyone may access information exposed publicly.

## Service layer

Database-backed domain operations live in `src/services/`, grouped to mirror
`src/db/schema.ts`: organizations, roles, and preferences at the root, with
trails and displays in corresponding subdirectories. The trails module includes
trail metadata, statuses, condition options, condition updates, and reports. The entry
points are re-exported from `src/services/index.ts`.

Server Actions, Route Handlers, and future MCP tools are transport adapters.
They handle session or caller identity, parse transport-specific input, and
perform surface-specific work such as cache revalidation or HTTP responses.
They call services directly rather than calling one another. Services accept
domain inputs and own domain validation, authorization, transactions, and
persistence; they must not depend on Next.js request or response APIs. Any
future API or MCP adapter must pass an explicit actor identity and rely on the
same service authorization checks rather than duplicating business rules.
Shared framework, authentication, and presentation helpers remain in
`src/lib/`.

## Trail reports HTTP API

A `TrailReport` is an observation, distinct from an official condition update.
`POST /api/trails/reports` accepts JSON
`{ "tenantId": "<uuid>", "trailId": "<uuid>", "text": "...", "observedAt": "2026-01-01T10:00:00Z" }`.
Text is required, trimmed on storage, and limited to 10,000 Unicode characters.
The observation timestamp is required in ISO 8601 UTC (`Z`), with at most
three fractional digits, and must not be in the future. PostgreSQL stores it
as a time-zone-aware UTC instant. A successful submission returns 201 and
`{ "status": "success", "id": "<uuid>" }`.

`GET /api/trails/reports?tenantId=<uuid>&trailId=<uuid>` returns
`{ "reports": [...] }`, newest observation first, including unreliable reports.
Each report includes `id`, `trailId`, `text`, `observedAt`, `createdAt`,
`unreliable`, and `authorId`. Signed-in authors are recorded; anonymous
authors have a null ID. Author IDs are returned only to organization members;
other readers receive null. Private and archived trails are accepted. There is
no report editing, deletion, image support, review, resolution, or linkage to
condition updates.

`PATCH /api/trails/reports/<id>` accepts
`{ "tenantId": "<uuid>", "unreliable": true }` to mark a report, or `false`
to restore it. This requires a signed-in member with
`trail_reports_mark_unreliable`; it does not change the report content.
Report responses use `Cache-Control: no-store`; malformed input returns 400,
missing authentication for PATCH returns 401, denied access returns 403,
an unavailable trail or report returns 404, non-JSON writes return 415, and
unexpected failures are logged and return 500.

## Public report permissions HTTP API

`GET` and `PUT /api/organizations/<id>/public-permissions/trail-reports`
require a signed-in member with `public_permissions_manage`. GET returns
`{ "permissions": { "create": true, "read": false } }`; PUT accepts the
same two booleans as its top-level body. An editor may enable a public
permission only when their own role holds its corresponding
`trail_reports_create` or `trail_reports_read` permission. Existing enabled
permissions may remain enabled even if the editor lacks them. The public
cannot receive reliability or configuration permissions. Responses use the
same status and cache conventions as report endpoints.

Each organization defaults to public creation enabled and public reading
disabled. Public permissions apply to anonymous visitors, non-members, and
members in addition to their own role permissions. The user-facing role
editor does not yet expose these new permissions; the roles HTTP API accepts
the new permission keys and the existing editor preserves them.

## Trail condition updates HTTP API

`/api/trails/condition-updates` uses the existing Better Auth session cookie.
Responses are JSON and use `Cache-Control: no-store`.

- `GET /api/trails/condition-updates?tenantId=<uuid>&trailId=<uuid>` returns
  `{ "trail": ..., "updates": [...] }` for an active trail when the caller
  has read access to trails, condition updates, statuses and condition tags.
  Each update contains `conditionTags` and
  is an effective snapshot ordered newest first; timestamps are ISO 8601
  strings. An empty history is `[]`.
- `POST /api/trails/condition-updates` requires `Content-Type: application/json`,
  the `trail_condition_updates_create` permission, and read access to trails,
  statuses and condition tags. For example:

  ```json
  {
    "tenantId": "9eb1a2b1-65a0-45da-a2f1-72a586d07016",
    "trailIds": ["2429c621-3973-4f20-bc49-d09d6135682a"],
    "statusId": null,
    "conditionTagOperation": "keep",
    "conditionTagIds": []
  }
  ```

  `statusId: null` retains the current status; an initial update needs a
  status. `conditionTagOperation` is `keep`, `add`, `remove`, or `replace`;
  `keep` requires no tag IDs, while `add` and `remove` require at least
  one. `replace` accepts an empty list to clear tags. A successful
  atomic publication returns HTTP 201 and `{ "status": "success", "count": N }`.

Both operations require authentication (401); non-members or callers lacking
the required permissions receive 403. Create, update and delete permissions
also grant read access to the corresponding resource. Malformed input returns 400, an unavailable
trail on GET returns 404, and a conflicting publication or missing initial
status returns 409. POST with a non-JSON content type returns 415. Error bodies
have a `status` identifying the reason (`invalid`, `unauthenticated`,
`forbidden`, `notFound`, `conflict`, `missingStatus`, `unsupportedMediaType`,
or `error` for an unexpected server failure). Effective updates cannot be
edited or deleted; corrections are published as new updates.

## Trail statuses and condition tags HTTP API

`/api/trails/statuses` and `/api/trails/condition-tags` expose the same operations.
They require a Better Auth session and return JSON with `Cache-Control: no-store`.

- `GET /api/trails/statuses?tenantId=<uuid>` lists all status options as
  `{ "options": [{ "id": "...", "en": "...", "fr": "..." }] }`.
  Translations may be null. `GET /api/trails/statuses/<id>?tenantId=<uuid>`
  returns `{ "option": ... }` or 404 when the option is not found.
- `POST /api/trails/statuses` accepts JSON such as
  `{ "tenantId": "<uuid>", "en": "Open", "fr": "Ouvert" }` and returns
  201 with `{ "status": "success", "id": "<uuid>" }`.
- `PUT /api/trails/statuses/<id>` accepts the same JSON body and updates both
  translations. `DELETE /api/trails/statuses/<id>?tenantId=<uuid>` deletes the
  option. Success returns 200 with `{ "status": "success" }`.

Replace `statuses` with `condition-tags` for condition tags.
Members with the corresponding read permission may read; writes require the
corresponding type's create, update, or delete permission. Names are trimmed,
limited to 120 characters per language, must not contain NUL characters, and
must include every language required by the organization. Send an empty string
for an optional translation. As in the dashboard, edits change labels
in historical updates and options referenced by updates or scheduled actions
cannot be deleted.

Unauthenticated requests return 401, non-members or callers lacking permission
return 403, malformed input returns 400, and missing or referenced options on
writes return 409. POST and PUT require JSON and return 415 for other content
types. Error bodies contain `status` (`unauthenticated`, `forbidden`, `invalid`,
`notFound`, `conflict`, `unsupportedMediaType`, or `error` for an unexpected
server failure).
The former top-level trail-status, trail-condition and trail-condition-report
URLs are removed; the old condition-update request fields are not accepted.

## Organizations and roles HTTP API

`/api/organizations` requires a Better Auth session and returns JSON with
`Cache-Control: no-store`.

- `GET /api/organizations` lists the caller's organizations.
- `POST /api/organizations` creates an organization from
  `{ "name": "My organization", "languages": ["en", "fr"] }` and returns 201.
- `GET /api/organizations/<id>` returns organization details and settings.
- `PUT /api/organizations/<id>` accepts `{ "languages": ["en"] }` and updates
  required languages for owner-only access.
- `POST /api/organizations/<id>/invitations` invites one or more email addresses.
  `{ "email": "a@example.com", "roleId": null }` is accepted; role selection
  requires the caller's role-assignment permission.
- `POST /api/organizations/<id>/invitations/<invitationId>` copies a reusable
  invitation URL. `DELETE` revokes it.
- `PUT /api/organizations/<id>/members/<userId>` accepts
  `{ "roleId": "<uuid>" }` or `{ "roleId": null }` to assign or remove a role.
  `DELETE` removes the member.
- `POST /api/organizations/<id>/roles` creates a custom role.
- `PUT /api/organizations/<id>/roles/<roleId>` updates a custom role.
- `DELETE /api/organizations/<id>/roles/<roleId>` deletes a custom role.

Role writes accept JSON with `{ "en": "Name", "fr": "Nom", "permissions": [...] }`.
Each permission string is one of the organization permission keys. Mutations use
the same service authorization checks as the dashboard.

## Trails and displays HTTP API

`/api/trails` requires a Better Auth session. `GET ?tenantId=<uuid>` lists active
trails, `POST` creates a trail, `GET /api/trails/<id>?tenantId=<uuid>` reads one,
`PUT /api/trails/<id>` updates it, and `DELETE /api/trails/<id>?tenantId=<uuid>`
archives it and descendants.

Both trail reads require `trails_read` (also implied by a trail write permission).
Unauthenticated callers receive 401; non-members and members without access
receive 403. An authorized empty collection returns 200 with `{ "trails": [] }`,
and an unavailable or archived trail returns 404 on an item read.
Trail names must not contain NUL characters; invalid create or update input
returns 400.

`/api/displays` exposes the same session and JSON conventions. `GET ?tenantId=<uuid>`
lists displays, `POST` creates a display, `GET /api/displays/<id>?tenantId=<uuid>`
reads one, `PUT /api/displays/<id>` updates it, and
`DELETE /api/displays/<id>?tenantId=<uuid>` deletes it.

Create and update bodies include organization and multilingual fields plus booleans
and, for displays, an array of active trail IDs. These endpoints return
`invalid`, `forbidden`, `conflict`, `unsupportedMediaType`, or `error` through
the shared JSON status conventions.

## User preferences and invitations HTTP API

`GET /api/user-preferences` and `PUT /api/user-preferences` require a Better
Auth session and expose the user's display language.

`GET /api/invitations?token=<token>` inspects a public invitation token.
`POST /api/invitations` requires a session and JSON
`{ "token": "<token>", "action": "accept" }` or
`{ "token": "<token>", "action": "decline" }`.

## Multilingual text

Use a reusable multilingual text value with an ID and a column for each
supported language. French and English are supported initially. Adding another
language requires a schema change.

Organizations choose their target languages during onboarding, and their fields are intended to
have translations in those languages. When an organization adds a target
language, existing values may temporarily lack that translation and must be
flagged for completion.

Trail statuses and condition tags reference multilingual values. Updating a value
changes the label everywhere that value is referenced, including in past
updates. Each option has its own multilingual value. Owners and members with
the relevant permissions can create, edit, and delete options; deleting an option referenced by an update or
scheduled update is prevented by its foreign-key constraint.

## Trails, condition updates and reports

- The domain distinguishes a `TrailConditionTag` (a predefined
  condition option) from a `TrailConditionUpdate` (an official publication of
  trail conditions). A `TrailReport` is an observation submitted by
  anyone, including members of the public and staff; it may inform an official
  update but is not itself one. The current dashboard still uses its existing report wording
  for official updates.
- A trail belongs to an organization and has geographic data representing a
  3D path and metadata, such as difficulty, surface, and whether dogs are
  allowed. Geographic paths and surface are not implemented yet.
- Trails have a tenant-local optional parent, a multilingual name, difficulty
  (`easy`, `moderate`, `hard`, `very_hard`, or `extreme`), and dog and bike
  permissions. Their hierarchy cannot contain cycles.
- Owners and members with the relevant permissions can create and edit trails and permanently archive a trail
  and all of its descendants. Archiving retains trail data and history;
  archived trails cannot be edited, selected as parents, restored, or made
  publicly accessible. Active trails are visible to members with trail read access.
- A trail has a public visibility setting, managed independently of scheduled
  condition updates. Updates are accessible publicly only when their trail is public.
- An official condition update contains exactly one main status and zero or
  more predefined condition tags, such as muddy, dry, or snowbound. Each
  organization defines its own statuses and condition tags.
- A newly created trail has no condition update. Its first effective update
  must set a status.

## Scheduled condition updates

The model represents condition updates as scheduled actions with an effective
time. An immediate update is effective at the time it is created. The first
release supports immediate updates only; future scheduling, editing and
cancellation are deferred.

One update can combine changes that take effect together:

- Set the status, overriding the existing status.
- Add or remove specific condition tags.
- Reset all tags, optionally adding tags in the same update to replace
  the previous set.

Partial changes apply to the state at the update's effective time, rather than
to a copy of the state captured when the update was scheduled.

Updates with the same effective time are ordered by creation sequence; later
updates win. An update that both adds and removes the same tag is rejected.

## Database representation and implementation status

The schema stores target languages on organizations, defaulting to English and
French; each organization can select a nonempty subset of those languages.
Multilingual values belong to a tenant, and status and trail-condition references
are constrained to that same tenant. The database permits missing translations
so adding a language does not invalidate existing values.

The schema stores trail statuses in `trail_statuses`, condition tags in
`trail_condition_tags`, official snapshots in `trail_condition_updates`, and
their tags in `trail_condition_update_tags`. A `scheduled_actions` row
can include a status change and a reset, and its
`scheduled_action_tags` rows contain the additions and removals. A
tag can occur only once per update. Updates require a status and are linked
to an action for the same tenant and trail. Trail visibility is mandatory and
has no database default.

The organization, membership, role, multilingual text, trail, status, and
condition-tag tables are deployed by the development schema baseline. Owners and members with the
relevant permissions can manage organization-specific trail statuses and condition tags in the Trails module; all
organization members with the corresponding read permission can view them.
Names require translations for the
organization's target languages, and edits update historical update labels.
Organization members can view their organization and membership list. Owners
manage required languages and can grant custom roles separate `members_manage`,
`roles_manage` and `roles_assign` permissions. Member managers can invite and
remove non-owners and revoke pending or expired invitations; selecting a role for an invitation also requires `roles_assign`.
An invitation cannot be created for an address that already belongs to that
organization, and a batch containing one is rejected without creating any
invitations.
Invitations record creation and revocation timestamps; pre-upgrade creation
dates are unknown. Links are shared manually, not sent by email.
Role managers can create, edit and delete custom roles. Any saved role must
contain only permissions the acting user already has. An actor cannot add
or remove permissions from a custom role assigned to themselves, or assign
themselves a role that grants permissions they do not already hold. Owners and members with
`roles_assign` can assign a custom role to a non-owner member only if all its
permissions are held by the actor, or remove that member's role. They may also
remove or reduce their own role, but cannot increase their permissions through
that assignment; each member has at most one role. The last owner cannot be
removed or downgraded. This permission does not grant authority over another
owner, invitations, membership removal, or custom role definitions. Custom
roles store separate read, create, update and delete permissions for trails,
condition updates, trail statuses, condition tags and displays, plus the distinct member management, role management
and role assignment permissions. The protected owner has full access. New
organizations also have editable, deletable Administrator and Staff custom
roles: Administrator starts with all current permissions; Staff starts with
all trail, condition-update, trail-status, condition-tag and display permissions, but
not member or role management. These roles are not assigned automatically.
Owner assignments remain tenant-local, but their system-defined
name and permissions are the same in every organization. Owner names are
provided for every supported application language, not stored as editable
tenant translations. The Roles page lists the owner and custom roles alongside
an editor for the selected role; the owner and its permissions are read-only.
New roles can be added from the list. A database trigger keeps owner permission columns enabled; actual
authorization also explicitly grants owners all recognized permissions.
Role creation, role edits, assignments and role-bearing invitations are checked
against the actor's current permissions in both the application and database
policies. Editing or assigning one's own role is not otherwise prohibited yet;
the separate self-modification restrictions are deferred. When adding a
permission, update the owner trigger, authorization function, permission list
and their tests together. Create, update and delete permissions also grant read
access to the same resource; read may be granted by itself. Trail-status
permissions are `trail_statuses_read`, `trail_statuses_create`,
`trail_statuses_update`, and `trail_statuses_delete`, enforced by both the
application and database row-level policies. Trail-condition permissions are
`trail_condition_tags_read`, `trail_condition_tags_create`, `trail_condition_tags_update`, and
`trail_condition_tags_delete`, enforced in the same way. Role deletion is blocked while assigned to a member or pending
invitation. Update creation permissions are enforced by the update write path;
update and delete permissions are reserved for future scheduled updates.
The remaining domain schema provides data structures, not complete application
behavior:

- Scheduling, processing future updates, edits and cancellations are not
  implemented. Immediate updates create an applied action and a complete
  condition snapshot in one transaction. Each update requires a status,
  including a trail's first update. Updates cannot be edited or deleted after
  publication; a new update replaces the current condition snapshot while
  preserving prior updates for organization members. A bulk update validates
  all selected trails and publishes one update per trail in a single transaction,
  or publishes none. Staff can keep or set the status and keep, add, remove, or
  replace labels; unchanged values come from each trail's current update. A
  submission that keeps both status and labels confirms the current conditions,
  creating a new snapshot and refreshing its effective time. A status is
  required if any selected trail has no previous update. The applied
  action stores a full reset-and-add snapshot of the resulting labels rather
  than the partial operation submitted by staff.
- Trail names must have nonblank translations for all currently required
  organization languages when saved. Names missing a newly required translation
  are flagged in the list and may be completed by editing the trail. Names
  are limited to 120 characters per language and are owned by one trail.
- Public access is available at `/trails/<trail-id>` for active public trails.
  It exposes only the latest update and its condition labels; archived and
  private trails are not exposed. Update creation requires the `trail_condition_updates_create`
  permission. Update/delete permissions remain reserved for future scheduled
  updates. 3D path validation is not implemented.
- Creation sequence is stored for ordering. Immediate updates are applied
  synchronously; no worker currently applies future updates.
- Audit capture covers trails, trail names, trail statuses, condition tags,
  condition updates, and scheduled actions, in addition to user and organization
  records. See [auditing](./auditing.md).

The development schema baseline deploys
the trail, multilingual, scheduling, and report tables. Geographic data is
nullable until path management is implemented. Effective and audit timestamps
use PostgreSQL `timestamp with time zone` values, which represent UTC instants;
trail-condition-report times are formatted in the viewing browser's local timezone.

## Displays

A display is a named, organization-owned configuration for presenting trail
information: an ordered list of the organization's trails plus flags choosing
which information is shown. No field is assumed; each display explicitly sets
`show_status`, `show_comments`, `show_description` (the report description),
`show_last_updated`, `show_difficulty`, `show_dogs_allowed`, and
`show_bikes_allowed`, none of which has a database default (the create form
pre-selects status and last updated). The trail name is always shown. The name is a
multilingual text (`name_id`, as for trails) because it is publicly visible: it is
required in each of the organization's required languages and limited to 120
characters per language. Names are not required to be unique. A display lists trails through `display_trails` (tenant, display,
trail, zero-based `position`); a trail appears at most once per display. Deleting
a display removes its trail list and name. Position uniqueness is not enforced by the
database; saving rewrites positions consecutively. Archived trails are retained
in `display_trails` but hidden from displays, and are dropped on the next save.

Each display has a permanent `public_id`: 16 lowercase hexadecimal characters
generated by the database, globally unique, and immutable (enforced by a
trigger). It is a short identifier used in `/displays/<public_id>`, not an
access credential. `is_public` controls whether anyone with the link may view
the display; it defaults to true to preserve existing public-display behavior.
Internal displays require a signed-in organization member with effective
`displays_read` access. Create, update and delete display permissions also
grant `displays_read`.

Staff manage displays in the Displays module of the dashboard: add, edit
(name, shown information, visibility, trail selection and order) and delete.
Members with effective `displays_read` can view display configuration. Custom
roles have separate `displays_read`, `displays_create`, `displays_update` and
`displays_delete` permissions (the protected owner has all), editable in
Organization > Roles. Creating or updating a display also requires
`trails_read` to safely load and replace its trail list. Changing a display's trail list requires
`displays_update` (or `displays_create` when inserting). Display and trail-list
changes are audited as `displays` and `display_trails` (entity ID of the latter:
`tenant_id:display_id:trail_id`). The development schema baseline deploys this.

The page at `/displays/<public_id>` renders a table with one row per
trail, in display order, and a column for the trail name plus each enabled
information flag (status, condition labels, report description, last updated,
difficulty, dogs allowed, bikes allowed). It uses each trail's current condition
report, as on the public trail page. The language is chosen with the `lang`
query parameter (`?lang=fr` or `?lang=en`); without a valid value it falls back
to the visitor's Accept-Language header (English or French, English by default).
The display name and every label use that language, falling back to the other
language when a translation is missing. Only active public trails are listed.
Public displays are available to anyone with the link; internal displays use
the same short ID but require a signed-in organization member with read access.
The database function `get_public_display(public_id)` (security definer,
executable by anyone) exposes public displays or an internal display to an
authorized member. Unknown or unauthorized IDs return 404.

## Open design questions

The following details are not yet agreed:

- How multilingual values are shared between otherwise unrelated entities and
  how their ownership and lifecycle are managed.
- How missing translations for other entity types are displayed while they are
  being completed.
- The storage format and validation rules for geographic data and metadata.

Organization access uses a protected owner and organization-defined roles; see
[authentication](./authentication.md).