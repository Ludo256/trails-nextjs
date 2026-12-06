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
reports.

## Trails and reports

- A trail belongs to an organization and has geographic data representing a
  3D path and metadata, such as difficulty, surface, and whether dogs are
  allowed.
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

The organization, membership, and role tables are deployed by migrations.
Organization members can view their organization and membership list, owners
and admins can invite and remove members according to their roles, and owners
can change required languages. Users create an organization or accept an
invitation after sign-up; the organization creator becomes its owner.
The remaining domain schema provides data structures, not complete application
behavior:

- Scheduling and processing updates, edits and cancellations, and enforcing the
  first effective update's status are not implemented.
- Staff authorization and public access to visible trails and their reports
  are not implemented. Existing tenant row-level security is membership-based;
  it does not grant anonymous access or enforce staff-only writes.
- Required-translation validation, identifying incomplete values, and 3D path
  validation are not implemented.
- Creation sequence is stored for ordering; no worker currently applies updates.
- Audit capture covers user records, organization records, memberships, and
  user roles, not the unimplemented trail and report write paths. See
  [auditing](./auditing.md).

The forward migration to this model requires existing trails, statuses, and
conditions to be empty. It stops before modifying the schema if any exist;
it is intended for a clean development database, not for migrating existing
trail data.

## Open design questions

The following details are not yet agreed:

- How multilingual values are shared between otherwise unrelated entities and
  how their ownership and lifecycle are managed.
- How missing translations are displayed while they are being completed.
- Whether historical reports are publicly accessible.
- The storage format and validation rules for geographic data and metadata.
- The handling of changes that would leave a trail's first effective update
  without a status.

Organization access uses owner, admin, and staff roles; see
[authentication](./authentication.md). Report endpoints still need to enforce
those permissions when implemented.