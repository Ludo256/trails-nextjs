# Trail backend review

Reassessment: 2026-12-11. Scope: trail, condition update, observation/report,
status and condition-tag actions, services, APIs and tests; UI excluded.
This reflects the current working tree, including uncommitted changes.

## Remaining gaps

- **High before public deployment — Abuse controls.** Public report creation
  defaults to enabled. Application-level rate limiting and abuse prevention
  are absent; verify trusted edge limits, request-size controls and monitoring
  before exposure. Edge configuration was not assessed.
  [Authentication requirements](../docs/authentication.md#server-side-guards).
- **Medium — Empty status ID.** The condition-update POST converts
  `statusId: ""` to `null`, so invalid input can publish a keep-current-status
  update rather than return 400. Require null or a valid UUID and test both.
  [Route](../app/api/trails/condition-updates/route.ts).
- **Medium — Observation test gaps.** Add database-policy tests for
  cross-tenant access, forged initial reliability, immutability and public
  permission delegation. Expand HTTP tests for malformed bodies, content
  types, missing resources and restoring reliability. Existing tests already
  cover forged authors, public permissions and restoration at other boundaries.
  Create or moderation permission now implies read; test that contract rather
  than assuming these permissions are independent.
  [Database tests](../tests/trails/trail-reports.database.test.ts) |
  [Service tests](../tests/trails/trail-reports.integration.test.ts).
- **Low — Database test setup.** The option route integration suite requires a
  database but does not skip locally when none is configured, unlike the
  documented behavior for database-dependent suites. Align the suite and
  [development instructions](../docs/development.md#testing).
  [Suite](../tests/trails/report-options-api.integration.test.ts).
- **Low — Name length semantics.** Trail names are checked before trimming;
  status and tag names after trimming. Both count UTF-16 code units, not
  Unicode code points. Decide on consistent semantics and cover whitespace and
  supplementary characters; changing limits may affect existing clients.
  [Trails](../src/services/trails/trails.ts) |
  [Options](../src/services/trails/trail-options.ts).

## Structure improvements

- **Medium:** Consider small shared UUID, localized-name and HTTP parsing
  helpers to reduce adapter drift, while keeping domain authorization in
  services and retaining boundary tests.
- **Low:** A tenant-scoped single-trail lookup would avoid loading all trails
  for an item GET. Consider pagination for observation and update histories
  as data grows. [Item route](../app/api/trails/%5Bid%5D/route.ts).
- **Low:** Keep entity-specific tests visible and share fixtures/contracts
  where useful; a permission-by-boundary matrix would make remaining
  authorization coverage easier to track.

## Resolved since the original review

- Trail metadata now has action, service, database-policy and HTTP tests,
  including permissions, hierarchy, archive and tenant boundaries.
- Condition-update tests now cover bulk snapshots, replace/clear, rollback,
  concurrency, ordering, visibility, read dependencies and immutability.
- Trail reads distinguish forbidden access from an authorized empty list or
  missing item. NUL in trail, status and tag names is rejected on create and
  update; tests cover both languages and transport surfaces.

## Scope and verification

- Geographic paths/surface, future scheduling and observation editing,
  deletion, images, review and linkage remain documented future work, not
  regressions.
- `vitest run tests/trails`: **17 files, 82 tests passed**, including database,
  integration and real HTTP tests against the configured test database.
- Review of tests is not proof of exhaustive coverage or of deployment controls.
