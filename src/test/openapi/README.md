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
220 paths, ZoneMinder 1.39.59). Brought to zm-api master ec74d22 on 2026-12-23
(221 paths): `DELETE /monitors/{id}` marks the monitor deleted and takes
`purge`, and `GET /monitors/{monitor_id}/detections` is new.
Brought to zm-api master 1a981b2 on 2026-12-26 (222 paths): the zm-next fields
(`capture_engine`, `zmnext_available`, `stored`), monitor `cpu_affinity`, and
`POST /auth/media-token`.
On 2026-12-27 `/monitors/{id}/detection`, `/zmnext/plugins` and
`/zmnext/models` were added (225 paths), as zm-api#350 (8e93a55) has them.
Nothing else in the copy moved past 1a981b2.
On 2026-12-28 it became the `openapi.json` attached to zm-api's
3.0.0-alpha.3 release (7018707), which has every route.

From 3.0.0-alpha.3 on, the `openapi.json` attached to a zm-api release is
complete too. Before that it left out the three `/discovery` routes.

## How drift is found

The contract test only sees what this snapshot says, so it cannot notice zm-api
changing underneath it. The nightly workflow (`.github/workflows/nightly.yml`,
job `spec-diff`) does: it builds zm-api `master` against the seeded database,
fetches its spec, and runs `scripts/openapi-diff.mjs` against this file. The
report goes to the job summary.

The run fails only when an operation that `src/api/` calls was removed or
changed. Added paths and changes to operations nobody calls are reported and
pass. With the repository variable `NIGHTLY_FILE_ISSUES` set to `true`, a
failed run also opens or updates one issue titled "zm-api contract drift";
without it the failed run and its summary are the report. The list
of called operations comes from the contract test itself, so it never needs
editing by hand:

```sh
ZM_CALLED_OPERATIONS_OUT=called.json npx vitest run src/api/contract.test.ts
curl -s http://<zm-api-host>/api-docs/openapi.json -o fresh.json
node scripts/openapi-diff.mjs --base src/test/openapi/openapi.json \
  --head fresh.json --called called.json
```

When the run fails, refresh this file as above, run `npm test`, fix what the
contract and fixture tests name, and close the issue with the pull request.
