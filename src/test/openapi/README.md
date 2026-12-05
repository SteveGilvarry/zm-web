# OpenAPI snapshot

`openapi.json` is the zm-api contract the dashboard is built and tested
against. `src/api/contract.test.ts` and `src/test/fixtures/fixtures.schema.test.ts`
read it, so it is **tracked** — the previous copy lived under the gitignored
`legacy-requirements/`, which meant those tests could not run in CI.

Refresh it when the backend changes:

```sh
curl -s http://<zm-api-host>/api-docs/openapi.json -o src/test/openapi/openapi.json
npm test          # contract + fixture tests tell you what drifted
```

Captured 2026-12-06 from the dev box (zm-api master 2bf3a04, 3.0.0-alpha.1,
220 paths, ZoneMinder 1.39.59).
