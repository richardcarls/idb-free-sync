# Release idb-free-sync

Run `yarn check` before release work. Use [CONTRIBUTING.md](CONTRIBUTING.md) for day-to-day contributions.

## Release Workflow

This repo uses [Changesets](https://github.com/changesets/changesets) for versioning and
changelog generation, following GitFlow.

### Adding a changeset during feature work

After code changes on a `feature/*` or directly on `develop`, add an intent file:

```sh
yarn changeset
```

Select the bump type (`major` / `minor` / `patch`) and describe the change. Commit the
generated `.changeset/*.md` file alongside the code. Changesets accumulate on `develop`
until a release is cut.

### Cutting a release

```sh
# 1. Create a release branch from develop
git checkout -b release/vX.Y.Z develop

# 2. Apply all pending changesets: bumps package.json and writes CHANGELOG.md
yarn version:packages

# 3. Commit the version bump
git add .
git commit -m "chore(release): bump to vX.Y.Z"

# 4. Merge to main (no-ff), tag, and back-merge to develop
git checkout main
git merge --no-ff release/vX.Y.Z -m "chore(release): merge branch release/vX.Y.Z"
git tag vX.Y.Z
git checkout develop
git merge --no-ff main -m "chore(release): back-merge branch release/vX.Y.Z"
git branch -d release/vX.Y.Z

# 5. Push: the pushed tag triggers the release.yml publish workflow
git push origin main develop --tags
```

### First-time npm setup (one-time prerequisites)

Before the automated workflow can publish, complete these steps once:

1. **Initial publish**: if the package does not yet exist on npm, publish manually:

   ```sh
   yarn build
   npm publish --access=public
   ```

1. **Create the `npm` GitHub environment**: in repo Settings → Environments → New environment
   named `npm`. Optionally add required reviewers for a manual approval gate.

1. **Register npm Trusted Publishing**: on the package's npm settings page
   (`https://www.npmjs.com/package/@rcarls/idb-free-sync/access`), add a Trusted Publisher:
   GitHub Actions, this repository, workflow file `release.yml`, environment `npm`. No npm
   token is stored in GitHub; the workflow's `id-token: write` permission lets npm exchange
   its OIDC token for a short-lived publish credential at publish time.

   > `yarn npm publish` cannot perform this OIDC exchange: Yarn 4 only knows classic token
   > auth. `scripts/publish-package.mjs` has Yarn pack the tarball (so `workspace:*`-style
   > ranges resolve) but has the `npm` CLI (>=11.5.1) publish it, since only `npm publish`
   > performs the Trusted Publishing exchange and attaches provenance automatically.

### How publish works

Pushing a `vX.Y.Z` tag triggers `.github/workflows/release.yml`, which:

1. Runs `yarn validate:release`: confirms HEAD carries an exact stable tag contained in
   `origin/main`, that `package.json`'s version matches the tag, and that no changesets remain
   pending.
1. Runs `yarn check`: builds the package and runs the full test suite.
1. Runs `yarn publish:package` (`scripts/publish-package.mjs`), which packs the tarball with
   Yarn, publishes it with `npm publish` under npm Trusted Publishing (OIDC; no stored token),
   and polls the registry until the published version's SLSA provenance attestation is
   visible. A version already published and verified is skipped rather than re-published.
