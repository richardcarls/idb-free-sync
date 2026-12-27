---
'@rcarls/idb-free-sync': patch
---

Report a failed `deleteAll` on OneDrive and WebDAV instead of ignoring it, and
delete every Google Drive folder that shares the store's name. A store that
doesn't exist still counts as deleted.
