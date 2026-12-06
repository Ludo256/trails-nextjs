# Data model

This document records the agreed target domain model and notes which behaviors
are not yet implemented. Verify the implementation against the schema and tests.

## Purpose and tenancy

The application helps organizations that maintain and operate trail networks
communicate trail conditions to the public. Each organization is a tenant with
its own trails, staff, statuses, and comment labels. Only staff may update trail
conditions; anyone may access information exposed publicly.

## Multilingual text

Use a reusable multilingual text value with an ID and a column for each
supported language. French and English are supported initially. Adding another
language requires a schema change.

Organizations choose their target languages, and their fields are intended to
have translations in those languages. When an organization adds a target
language, existing values may temporarily lack that translation and must be
flagged for completion.

Statuses and comment labels reference multilingual values. Updating a value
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
  and zero or more predefined comment labels, such as muddy, dry, or
  snowbound. Each organization defines its own statuses and comment labels.
- A newly created trail has no report. Its first effective update must set a
  status before a report can exist.

## Scheduled condition updates

Every condition update is scheduled for an effective time. An immediate update
is scheduled for the current time. Staff can edit or cancel future updates.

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
Multilingual values belong to a tenant, and status and comment-label references
are constrained to that same tenant. The database permits missing translations
so adding a language does not invalidate existing values.

The current schema calls comment labels `conditions`. A `scheduled_actions` row
can include a status change and a reset, and its
`scheduled_action_conditions` rows contain the additions and removals. A
comment can occur only once per update. Reports require a status and are linked
to an action for the same tenant and trail. Trail visibility is mandatory and
has no database default.

The organization, membership, role, multilingual text, trail, status, and
comment-label tables are deployed by migrations. Owners and members with the
relevant permissions can manage organization-specific statuses and comment labels in Organization; all
organization members can view them. Names require translations for the
organization's target languages, and edits update historical report labels.
Organization members can view their organization and membership list. Owners
manage members, required languages and multilingual custom roles, and assign
at most one role to each non-owner member. Custom roles store separate create,
update and delete permissions for trails, Conditions Reports, statuses and
comment labels. The protected owner has full access; new organizations have no
custom roles. Role deletion is blocked while assigned to a member or pending
invitation. Report permissions are stored for future report write paths.
The remaining domain schema provides data structures, not complete application
behavior:

- Scheduling and processing updates, edits and cancellations, and enforcing the
  first effective update's status are not implemented.
- Trail names must have nonblank translations for all currently required
  organization languages when saved. Names missing a newly required translation
  are flagged in the list and may be completed by editing the trail. Names
  are limited to 120 characters per language and are owned by one trail.
- Public access to visible trails and their reports, report authorization, and
  3D path validation are not implemented. The saved visibility setting does
  not itself expose a trail. Future public access must exclude archived trails.
- Creation sequence is stored for ordering; no worker currently applies updates.
- Audit capture covers trails, trail names, report statuses, and comment
  labels, in addition to user and organization records. Report write paths are
  not implemented. See
  [auditing](./auditing.md).

The trail and report-options migrations create the trail, multilingual,
status, and comment-label tables. Scheduling and report tables are not yet
deployed. Geographic data is nullable until path management is implemented.

## Open design questions

The following details are not yet agreed:

- How multilingual values are shared between otherwise unrelated entities and
  how their ownership and lifecycle are managed.
- How missing translations for other entity types are displayed while they are
  being completed.
- Whether historical reports are publicly accessible.
- The storage format and validation rules for geographic data and metadata.
- The handling of changes that would leave a trail's first effective update
  without a status.

Organization access uses a protected owner and organization-defined roles; see
[authentication](./authentication.md). Report endpoints still need to enforce
those permissions when implemented.