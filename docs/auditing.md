# Auditing

The database has separate append-only `data_audit_events` and
`authentication_audit_events` tables. There is no in-app viewer or automatic
retention limit. These tables contain personal and potentially sensitive
information; restrict database and backup access to authorized operators.
PostgreSQL triggers reject updates, deletes, and truncation, but a database
owner or administrator can disable those triggers. This is not a tamper-proof
or independently replicated security log.

## Data changes

The currently implemented application data is the Better Auth user record and
the user's display-language preference. Database triggers record user creation,
actual field changes, and deletion in the same transaction as the write. User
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

Organization, trail, report, and scheduling mutations are not implemented yet
and their schema is not deployed by the current migrations. Their eventual
implementation must add transactional audit capture, set the verified actor
and tenant context, and define safe reconstructable per-field changes before
those write paths are exposed. The existing user trigger does not
automatically audit other tables. Access control and tenant isolation for
future audit readers must also be designed before exposing a viewer.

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

After `pnpm build`, run the integration test with
`TEST_DATABASE_URL=<connection string> node --test tests/audit.integration.mjs`.
It creates and drops a uniquely named temporary PostgreSQL schema, so the
database role needs schema creation privileges. Use a disposable test database.
