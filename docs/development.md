# Testing

Vitest uses Node.js 24.15 or later in the Node.js 24 release line. Run:

- `pnpm test` for all Vitest tests, once.
- `pnpm test:watch` to rerun tests as files change.
- `pnpm test:unit`, `pnpm test:database`, or `pnpm test:integration` to run one project.

The commands succeed when no Vitest tests exist yet. Unit tests use the
`*.test.*` or `*.spec.*` naming convention and run in jsdom with React Testing
Library, automatic cleanup, and jest-dom matchers. Database tests use
`*.database.test.*` or `*.database.spec.*`; integration tests use
`*.integration.test.*` or `*.integration.spec.*`. Both run in Node. Tests may be
colocated with source files or placed under `tests/`; TypeScript path aliases
such as `@/` are supported. Import test functions from `vitest`.

Domain schema files and tests are organized into `trails`, `displays`,
`trail-reports`, and `access-points` module folders under `src/db/schema/`
and `tests/`. Trail metadata lives with trails; conditions, statuses, and
scheduled actions live with trail reports. The access-points folders are
placeholders for future work. Shared schema remains at the schema root, and
`src/db/schema.ts` exports the complete schema for application and Drizzle use.

Database and integration tests must explicitly configure and isolate external services. Use a
disposable test database, not the development or production database; Vitest
does not automatically provision a database or load a test database URL.
The trail-status and trail-condition database and integration tests run when
`TEST_DATABASE_URL` is set; they create and drop isolated schemas and PostgreSQL
roles, so the test database user needs schema and role creation privileges.
They skip locally without the URL, but fail in CI if it is missing. Vitest
replaces the Next.js `server-only` marker with a test-only stub; this does not
change the application runtime.

The legacy `tests/legacy/*.integration.mjs` files and
`tests/displays/displays.integration.mjs` use Node's test runner, not Vitest,
and are not included in the Vitest commands. They are retained for replacement
and may no longer work with the current application; four of them depend on
the removed `scripts/database-schema.mjs` helper. See
[authentication.md](./authentication.md) for the reset test. Next.js recommends
end-to-end testing for async Server Components, which Vitest does not currently
support.
