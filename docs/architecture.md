# Test architecture

Tests are organized by the boundary they exercise:

- **Unit:** individual functions, validation, authorization decisions, or
  components in isolation, using test doubles for dependencies.
- **Database:** PostgreSQL queries, transactions, constraints, triggers, and
  row-level security against a real disposable database.
- **Integration:** interactions between application components, such as a
  Server Action and its service; real infrastructure may be used where useful.
- **API:** HTTP contracts for exposed endpoints, including authentication,
  authorization, and validation. Server Actions are not REST endpoints.
- **E2E:** complete user workflows through the running application, normally
  using a browser.

Database and API tests are kinds of integration tests, but are separated for
their setup and execution needs. Authorization and validation should be tested
at each boundary that enforces them, not only in unit tests.

Under `tests/`, mirror the domain folders in `src/db/schema/` when practical:
`trails`, `displays`, `trail-reports`, and `access-points`. Shared or cross-domain
tests and fixtures may live outside a domain folder. Name Vitest tests with
`.unit.test.ts`, `.database.test.ts`, or `.integration.test.ts` (or `.spec`
instead of `.test`). Prefer a separate test file per schema module (for example
`trail-conditions` and `trail-statuses`), with test cases and assertions visible
in those files. Share fixtures, setup, and utilities where useful; a shared
contract suite can complement entity-specific tests when appropriate.
API and E2E categories are planned; their `.api.test.*`
and `.e2e.test.*` files are excluded from the unit project, and no runners are
configured for them yet. See [development.md](./development.md) for commands
and database isolation requirements.