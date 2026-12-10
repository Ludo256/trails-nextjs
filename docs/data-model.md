# Data model

This document records the agreed target domain model and notes which behaviors
are not yet implemented. Verify the implementation against the schema and tests.

## Purpose and tenancy

The application helps organizations that maintain and operate trail networks
communicate trail conditions to the public. Each organization is a tenant with
its own trails, staff, trail statuses, and trail conditions. Only staff may update trail
conditions; anyone may access information exposed publicly.

## Multilingual text

Use a reusable multilingual text value with an ID and a column for each
supported language. French and English are supported initially. Adding another
language requires a schema change.

Organizations choose their target languages, and their fields are intended to
have translations in those languages. When an organization adds a target
language, existing values may temporarily lack that translation and must be
flagged for completion.

Trail statuses and trail conditions reference multilingual values. Updating a value
changes the label everywhere that value is referenced, including in past
reports. Each option has its own multilingual value. Owners and members with
the relevant permissions can create, edit, and delete options; deleting an option referenced by a report or
scheduled update is prevented by its foreign-key constraint.

## Trails and reports

- A trail belongs to an organization and has geographic data representing a
  3D path and metadata, such as difficulty, surface, and whether dogs are
  allowed. Geographic paths and surface are not implemented yet.
- Trails have a tenant-local optional parent, a multilingual name, difficulty
  (`easy`, `moderate`, `hard`, `very_hard`, or `extreme`), and dog and bike
  permissions. Their hierarchy cannot contain cycles.
- Owners and members with the relevant permissions can create and edit trails and permanently archive a trail
  and all of its descendants. Archiving retains trail data and history;
  archived trails cannot be edited, selected as parents, restored, or made
  publicly accessible. Active trails are visible to organization members.
- A trail has a public visibility setting, managed independently of scheduled
  condition updates. Reports do not have their own public visibility setting.
  Reports are accessible to the public only when their trail is public.
- A report describes a trail's conditions and contains exactly one main status
  and zero or more predefined trail conditions, such as muddy, dry, or
  snowbound. Each organization defines its own trail statuses and trail conditions.
- A newly created trail has no report. Its first effective update must set a
  status before a report can exist.

## Scheduled condition updates

The model represents condition updates as scheduled actions with an effective
time. An immediate update is effective at the time it is created. The first
release supports immediate updates only; future scheduling, editing and
cancellation are deferred.

One update can combine changes that take effect together:

- Set the status, overriding the existing status.
- Add or remove specific comments.
- Reset all comments, optionally adding comments in the same update to replace
  the previous set.

Partial changes apply to the state at the update's effective time, rather than
to a copy of the state captured when the update was scheduled.

Updates with the same effective time are ordered by creation sequence; later
updates win. An update that both adds and removes the same comment is rejected.

## Database representation and implementation status

The schema stores target languages on organizations, defaulting to English and
French; each organization can select a nonempty subset of those languages.
Multilingual values belong to a tenant, and status and trail-condition references
are constrained to that same tenant. The database permits missing translations
so adding a language does not invalidate existing values.

The schema stores trail statuses in `trail_statuses` and trail conditions in
`trail_conditions`. A `scheduled_actions` row
can include a status change and a reset, and its
`scheduled_action_conditions` rows contain the additions and removals. A
comment can occur only once per update. Reports require a status and are linked
to an action for the same tenant and trail. Trail visibility is mandatory and
has no database default.

The organization, membership, role, multilingual text, trail, status, and
trail-condition tables are deployed by the development schema baseline. Owners and members with the
relevant permissions can manage organization-specific trail statuses and trail conditions in Organization; all
organization members can view them. Names require translations for the
organization's target languages, and edits update historical report labels.
Organization members can view their organization and membership list. Owners
manage members, required languages and multilingual custom roles, and assign
at most one role to each non-owner member. Custom roles store separate create,
update and delete permissions for trails, Conditions Reports, trail statuses,
trail conditions and displays. The protected owner has full access; new organizations have no
custom roles. Trail-status permissions are `trail_statuses_create`,
`trail_statuses_update`, and `trail_statuses_delete`, enforced by both the
application and database row-level policies. Trail-condition permissions are
`trail_conditions_create`, `trail_conditions_update`, and
`trail_conditions_delete`, enforced in the same way. Role deletion is blocked while assigned to a member or pending
invitation. Report creation permissions are enforced by the report write path;
update and delete permissions are reserved for future scheduled updates.
The remaining domain schema provides data structures, not complete application
behavior:

- Scheduling, processing future updates, edits and cancellations are not
  implemented. Immediate reports create an applied action and a complete
  condition snapshot in one transaction. Each report requires a status,
  including a trail's first report. Reports cannot be edited or deleted after
  publication; a new report replaces the current condition snapshot while
  preserving prior reports for organization members. A bulk update validates
  all selected trails and publishes one report per trail in a single transaction,
  or publishes none. Staff can keep or set the status and keep, add, remove, or
  replace labels; unchanged values come from each trail's current report. A
  submission that keeps both status and labels confirms the current conditions,
  creating a new snapshot and refreshing its effective time. A status is
  required if any selected trail has no previous report. The applied
  action stores a full reset-and-add snapshot of the resulting labels rather
  than the partial operation submitted by staff.
- Trail names must have nonblank translations for all currently required
  organization languages when saved. Names missing a newly required translation
  are flagged in the list and may be completed by editing the trail. Names
  are limited to 120 characters per language and are owned by one trail.
- Public access is available at `/trails/<trail-id>` for active public trails.
  It exposes only the latest report and its condition labels; archived and
  private trails are not exposed. Report creation requires the `reports_create`
  permission. Update/delete permissions remain reserved for future scheduled
  updates. 3D path validation is not implemented.
- Creation sequence is stored for ordering. Immediate reports are applied
  synchronously; no worker currently applies future updates.
- Audit capture covers trails, trail names, trail statuses, trail conditions,
  reports, and scheduled actions, in addition to user and organization
  records. See [auditing](./auditing.md).

The development schema baseline deploys
the trail, multilingual, scheduling, and report tables. Geographic data is
nullable until path management is implemented. Effective and audit timestamps
use PostgreSQL `timestamp with time zone` values, which represent UTC instants;
condition-report times are formatted in the viewing browser's local timezone.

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
trigger). It is the display's public address, `/displays/<public_id>`.

Staff manage displays in the Displays module of the dashboard: add, edit
(name, shown information, trail selection and order) and delete. Organization
members can view displays. Custom roles have separate `displays_create`,
`displays_update` and `displays_delete` permissions (the protected owner has
all), editable in Organization > Roles. Changing a display's trail list requires
`displays_update` (or `displays_create` when inserting). Display and trail-list
changes are audited as `displays` and `display_trails` (entity ID of the latter:
`tenant_id:display_id:trail_id`). The development schema baseline deploys this.

The public page at `/displays/<public_id>` renders a table with one row per
trail, in display order, and a column for the trail name plus each enabled
information flag (status, condition labels, report description, last updated,
difficulty, dogs allowed, bikes allowed). It uses each trail's current condition
report, as on the public trail page. The language is chosen with the `lang`
query parameter (`?lang=fr` or `?lang=en`); without a valid value it falls back
to the visitor's Accept-Language header (English or French, English by default).
The display name and every label use that language, falling back to the other
language when a translation is missing. Only active public trails are listed; the
database function `get_public_display(public_id)` (security definer, executable
by anyone) exposes only this data. Unknown public IDs return 404.

## Open design questions

The following details are not yet agreed:

- How multilingual values are shared between otherwise unrelated entities and
  how their ownership and lifecycle are managed.
- How missing translations for other entity types are displayed while they are
  being completed.
- The storage format and validation rules for geographic data and metadata.

Organization access uses a protected owner and organization-defined roles; see
[authentication](./authentication.md).