# Authentication and organization access

The backend uses Better Auth email/password sessions. Set `BETTER_AUTH_URL` to
the public backend URL and `BETTER_AUTH_SECRET` to a unique random secret of
at least 32 characters (for example, generate one with `openssl rand -base64
32`). Use HTTPS in production. Run `npm run db:migrate` before starting the
application. The database account must not have `BYPASSRLS` or superuser
privileges.

The authentication endpoints are mounted under `/api/auth`, including Better
Auth's email sign-up, sign-in, sign-out and session endpoints. Sign-in does not
require email verification. Password reset and email delivery are not
configured. Organization mutation requests using browser cookies must originate
from the `BETTER_AUTH_URL` origin; cross-origin frontend access is not
configured.

## Organizations and roles

- `POST /organizations` with `{ "name": "..." }` creates an organization and
  makes its creator the sole owner.
- `GET /organizations/:tenantId/members` lists members for an owner or admin.
- `POST /organizations/:tenantId/invitations` with an email and role (`admin`
  or `staff`) returns a shareable URL and expiry. Only an owner or admin may
  invite. There is no email delivery: the inviter must share the link securely.
  The link contains a secret, expires after 48 hours, and is usable once.
  The recipient must sign up or sign in with the invited email address before
  accepting it. Email addresses are not independently verified, so possession
  of the link is the proof required to accept the invitation; do not share it
  through public channels.
- `PATCH /organizations/:tenantId/members/:userId` changes an admin or staff
  member's role using `{ "role": "admin" }` or `{ "role": "staff" }`.
- `DELETE /organizations/:tenantId/members/:userId` removes an admin or staff
  member. Owners cannot be removed or demoted.
- `POST /organizations/:tenantId/transfer-ownership` with
  `{ "userId": "..." }` transfers ownership to an existing member. Only the
  owner can do this; the previous owner becomes an admin.

All three roles can update reports. Report endpoints do not exist yet; when
adding them, use `OrganizationsService.withReportAccess` to perform the
authorization check and report write within the same tenant transaction. Do
not rely on tenant membership alone as a report authorization check.

The role migration does not guess an owner for existing organizations. Before
applying it, an operator must assign the `owner`, `admin`, and `staff` role
records for each existing organization, exactly one owner, and exactly one
role per member. The migration fails rather than silently changing ownership
or discarding existing role assignments.

Set `TEST_DATABASE_URL` to a disposable PostgreSQL database owned by a
non-superuser without `BYPASSRLS` to run the database integration tests. They
create and remove isolated schemas.
