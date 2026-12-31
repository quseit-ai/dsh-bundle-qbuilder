# dsh-site-plugins

[![CI](https://github.com/quseit-ai/dsh-bundle-qbuilder/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/quseit-ai/dsh-bundle-qbuilder/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

English | [中文](README.md)

A pnpm-workspace monorepo for QUSEIT's site-customized [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) plugins: one plugin per package, and one package may contain several components that can be enabled or disabled individually in the DSH plugin manager. Dependency versions are centralized in the root `pnpm-workspace.yaml` catalog. Packages are `private: true` and distributed as tarballs built from this repository or attached to GitHub Releases.

> **Scope:** this is QUSEIT's official site plugin. By default it connects to the QUSEIT SaaS platform (`https://api.quseit.cn`). The SaaS backend, account service, and operations platform are not part of this repository. Other deployments should replace the platform origin, organization code, and brand (`auth`) configuration as described in the [configuration reference](docs/configuration.md) (Chinese).

> English translations of the configuration, data/security, development, release, and documentation index are available under [`docs/en/`](docs/en/README.md). Architecture and migration guides are currently Chinese only; translation contributions are welcome.

## Preview

![Skill studio: conversational authoring of SKILL.md with live five-dimension coverage on the right](docs/assets/screenshots/skill-studio.png)

## Plugins

| Directory | Package | What it does |
| --- | --- | --- |
| [`plugins/quseit-agent/`](plugins/quseit-agent/README.en.md) | `dsh-quseit-agent` | QUSEIT Skill Center: skill store (official hosted / private deployment), AgentSpace, and skill studio in one bundle with three individually toggleable rows; leaves the DSH sidebar logo and title untouched |

## Quick start

Requires Node.js ≥ 22.18 and pnpm ≥ 10 (`packageManager` is pinned to `pnpm@11.28.5`). Run from the repository root:

```sh
pnpm install          # prepare builds each plugin once
pnpm run bundle       # build every plugin with tsdown
pnpm run check        # TypeScript checks
pnpm run test         # unit tests (215 total with the current workspace; no DSH runtime needed)
pnpm run verify       # package baseline, icon/exports, and vendored preset integrity
pnpm run pack:all     # pnpm pack for each plugin; tarballs land in each plugin directory
```

Unit tests and type checks do not need a DSH installation. End-to-end tests need an installed `dsh` profile and a deepseek-harness checkout; they exercise the copy inside that checkout rather than this working tree. Sync steps are in the [development guide](docs/development.md#本地验证与-e2e) (Chinese). Browser-side component toggling is currently verified manually.

## Installing a released build

Version tags `v<version>` trigger the [release workflow](.github/workflows/release.yml), which uploads the plugin tarball and a `SHA256SUMS.txt` file to GitHub Releases. After downloading `dsh-quseit-agent-<version>.tgz`:

- **DSH CLI / web profile:** `dsh plugin --profile <name> add ./dsh-quseit-agent-<version>.tgz`
- **Desktop:** the desktop profile is managed by Electron. Import the tarball from the in-app plugin manager instead of running `dsh plugin`.

Bump the package version before shipping new contents; the plugin manager caches tarballs by version. See the [release guide](docs/release.md) (Chinese) for the full checklist.

## Compatibility

| Item | Status |
| --- | --- |
| Declared range (`engines.dsh` / peers) | `>=0.2.1-rc.1 <0.4.0-rc.2`; includes 0.2.x–0.3.x and 0.4.0 prereleases up to rc.1, excludes 0.4.0-rc.2 and later |
| Current development catalog | `0.4.0-rc.1` generation; `cordis` `4.3.0`, `schemastery` `3.21.0`, `zod` pinned at `4.6.6`, `react` `^19.3.1` |
| Automated verification | Every push/PR: `check`, `test`, `bundle`, `verify` on Ubuntu + Node 24 |
| Live-host compatibility | Since `0.2.14`, the duplicate exact-route admission bug on DSH `0.3.0-rc.2` is fixed. Verified on an isolated real DSH `0.3.0-rc.2` host: store `/account`, `/network`, `/account/remembered`, `/status` return 200; AgentSpace `/status` returns 200; studio routes pass admission (GET returns 405); unauthenticated requests still return 401. Since `0.2.17`, DSH `0.4.0-rc.1` is supported (associated service keys `:`, `@deepseek-ai/dsh-llm/types`, catalog aligned to 0.4.0-rc.1) and checked against 0.4 types/sources with `check` / `test` |
| Live-host e2e / UI | Requires a local DSH profile and harness copy; not in CI. Full sign-in, install, compile e2e flows and UI still need manual checks on the target runtime; the preview screenshot came from a real DSH Desktop window |

## Repository design

- **One package, multiple components:** the `dsh-quseit-agent` patch inserts three rows. `quseit-skill-store` (`/store`, displayed as "QUSEIT Skill Store") and `quseit-skill-studio` (`/studio`, displayed as "QUSEIT Skill Studio") are component rows that contribute host-side functionality only; the exact-package carrier row `quseit-agent` (displayed as "QUSEIT Skill Center") contributes the single browser bundle and registers the bundled `yao-meta-skill`. Browser surfaces mount and unmount from the `plugin-inventory` row state. The plugin no longer replaces the DSH sidebar logo or title, and local plugin publishing is triggered from conversation via `/quseit-plugin-publish-to-hub` (or the `publish_plugin_to_store` tool).
- **Formal package baseline:** `engines.dsh`, repository metadata, icons, bilingual locale files, README (Chinese and English), CHANGELOG, LICENSE, third-party notices, and tests. `pnpm run verify` and CI enforce the static baseline.
- **Vendored client build preset:** `tools/client-bundle/` is a modified copy of the internal client preset from deepseek-harness. The exact baseline, recorded differences, and drift check live in [tools/client-bundle/upstream.json](tools/client-bundle/upstream.json) and [tools/client-bundle/verify.mjs](tools/client-bundle/verify.mjs).

## Documentation

| Document | Contents |
| --- | --- |
| [English documentation index](docs/en/README.md) | English guides and links to Chinese-only references |
| [Configuration](docs/en/configuration.md) (EN) · [配置参考](docs/configuration.md) (中文) | Every row config key and default, `brand.yml`, runtime network override |
| [Data and security](docs/en/data-and-security.md) (EN) · [数据与安全](docs/data-and-security.md) (中文) | Local files, storage domains, credential references, outbound network, cleanup |
| [Development](docs/en/development.md) (EN) · [开发指南](docs/development.md) (中文) | Commands, adding plugins, upstream version policy, e2e, vendored preset |
| [Release](docs/en/release.md) (EN) · [发布指南](docs/release.md) (中文) | Versioning, checks, tagging, packaging, desktop delivery, rollback |
| [Architecture](docs/architecture.md) (中文) | Repository layout, host/browser halves, build outputs |
| [Documentation index (Chinese)](docs/README.md) | All current guides and the historical archive |
| [Migrations](docs/migrations.md) (中文) | One-time migration from the old `dsh-bundle-qbuilder` / `dsh-quseit-store` packages |
| [Plugin changelog](plugins/quseit-agent/CHANGELOG.md) | Release history of `dsh-quseit-agent` (Chinese) |
| [Historical archive](docs/archive/README.md) | Completed design records and plans, for reference only |
| [Contributing](CONTRIBUTING.md) | Development workflow, pull requests, and contribution terms |
| [Code of Conduct](CODE_OF_CONDUCT.md) | Community expectations and enforcement contact |
| [Third-party notices](THIRD_PARTY_NOTICES.md) | Vendored and bundled third-party components and licenses |

## License and security

Code and documentation are released under the [MIT License](LICENSE). Bundled third-party components remain under their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Please report vulnerabilities and sensitive data according to [SECURITY.md](SECURITY.md), never in a public issue.
