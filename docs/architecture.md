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
`trails`, `displays`, and `access-points`. Trail metadata, statuses, condition
options, and condition updates belong to `trails`. Shared or cross-domain
tests and fixtures may live outside a domain folder. Name Vitest tests with
`.unit.test.ts`, `.database.test.ts`, `.integration.test.ts`, `.api.test.ts`,
or `.e2e.test.ts` (or `.spec` instead of `.test`). Prefer a separate test file per schema module (for example
`trail-conditions` and `trail-statuses`), with test cases and assertions visible
in those files. Share fixtures, setup, and utilities where useful; a shared
contract suite can complement entity-specific tests when appropriate.
API and E2E tests run in separate Vitest projects and are excluded from the unit
project. Route-handler tests with mocked dependencies remain unit tests; API
tests exercise the HTTP contract across application boundaries. See
[development.md](./development.md) for commands and isolation requirements.