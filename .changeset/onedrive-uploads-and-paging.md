---
'@rcarls/idb-free-sync': patch
---

Fix OneDrive uploads failing with `OneDrive ensure directory failed: 400`.
Uploads now let OneDrive create the store folder. OneDrive and Dropbox also
list every page of a folder, so stores with more files than one page no longer
look incomplete.
