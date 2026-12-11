# idb-free-sync agent guidance

`@rcarls/idb-free-sync` syncs browser IndexedDB object stores with JSON-file
storage providers. Use Yarn 4 Plug'n'Play and strict TypeScript. Keep the
`src/index.ts` public barrel and generated `dist/` in sync through the build.
Keep tests outside `src/`.

## Sync and transport contracts

- `syncStore` assumes string keys and maps each key to `<key>.json`.
  Keep `SyncFileInfo.syncKey` equal to the provider file name. Preserve this
  mapping, existing provider storage roots, and local-storage keys.
- Keep transport values JSON-serializable. Implement every `SyncTransport`
  method and return `undefined` from `get` for a missing record.
- The default resolver uses local `modified` and remote metadata. Unmatched
  remote records download and unmatched local records upload. Queue work is
  concurrent and queue-level errors are logged. Keep soft deletes consistent
  across transport metadata, stored JSON, and `SyncOptions.softDeleteField`.
- Keep provider-specific auth and API behavior in each transport. The host app
  obtains and refreshes OAuth tokens and supplies a `TokenProvider`. Built-in
  transports target browsers. `NullTransport` is intentionally a no-op.
- Changes to conflicts, deletion, key mapping, and error propagation affect
  compatibility. Update the README and test every affected built-in transport.

## Verification and release

- Run `yarn check` for final verification. Keep tests deterministic and
  credential-free using fake IndexedDB, private provider adapters, and MSW.
  Assert provider request contracts without using live services.
- Keep README examples aligned with public behavior. Use Conventional Commits.
  Include a Changeset for changes that need a published version.

Read [CONTRIBUTING.md](CONTRIBUTING.md) for contribution and style guidance,
[TESTING.md](TESTING.md) for test suites and coverage, and
[README.md](README.md#transports) for provider behavior and implementation.
Use [RELEASING.md](RELEASING.md) for GitFlow, release validation, and Trusted Publishing.
