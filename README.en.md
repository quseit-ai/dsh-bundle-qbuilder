# dsh-site-plugins

[![CI](https://github.com/quseit-ai/dsh-bundle-qbuilder/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/quseit-ai/dsh-bundle-qbuilder/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

English | [中文](README.md)

A pnpm-workspace monorepo for Quseit's site-customized [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) plugins: one plugin per package, and one package may contain several components that can be enabled or disabled individually in the DSH plugin manager. Dependency versions are centralized in the root `pnpm-workspace.yaml` catalog. Packages are `private: true` and distributed as tarballs built from this repository or attached to GitHub Releases.

> **Scope:** this is Quseit's official site plugin. By default it connects to the Quseit SaaS platform (`https://api.quseit.cn`). The SaaS backend, account service, and operations platform are not part of this repository. Other deployments should replace the platform origin, organization code, and brand configuration as described in the [configuration reference](docs/configuration.md) (Chinese).

> Most detailed guides under [`docs/`](docs/README.md) are currently written in Chinese. An English root overview and package README are available; translation contributions are welcome.

## Plugins

| Directory | Package | What it does |
| --- | --- | --- |
| [`plugins/quseit-agent/`](plugins/quseit-agent/README.en.md) | `dsh-quseit-agent` | Branding, skill store, AgentSpace, and skill studio in one bundle with three individually toggleable rows |

## Quick start

Requires Node.js ≥ 22.18 and pnpm ≥ 10 (`packageManager` is pinned to `pnpm@11.28.5`). Run from the repository root:

```sh
pnpm install          # prepare builds each plugin once
pnpm run bundle       # build every plugin with tsdown
pnpm run check        # TypeScript checks
pnpm run test         # unit tests (184 total with the current workspace; no DSH runtime needed)
pnpm run verify       # package baseline, icon/exports, and vendored preset integrity
pnpm run pack:all     # pnpm pack for each plugin; tarballs land in each plugin directory
```

Unit tests and type checks do not need a DSH installation. End-to-end tests need an installed `dsh` profile and a deepseek-harness checkout; they exercise the copy inside that checkout rather than this working tree. Sync steps are in the [development guide](docs/development.md#本地验证与-e2e) (Chinese). Browser-side component toggling is currently verified manually.

## Installing a released build

Version tags `v<version>` trigger the [release workflow](.github/workflows/release.yml), which uploads the plugin tarball and a `SHA256SUMS.txt` file to GitHub Releases. After downloading `dsh-quseit-agent-<version>.tgz`:

- **DSH CLI / web profile:** `dsh plugin --profile <name> add ./dsh-quseit-agent-<version>.tgz`
- **Desktop:** the desktop profile is managed by Electron. Import the tarball from the in-app plugin manager instead of running `dsh plugin`.

Bump the package version before shipping new contents; the plugin manager caches tarballs by version. See the [release guide](docs/release.md) (Chinese) for the full checklist.

## Repository design

- **One package, multiple components:** the `dsh-quseit-agent` patch inserts three rows. `quseit-skill-store` (`/store`) and `quseit-skill-studio` (`/studio`) are component rows that contribute host-side functionality only; the exact-package carrier row `quseit-agent` contributes the single browser bundle and registers the bundled `yao-meta-skill`. Browser surfaces mount and unmount from the `plugin-inventory` row state.
- **Formal package baseline:** `engines.dsh`, repository metadata, icons, bilingual locale files, README (Chinese and English), CHANGELOG, LICENSE, third-party notices, and tests. `pnpm run verify` and CI enforce the static baseline.
- **Vendored client build preset:** `tools/client-bundle/` is a modified copy of the internal client preset from deepseek-harness. The exact baseline, recorded differences, and drift check live in [tools/client-bundle/upstream.json](tools/client-bundle/upstream.json) and [tools/client-bundle/verify.mjs](tools/client-bundle/verify.mjs).

## Documentation

| Document | Contents |
| --- | --- |
| [Documentation index](docs/README.md) | All current guides and the historical archive (Chinese) |
| [Architecture](docs/architecture.md) | Repository layout, host/browser halves, build outputs |
| [Configuration](docs/configuration.md) | Every row config key and default, `brand.yml`, runtime network override |
| [Data and security](docs/data-and-security.md) | Local files, storage domains, credential references, outbound network, cleanup |
| [Development](docs/development.md) | Commands, adding plugins, upstream version policy, e2e, vendored preset |
| [Release](docs/release.md) | Versioning, checks, tagging, packaging, desktop delivery, rollback |
| [Migrations](docs/migrations.md) | One-time migration from the old `dsh-bundle-qbuilder` / `dsh-quseit-store` packages |
| [Plugin changelog](plugins/quseit-agent/CHANGELOG.md) | Release history of `dsh-quseit-agent` (Chinese) |
| [Historical archive](docs/archive/README.md) | Completed design records and plans, for reference only |
| [Contributing](CONTRIBUTING.md) | Development workflow, pull requests, and contribution terms |
| [Code of Conduct](CODE_OF_CONDUCT.md) | Community expectations and enforcement contact |
| [Third-party notices](THIRD_PARTY_NOTICES.md) | Vendored and bundled third-party components and licenses |

## License and security

Code and documentation are released under the [MIT License](LICENSE). Bundled third-party components remain under their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Please report vulnerabilities and sensitive data according to [SECURITY.md](SECURITY.md), never in a public issue.
