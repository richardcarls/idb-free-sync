# @rcarls/idb-free-sync

## 0.10.3

### Patch Changes

- d300509: Treat a Dropbox store that doesn't exist as deleted in `deleteAll` instead of
  failing with a 409, and retry Dropbox requests refused because of overlapping
  writes.

## 0.10.2

### Patch Changes

- 323578f: Report a failed `deleteAll` on OneDrive and WebDAV instead of ignoring it, and
  delete every Google Drive folder that shares the store's name. A store that
  doesn't exist still counts as deleted.

## 0.10.1

### Patch Changes

- 4ab590b: Fix OneDrive uploads failing with `OneDrive ensure directory failed: 400`.
  Uploads now let OneDrive create the store folder. OneDrive and Dropbox also
  list every page of a folder, so stores with more files than one page no longer
  look incomplete.

## 0.10.0

### Minor Changes

- 68e8924: Add `onQueueBuilt` for reporting the number of queued operations and notify
  `onItemSettled` observers as each operation finishes.

### Patch Changes

- fa67c9c: Fix Dropbox sync reliability: bind fetch to avoid an illegal-invocation
  error, stop doubling the app-folder path for App-folder-scoped access
  tokens, and back off automatically on rate-limit (429) responses instead
  of failing outright.
- df4e366: Ensure each OneDrive store directory once per transport, retry failed checks,
  and prevent concurrent creation from producing renamed duplicate folders.

## 0.9.0

### Minor Changes

- 74655dc: Reconcile blob references for equal records and report structured integrity
  errors instead of persisting records whose blobs are unavailable locally and
  remotely.
- d576aa9: Use host-provided token callbacks for Google Drive, OneDrive, and Dropbox
  transports. This pre-1.0 breaking change removes built-in interactive OAuth.
  Google Drive and OneDrive now call their REST APIs directly and advertise only
  the data scopes each transport requires.
- 8951d17: Add `signal`, `onBeforeWrite`, and `onItemSettled` to `SyncOptions`.
  `signal` cancels a run in progress: already-started queue items still settle,
  nothing further starts, and skipped items report a rejected `AbortError`.
  `onBeforeWrite` fires just before each
  local write with the record's prior value (or `undefined` for a new
  record), for callers building an undo log. `onItemSettled` reports each queue
  item's outcome, download/upload/delete, fulfilled or rejected. Observer errors
  are logged without changing item outcomes or suppressing later events.

  `syncStore`'s write queues now run through a bounded-concurrency pool
  instead of starting every item at once, required for `signal` to actually
  stop queued work that hasn't started, and a smaller request burst against
  sync providers as a side effect.

### Patch Changes

- fc739cf: Accept schema-typed `IDBPDatabase` instances in `syncStore`.

## 0.8.0

### Minor Changes

- 466d9c0: Add `ArrayBlobFieldConfig` (`kind: 'array'`) to `blobFields`, syncing blobs
  referenced by items of an array record field. Items expose their blob key via
  `itemKey` (returning `undefined` skips the item, for example remote-only entries) and
  an optional per-item `itemContentType`. Array field values are stored as-is on
  both sides; only the referenced blobs are pushed and pulled. Scalar
  `BlobFieldConfig` behavior is unchanged (now accepts an optional
  `kind: 'scalar'` discriminant).

  Build: the bundled Dropbox SDK's Node-only `require('node-fetch')` fallback is
  now replaced with a browser stub at build time, so `dist/dropbox.js` no longer
  references `node-fetch` and consumers' dependency scanners stay clean. The
  Dropbox entry also shrinks substantially (the SDK's dead Node branches now
  tree-shake away).
