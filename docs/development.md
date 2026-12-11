# Testing

Vitest uses Node.js 24.15 or later in the Node.js 24 release line. Run:

- `pnpm test` for all Vitest tests, once.
- `pnpm test:watch` to rerun tests as files change.
- `pnpm test:unit`, `pnpm test:database`, `pnpm test:integration`,
  `pnpm test:api`, or `pnpm test:e2e` to run one project.

The commands succeed when no Vitest tests exist yet. Unit tests use the
`*.test.*` or `*.spec.*` naming convention and run in jsdom with React Testing
Library, automatic cleanup, and jest-dom matchers. Database tests use
`*.database.test.*` or `*.database.spec.*`; integration tests use
`*.integration.test.*` or `*.integration.spec.*`; API tests use
`*.api.test.*` or `*.api.spec.*`; and E2E tests use `*.e2e.test.*` or
`*.e2e.spec.*`. These four projects run in Node. Tests may be
colocated with source files or placed under `tests/`; TypeScript path aliases
such as `@/` are supported. Import test functions from `vitest`.

Domain schema files and tests are organized into `trails`, `displays`,
`trail-reports`, and `access-points` module folders under `src/db/schema/`
and `tests/`. Trail metadata lives with trails; conditions, statuses, and
scheduled actions live with trail reports. The access-points folders are
placeholders for future work. Shared schema remains at the schema root, and
`src/db/schema.ts` exports the complete schema for application and Drizzle use.

Database and integration tests must explicitly configure and isolate external
services. The package test scripts load the root `.env.test` file if present;
variables already set in the process take precedence for application settings.
The file is Git-ignored. Set its `DATABASE_URL` to a disposable test database,
never a development, shared, or production database. Database tests read that
value directly from `.env.test`, rather than inheriting `DATABASE_URL` from the
process, to avoid accidentally connecting to a development database. For CI
or an explicit override, set `TEST_DATABASE_URL` in the process environment;
it takes precedence over the file. Vitest does not provision the database.
The trail-status and trail-condition database and integration tests create and
drop isolated schemas and PostgreSQL roles, so the test database user needs
schema and role creation privileges.
They skip locally without the URL, but fail in CI if it is missing. Vitest
replaces the Next.js `server-only` marker with a test-only stub; this does not
change the application runtime.

The trail-report API tests start a separate Next.js development server from the
project directory. They use real HTTP requests and Better Auth sessions, with a
temporary schema and restricted PostgreSQL role in the test database. The
database URL follows the `.env.test` / `TEST_DATABASE_URL` rules above; the user
needs schema and role creation privileges. The server uses `BETTER_AUTH_SECRET`
from the test environment and selects a temporary port, overriding
`BETTER_AUTH_URL` to match it. Next.js requires `NODE_ENV=development` for
`next dev`, even if the test environment specifies `NODE_ENV=test`.

The test server uses separate build output under `.next/api-tests/`, which is
removed on normal completion. Next.js also rewrites the shared generated
`next-env.d.ts`; the test restores its previous contents if they have not
changed again. API test runs use `.next/api-tests/.lock` to avoid concurrently
overwriting that file. Avoid editing it while tests run. Output, generated-file
changes, or the lock directory can remain after a forced interruption; remove a
stale lock only after confirming no API test run is active. These tests skip
locally without a test database URL and fail in CI if it is missing. They test
development-server behavior, not a production build.

The E2E project provides test discovery and a Node runner; it does not install
a browser or automation framework. Tests needing these must explicitly set them
up and isolate them, including using a disposable database for any writes. A
passing empty project does not mean E2E coverage exists.

The legacy `tests/legacy/*.integration.mjs` files and
`tests/displays/displays.integration.mjs` use Node's test runner, not Vitest,
and are not included in the Vitest commands. They are retained for replacement
and may no longer work with the current application; four of them depend on
the removed `scripts/database-schema.mjs` helper. See
[authentication.md](./authentication.md) for the reset test. Next.js recommends
end-to-end testing for async Server Components, which Vitest does not currently
support.

## Toast notifications

Client components can call `useToast` from `app/components/toast` to show
transient feedback. The root layout supplies the provider; messages must be
localized by the caller.

```tsx
import { useToast } from "@/app/components/toast";

// Inside a Client Component:
const showToast = useToast();
showToast({ type: "success", message: "Item saved" });
showToast({ type: "warning", message: "Monthly limit reached" });
showToast({ type: "error", message: "Couldn't download" });
```

Success messages disappear after five seconds, with the timer paused while
hovered or focused. Warnings and errors remain until dismissed. Toasts are
client-side feedback, not durable notifications; they do not survive a full
page reload. Member role assignment uses toasts for save results; other form
feedback remains in place unless a workflow explicitly uses this API. Native
modal dialogs appear above the toast viewport; keep feedback for an open dialog
within that dialog.
