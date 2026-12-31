# dsh-quseit-agent

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

English | [中文](README.md)

QUSEIT's site-customized plugin for DeepSeek Harness (DSH), packaged as **one bundle with multiple components**: install a single tarball, then enable or disable its component rows in the DSH plugin manager. The package is `private: true` and distributed as tarballs built from this repository or attached to GitHub Releases; it is not published to npm. It connects to the QUSEIT SaaS platform by default, whose backend is not in this repository; other deployments must supply their own platform configuration.

- Package: `dsh-quseit-agent`
- Version: see `package.json`; history in [CHANGELOG.md](CHANGELOG.md) (Chinese)
- Compatibility (`engines.dsh`): `>=0.2.1-rc.1 <0.4.0-rc.2`; building from source requires Node.js ≥ 22.18 and pnpm ≥ 10
- License: [MIT](LICENSE); bundled third-party components and shipped license texts are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

Most detailed guides under [`docs/`](../../docs/README.md) are currently in Chinese. This README and the repository [README.en.md](../../README.en.md) provide the English entry points.

## Components (= patch rows)

`cordis.patch.yml` inserts three rows. Component rows use subpath entries and contribute host-side behavior only; the carrier row names the package exactly and contributes the single browser bundle.

| Row id | Entry | Host responsibilities | Browser UI |
| --- | --- | --- | --- |
| `quseit-skill-store` | `dsh-quseit-agent/store` | Skill store (official hosted / private deployment backends, plugin store, network settings, remembered sign-in), AgentSpace entry, and the host-side `dshxBrand` account snapshot (no longer replaces the sidebar logo/title) | Sidebar "技能商店" entry (below 技能工作室) + "QUSEIT Skill Store" section in Settings (nav label 技能商店; Skills/Plugins tabs, backend switch, private deployment address) |
| `quseit-skill-studio` | `dsh-quseit-agent/studio` | Skill studio: conversational cognitive compiler, second pass through the default model to generate `SKILL.md`, file-level atomic writes under `$DSH_HOME/skills` | "技能工作室" panel in the sidebar (content title "QUSEIT Skill Studio": chat + follow-up cards + coverage) |
| `quseit-agent` (carrier) | `dsh-quseit-agent` | Registers the bundled `yao-meta-skill`; contributes the only browser bundle | Displayed as "QUSEIT Skill Center"; turning it off removes every browser surface and stops bundled skill registration; host routes of component rows keep running |

The browser half mounts and disposes component fibers from `plugin-inventory` row state (`src/client/enablement.ts`), refreshed by `plugin-manager/changed`; if the inventory cannot be read it conservatively mounts every component. Disabling a component row removes that component's host routes and UI only.

## Install and upgrade

Requires a running DSH runtime (web/CLI profile or the desktop app).

- **CLI / web profile:** `dsh plugin --profile <name> add ./dsh-quseit-agent-<version>.tgz`
- **Desktop:** the desktop profile is managed by Electron and rejects direct `dsh plugin` changes; import the tarball through the in-app plugin manager.

Tarballs are cached by package version, so bump `package.json` and update `CHANGELOG.md` before distributing changed contents. Release tags `v<version>` trigger the repository [release workflow](../../.github/workflows/release.yml), which builds the tarball and publishes it with a SHA-256 checksum on GitHub Releases. Local release steps are in the Chinese [release guide](../../docs/release.md).

## Configuration overview

Configure the row in the plugin manager, or under the row's `config:` in a profile patch. Full keys, defaults, and override rules are in the Chinese [configuration reference](../../docs/configuration.md).

| Row | Key | Default |
| --- | --- | --- |
| `quseit-skill-store` | `brand.brandFile` | `$DSH_HOME/brand.yml` (falls back to the bundled `brand.yml` and code defaults when absent) |
| | `store.backend` | `quseit` (Official hosted, default) / `skillhub` (Private deployment) |
| | `store.apiBaseUrl` / `store.orgCode` | `https://api.quseit.cn` / `QUSEIT66` |
| | `store.skillHubBaseUrl` | `http://127.0.0.1:8000` |
| | `store.storeDir` / `store.pluginDir` | `$DSH_HOME/store-skills` / `$DSH_HOME/store-plugins` |
| | `store.tokenRef` / `store.rememberRef` | `QUSEIT_SAAS_TOKEN` / `QUSEIT_SAAS_PASSWORD` |
| | `store.timeoutMs` / `store.maxBodyBytes` | `15000` / `65536` |
| | `store.loginRateLimitWindowMs` / `store.loginRateLimitMaxAttempts` | `60000` / `10` |
| | `agentSpace.enabled` | `false` (`false` falls back to `auth.aas_platform` in `brand.yml`, default `true`; the account's active organization must also have the AgentSpace entitlement) |
| | `agentSpace.apiBaseUrl` / `orgCode` / `tokenRef` | Same defaults as the store (reuses the store client when the store row is mounted) |
| | `agentSpace.timeoutMs` / `maxBodyBytes` | `15000` / `65536` |
| `quseit-skill-studio` | `skillsDir` | `$DSH_HOME/skills` |
| | `maxBodyBytes` / `maxSkillFileBytes` | `65536` / `262144` |
| | `timeoutMs` | `120000` |
| `quseit-agent` | No configuration | — |

The Settings "QUSEIT Skill Store" section supports the official hosted (`quseit`) and private deployment (`skillhub`) backends plus plugin install/uninstall; the gear in the sign-in dialog shows the effective platform origin and can save a runtime override, and clearing it restores the configured default. Stored tokens and passwords stay host-side; details are in the Chinese [data and security guide](../../docs/data-and-security.md).

## Skill store (`quseit-skill-store`)

The sidebar "技能商店" entry (below 技能工作室, main panel key `skill-store`) and the Settings "技能商店 / QUSEIT Skill Store" section (page title "QUSEIT Skill Store") share the same store surface and provide Skills and Plugins tabs for browsing the organization library and installing or uninstalling items directly:

- Switch the backend at the top of the page: **Official hosted** (`store.backend = quseit`, default) or **Private deployment** (`store.backend = skillhub`). Choosing Private deployment first asks for a private deployment API address starting with `http://` or `https://`; the backend switches only after the address is validated and saved. When active, the page shows the current private deployment address and offers "Change address".
- The gear in the sign-in dialog shows and saves a runtime origin override for the active backend (`/api/skills/network`); changing to a different origin clears that backend's old session (and remembered credentials for Official hosted).
- Plugin install/uninstall uses the host's optional `pluginManager.installBundle/removeBundle` (DSH plugins) and `qbuilderExtensionInstaller` (QBUILDER plugins); plugin cache lives under `store.pluginDir`.
- Local plugin publishing is no longer shown as a widget in Settings; trigger it from conversation with `/quseit-plugin-publish-to-hub <dir> [--category=<key>] [--yes]` or the `publish_plugin_to_store` tool. The `plugin_market` tool browses the plugin market.
- The plugin does not replace the DSH sidebar logo or title; `brand.yml` `auth` settings are still read by the host (for example the AgentSpace entry), while `product.name` / `product.replace_logo` are kept for compatibility only.

## Skill studio (`quseit-skill-studio`)

![Skill studio UI: conversation on the left, five-dimension coverage on the right](../../docs/assets/screenshots/skill-studio.png)

Row `quseit-skill-studio` provides conversational skill authoring (content title "QUSEIT Skill Studio", sidebar label 技能工作室). The cognitive compiler probes five dimensions and tracks coverage; choosing **Compile skill** makes a second host-side call to the configured default model to generate `SKILL.md`, written atomically under `$DSH_HOME/skills/<slug>/`, where the `dsh-skill-filesystem` directory watcher picks it up without a restart.

- Disabling the row removes both the host routes and the studio UI; the store component is unaffected.
- The model always follows the host **default model** setting; this row has no model configuration. When no default model is configured, the UI asks the user to choose one in Settings.
- Routes: `POST /api/skill-studio/chat` (SSE conversation) and `POST /api/skill-studio/compile` (SSE phase events + result), gated by DSH Connection admission.
- Authoring guidance: `skills/yao-meta-skill/` (MIT; see `NOTICE.md` and `LICENSE`) ships in the tarball. The carrier row registers it in `ctx.skills` at rank 600 so an agent can invoke it; a same-named store-installed skill wins. The compile prompt inlines six methodology documents from the skill. To update, replace that directory and rerun the tests.

## Display names and icons

- Current display names: carrier row "QUSEIT 技能中心" (`QUSEIT Skill Center`), store row "QUSEIT 技能商店" (`QUSEIT Skill Store`), studio row "QUSEIT 技能工作室" (`QUSEIT Skill Studio`).
- Display names/descriptions live in each specifier's `locale/{en,zh}.json` (`meta.title` / `meta.description`). The host resolves `<specifier>/locale/en.json` per full specifier, so every toggleable entry owns its locale directory: `locale/`, `store/locale/`, and `studio/locale/`. Only language-id `.json` files may live there.
- All three rows share `assets/icon.png` (500×500 PNG, ~16 KB, below the host's 256 KiB limit). The carrier declares `"icon": "assets/icon.png"` in its manifest; component rows resolve it through `./store/icon` and `./studio/icon`; `./icon` is also exported for direct icon-resource consumers.

## Development and verification

Run inside `plugins/quseit-agent/`, or from the repository root through `pnpm --filter dsh-quseit-agent …`:

```sh
pnpm bundle        # tsdown: emits lib/index.js, lib/store.js, lib/studio.js, lib/client.js
pnpm check         # tsc --noEmit
pnpm test          # node --test; unit tests need no DSH runtime
pnpm pack          # prepack builds first; emits dsh-quseit-agent-<version>.tgz (gitignored)
node e2e/run-e2e.mjs  # sync a fresh build to the harness checkout's copy first
```

From the repository root, `pnpm run verify` checks package metadata, icons, export targets, and vendored preset integrity. For source layout, e2e syncing, and upstream version policy see the Chinese [development guide](../../docs/development.md) and [architecture](../../docs/architecture.md). Contributing rules are in [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Documents

- [Third-party notices](THIRD_PARTY_NOTICES.md) · [Changelog](CHANGELOG.md) (Chinese)
- Detailed guides (Chinese): [architecture](../../docs/architecture.md) · [configuration](../../docs/configuration.md) · [data and security](../../docs/data-and-security.md) · [development](../../docs/development.md) · [release](../../docs/release.md)
- Repository: [English README](../../README.en.md) · [中文 README](../../README.md) · [Security policy](../../SECURITY.md) · [Contributing](../../CONTRIBUTING.md)
