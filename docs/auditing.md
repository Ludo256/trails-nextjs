# Auditing

The database has separate append-only `data_audit_events` and
`authentication_audit_events` tables. There is no in-app viewer or automatic
retention limit. These tables contain personal and potentially sensitive
information; restrict database and backup access to authorized operators.
PostgreSQL triggers reject updates, deletes, and truncation, but a database
owner or administrator can disable those triggers. This is not a tamper-proof
or independently replicated security log.

## Data changes

Database triggers record user, organization, membership, role, user-role, and
invitation creation, actual field changes, and deletion in the same transaction
as the write. User
preferences are recorded with `entity_type` `user_preferences`; user-record
events use `user`. `entity_id` identifies the record, `operation` is `create`,
`update`, or `delete`, and `changes` is an object keyed by database column
name:

- Creation records each field as `{"after": value}`.
- Updates include only changed fields, as `{"before": value, "after": value}`.
- Deletion records each field as `{"before": value}`.

JSON `null` is a value, distinct from an absent `before` or `after` key.
Events for an entity can be replayed in `id` order. IDs may have gaps after
rollbacks; timestamps are recorded when the event is inserted, not when its
transaction commits. Existing users are not backfilled, so their initial state
and earlier changes cannot be reconstructed from this log. Password hashes,
tokens, sessions, and verification secrets are deliberately excluded.

The authentication route sets transaction-local `app.user_id` from the
verified session. Self-registration without a session attributes the creation
to the new user. A user change made outside this route must set
`app.user_id` in the same transaction; otherwise the actor is recorded as
unknown (`NULL`), rather than guessed. Actor IDs are retained even if the user
is deleted. Display-language changes use an authenticated server action that
sets this verified actor context in the same transaction. Database-originated
changes do not imply that the database caller is the affected user.

Organization changes use `entity_type` values `organizations`,
`organization_memberships`, `roles`, `user_roles`, and `invitations`.
Organization, role, and invitation entity IDs are their UUIDs; membership and
user-role entity IDs combine the tenant UUID and user ID with a colon. Changes
include relevant record fields, including tenant and role IDs. Invitation
tokens and token hashes are excluded. Organization mutations set the verified
actor in the same transaction; invitation acceptance is attributed to the
recipient. Changes made directly by an operator without actor context have an
unknown actor.

Trail, multilingual-text, trail-status, and condition-tag changes use `entity_type`
values `trails`, `multilingual_texts`, `trail_statuses`, and `trail_condition_tags`, with the
row UUID as `entity_id`. Their per-field changes are recorded transactionally,
including archiving each descendant. Trail and trail-option mutations set
verified actor and tenant context in the same transaction.

Condition update and scheduling mutations use `entity_type` values `trail_condition_updates`,
`scheduled_actions`, `trail_condition_update_tags`, and `scheduled_action_tags`.
Rows with a single UUID use that UUID as `entity_id`; condition join rows use
`tenant_id:condition_update_id:condition_tag_id` or `tenant_id:action_id:condition_tag_id`.
Creation, update, and deletion are captured transactionally using
reconstructable per-field changes. Condition update writes set verified actor and tenant
context in the same transaction. A bulk condition update creates separate audit
events for each trail's update, action, and tag rows; all commit or roll
back together. Confirming unchanged conditions is recorded in the same way as
an update, including the actor and time; the stored snapshot does not separately
identify the submitted operation as a confirmation. Access control and tenant isolation for future
audit readers must be designed before exposing a viewer.

Trail observations and public report permission changes are audited as
`trail_reports` and `trail_report_public_permissions`, using their UUID as
the entity ID. Report creation records the submitted text, author ID (if
signed in), and observation time; reliability changes record the prior and
new flag. Anonymous submissions have no actor ID. These audit records contain
potentially sensitive user-submitted text and must be access-controlled.

## Authentication events

The HTTP authentication route records success and failure for email sign-up,
sign-in, sign-out, password changes and verification, password reset requests
and resets, and session revocations. Social sign-in attempts are also recorded,
although no social provider is configured. Events record an outcome, status,
timestamp, and verified user ID when available; the attempted email is recorded
for bounded JSON email sign-in and sign-up requests. Failed attempts can have
an unknown actor. User agent and attempted email are untrusted client input.
Passwords, hashes, cookies, session tokens, and request bodies are not stored.
Events are not generated for reads or for authentication API calls made
directly on the server outside the HTTP route.

Successful HTTP auth operations and their events commit together; failed HTTP
responses are rolled back before their failure event is written separately.
If the database cannot write an event, the request fails and an error is logged.
Failures before the application receives a request, or during a database
outage, cannot be guaranteed to be recorded. Better Auth's sign-out endpoint
can return success even when there was no active session; the event reports
the endpoint outcome rather than proving a session was revoked.

IP addresses and country are omitted by default. To enable them, configure
`AUDIT_CLIENT_IP_HEADER` and/or `AUDIT_COUNTRY_HEADER` with the names of
headers that a **trusted proxy overwrites** on every request. Never trust
client-supplied forwarding or location headers: they can be forged. Only a
single valid IPv4/IPv6 address and a two-letter country code are accepted;
forwarded address lists are not parsed. Country is supplied by the proxy, not
determined by the app. No external geolocation service is contacted.

## Verification

The legacy audit integration test is retained in
`tests/legacy/audit.integration.mjs` for replacement. It cannot run as-is
because it depends on the removed `scripts/database-schema.mjs` helper.
