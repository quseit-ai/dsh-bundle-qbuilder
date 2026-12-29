# Configuration reference (English)

This page covers every configuration key of the three `dsh-quseit-agent` rows and the defaults defined by their Schemastery schemas. `$DSH_HOME` is DSH's home directory as resolved by the host's `dshHomePath()`. The source of truth is `src/store/` and `src/studio/index.ts`.

## Where configuration lives

- **Plugin manager:** edit the configuration form for a row.
- **Profile patch:** add `config:` to the target row. Later patch layers win per row, and a row's `config` is **replaced, not deep-merged**. When overriding a row in a hand-written patch, restate every key that row relies on (or rely only on schema defaults). The bundled `cordis.patch.yml` only inserts rows and sets no `config`.

```yaml
# Example: adjust the studio timeout in a profile's own cordis.patch.yml
- id: quseit-skill-studio
  config:
    timeoutMs: 180000
```

## Row `quseit-skill-store`

`Config` has three sections — `brand`, `store`, `agentSpace` — mounted as child fibers.

### `brand`

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `brand.brandFile` | string | `$DSH_HOME/brand.yml` | Deployed brand override. If absent, bundled `brand.yml` and code defaults apply; if present, keys override the bundled snapshot |

Precedence: built-in code defaults → bundled `brand.yml` → `brand.brandFile`. The bundled file only sets `product.name: DeepSeek Harness` and `replace_logo: false`. Code defaults for `auth` differ by surface: Desktop defaults to the Quseit platform enabled, Web defaults to disabled with an empty platform. Top-level keys other than `product`, `auth`, `skills_store_home_url` are rejected. **The plugin no longer replaces the DSH sidebar logo or title**: the client no longer occupies the sidebar brand slots and no longer injects `__DSHX_BRAND__` into the page; the snapshot is only published to host plugins through the `dshxBrand` service, and `product.*` keys remain accepted for compatibility without affecting the UI.

| `brand.yml` key | Required when | Meaning |
| --- | --- | --- |
| `product.name` | `product` block present | Kept for compatibility; no longer affects the sidebar title |
| `product.replace_logo` | optional boolean | Kept for compatibility; no longer replaces the official mark (the sidebar always uses the DSH logo and title) |
| `auth.enabled` | `auth` block present | Whether the site account platform is enabled |
| `auth.aas_platform` | `auth` block present | Whether the brand snapshot offers AgentSpace; default `true` |
| `auth.api_base_url` | `auth.enabled: true` | Platform URL exposed in the brand snapshot (Desktop default `https://api.quseit.cn`, Web empty) |
| `auth.org_code` | `auth.enabled: true` | Organization code exposed in the brand snapshot (Desktop default `QUSEIT66`, Web empty) |
| `skills_store_home_url` | optional `http(s)` URL | Still parsed and exposed in the snapshot. Since 0.2.12 the sign-up link is built from the effective platform origin plus `?redirect=register`, so this key no longer drives that link |

The brand snapshot's `auth` section supplies site-account presentation. The skill store's actual SaaS origin is controlled by `store.apiBaseUrl` and the runtime network override below.

### `store`

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `store.backend` | string | `quseit` | Default store backend: `quseit` (shown as "Official hosted") or `skillhub` (shown as "Private deployment"); switchable at runtime and recorded in the storage domain |
| `store.apiBaseUrl` | string | `https://api.quseit.cn` | Default SaaS origin for store and platform-account calls |
| `store.skillHubBaseUrl` | string | `http://127.0.0.1:8000` | Default origin for the private deployment (SkillHub) backend, isolated from the Quseit network override |
| `store.orgCode` | string | `QUSEIT66` | Organization code sent with every request |
| `store.tokenRef` | string | `QUSEIT_SAAS_TOKEN` | Host credential-store reference for the bearer token; AgentSpace reads the same reference |
| `store.rememberRef` | string | `QUSEIT_SAAS_PASSWORD` | Host credential-store reference for the password saved by "remember account and password" |
| `store.storeDir` | string | `$DSH_HOME/store-skills` | Root for store-installed skills (created `0700`); each skill lives in `<storeDir>/<slug>/` |
| `store.timeoutMs` | positive integer | `15000` | Per-request JSON timeout (ms); archive downloads and uploads keep a minimum timeout of five minutes regardless of a smaller setting |
| `store.maxBodyBytes` | positive integer | `65536` | JSON request body limit for store routes |
| `store.loginRateLimitWindowMs` | positive integer | `60000` | Failed-login rate-limit window (ms) |
| `store.loginRateLimitMaxAttempts` | positive integer | `10` | Failed attempts allowed per remote address per window; only platform refusals count |

**Runtime network override:** the gear in the sign-in dialog reads and writes `/api/skills/network`. A saved `apiBaseUrl` is normalized to an `http(s)` origin without a trailing slash and stored in the `skill_store` domain global `network.apiBaseUrl`; clearing it restores the configured default. While set, store requests read it live and AgentSpace reuses the store client when that row is mounted. Changing to a different origin clears the previous account session and remembered credentials; an unchanged origin keeps them.

**Backend switch:** the store settings page switches `store.backend` between "Official hosted" (`quseit`) and "Private deployment" (`skillhub`). Choosing private deployment first asks for a private deployment address that starts with `http://` or `https://`; only a non-empty `http(s)` URL is accepted, and the backend switches once it is saved to `skillhubNetwork.apiBaseUrl` (the same request can carry `apiBaseUrl` on `POST /api/skills/backend`). The settings page shows the active private deployment address with a "Change address" action.

### `agentSpace`

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `agentSpace.enabled` | boolean | `false` | Explicit deployment switch. `true` offers AgentSpace even if `auth.aas_platform` is false; `false` falls back to `auth.aas_platform` (default `true`). The signed-in account's active organization must also report the `aas_enabled` entitlement |
| `agentSpace.apiBaseUrl` | string | `https://api.quseit.cn` | Origin when mounted without the store row; otherwise the store client is reused |
| `agentSpace.orgCode` | string | `QUSEIT66` | Organization code |
| `agentSpace.tokenRef` | string | `QUSEIT_SAAS_TOKEN` | Credential reference for the bearer token |
| `agentSpace.timeoutMs` | positive integer | `15000` | Per-request timeout (ms) |
| `agentSpace.maxBodyBytes` | positive integer | `65536` | JSON request body limit |

## Row `quseit-skill-studio`

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `skillsDir` | string | `$DSH_HOME/skills` | Output root for compiled skills; results land in `<skillsDir>/<slug>/SKILL.md`. The default is the watched user skill root, so no restart is needed |
| `maxBodyBytes` | positive integer | `65536` | JSON body limit for `/api/skill-studio/{chat,compile}` |
| `timeoutMs` | positive integer | `120000` | End-to-end deadline per model call |
| `maxSkillFileBytes` | positive integer | `262144` | Maximum generated `SKILL.md` size |

There is no model setting on this row: the studio resolves the host **default model** on each call and asks the user to configure one when absent.

## Row `quseit-agent` (carrier)

The carrier's `Config` schema is empty. It contributes the only browser bundle and registers the bundled `yao-meta-skill`. Turning it off removes every browser surface and bundled skill registration while host routes of component rows keep running.

Related: [Data and security](data-and-security.md) · [Chinese configuration reference](../configuration.md).
