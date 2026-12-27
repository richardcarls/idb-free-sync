---
'@rcarls/idb-free-sync': patch
---

Treat a Dropbox store that doesn't exist as deleted in `deleteAll` instead of
failing with a 409, and retry Dropbox requests refused because of overlapping
writes.
