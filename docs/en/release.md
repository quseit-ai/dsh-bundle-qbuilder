# Release guide (English)

`dsh-quseit-agent` is Quseit's site-customized package (`private: true`). A release bumps the version, updates the changelog, validates, packs a tarball, and publishes it through GitHub Releases. It is not published to npm or a public plugin index. Publishing to npm later would require deciding whether to drop `private`, adding `publishConfig`, and legal/brand review.

## Versioning and changelog

1. Follow SemVer. Any change to distributed content (including metadata, icons, licenses, or `files`) requires bumping `plugins/quseit-agent/package.json` `version` before the next distribution: the plugin manager caches tarballs by version.
2. Move `[Unreleased]` entries in [plugins/quseit-agent/CHANGELOG.md](../../plugins/quseit-agent/CHANGELOG.md) under a new version heading with a date, keeping `Added` / `Changed` / `Fixed`. Repository-only docs/CI changes may stay under Unreleased or just live in commits.
3. The root `dsh-site-plugins` package is a private aggregate at `0.0.0` and is not released. Test fixture version numbers are not release versions.
4. When dependency versions change, update both `THIRD_PARTY_NOTICES.md` files and refresh `plugins/quseit-agent/licenses/` copies to match the resolved `pnpm-lock.yaml` versions.

## Pre-release checks

Run from repository root and require all to pass:

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run test
pnpm run bundle
pnpm run verify
```

`verify` rechecks package metadata, icons, locales, export targets, third-party notice files, and vendored preset integrity. CI runs the same five steps on push/PR. CI being green is necessary but not a substitute for target-runtime verification.

For runtime behavior, routes, UI, sign-in, or build-format changes also verify on the target DSH: sync the harness copy and run live e2e (see [development](development.md#local-verification-and-e2e)); check the three rows, names, icons, and manual toggling in the plugin manager; confirm configuration docs; and review credential/network/file-write changes against [data and security](data-and-security.md).

## Packing locally

```sh
cd plugins/quseit-agent && pnpm pack     # prepack runs bundle -> dsh-quseit-agent-<version>.tgz
# Or from root: pnpm run pack:all
```

- Tarballs land in each plugin's own directory and are gitignored. Keep only the current release artifact for reference; remove older versions or move them to external artifact storage.
- `files` whitelist ships: `lib`, `assets`, `brand.yml`, `skills` (including upstream `LICENSE` and `NOTICE.md`), `licenses` (license copies for direct npm runtime dependencies), three locale dirs, `cordis.patch.yml`, Chinese and English READMEs, `CHANGELOG.md`, `LICENSE`, and `THIRD_PARTY_NOTICES.md`. `docs/`, tests, e2e, sources, and archive docs are not shipped.
- After packing, optionally unpack and confirm `package.json`, `assets/icon.png`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/*`, `skills/yao-meta-skill/LICENSE`, `CHANGELOG.md`, and `lib/` are present and `catalog:` dependencies were replaced with real versions.

## Automated release (GitHub Releases)

Pushing a tag such as `v0.2.13` triggers [`.github/workflows/release.yml`](../../.github/workflows/release.yml):

1. Verify the tag without `v` exactly matches `plugins/quseit-agent/package.json` version.
2. `pnpm install --frozen-lockfile`, then `check`, `test`, `bundle`, `verify`.
3. Pack `dsh-quseit-agent` into `dist/` and generate `SHA256SUMS.txt`.
4. Run `node scripts/release-notes.mjs v<version>` to extract that version's section from `CHANGELOG.md`. It fails on tag/version mismatch, remaining non-empty `[Unreleased]` entries, a missing `## [<version>] - YYYY-MM-DD` heading, or an empty section.
5. Create the GitHub Release with the workflow `GITHUB_TOKEN` (`contents: write`), attaching the tarball and checksums.

Release sequence: bump `version` on `main`, move `[Unreleased]` to the dated released section, update notices/licenses if dependencies changed, commit and push; after CI is green a maintainer tags that commit:

```sh
git tag -a v0.2.13 -m "dsh-quseit-agent 0.2.13"
git push origin v0.2.13
```

Preview notes locally with `node scripts/release-notes.mjs v0.2.13` (the tag must be prepared first). If the workflow fails before publishing, fix and recreate the tag for that unreleased version only; do not move a tag for an already published release. Download the attached tarball and `SHA256SUMS.txt`, verify with `sha256sum -c SHA256SUMS.txt` or an equivalent tool, then distribute. The workflow is new: observe its first real run on a prerelease or fork before relying on it.

## Delivery and installation

- **CLI / web profile:** deliver the tarball; the user runs `dsh plugin --profile <profile> add ./dsh-quseit-agent-<version>.tgz`. The CLI checks `engines.dsh`; an explicit exact-version exemption is possible but should be treated as risk, not normal flow.
- **Desktop:** `%LOCALAPPDATA%\dshx-desktop\profiles\desktop` is managed exclusively by Electron and rejects `dsh plugin --profile desktop`. Users must import the tarball through the in-app plugin manager. Confirm the version was bumped before each import.
- In delivery notes state whether the release changes plugin-manager icons/metadata, the supported DSH range, and any configuration migration (see [migrations](../migrations.md), Chinese).

## Rollback

Keep the previous tarball and its changelog/commit. Roll back by uninstalling the current version and importing the previous tarball. Watch backward compatibility of config keys and storage-domain schemas: removing/renaming keys or changing a domain version requires migration planning and may not roll back cleanly.

Chinese reference: [发布指南](../release.md). Repository release history: [CHANGELOG](../../plugins/quseit-agent/CHANGELOG.md).
