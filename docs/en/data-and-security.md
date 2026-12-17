# Data and security (English)

This page describes what `dsh-quseit-agent` writes on the host, which credential references it uses, where it makes outbound requests, and what operators should know before uninstalling. It reflects the current storage-domain definitions (`src/store/store/spec.ts`, `src/store/agent-space/spec.ts`), credential usage (`src/store/store/index.ts`), and route registration. The final file format and encryption of DSH's credential store and storage domains are host responsibilities.

## Local files

| Data | Default location | Notes |
| --- | --- | --- |
| Store-installed skills | `$DSH_HOME/store-skills/<slug>/` | Configurable via `store.storeDir`; created `0700`; extraction goes to a temporary directory before swapping in |
| Studio-compiled skills | `$DSH_HOME/skills/<slug>/SKILL.md` | Configurable via `skillsDir`; file-level atomic write, discovered by the host skill directory watcher |
| Store state | DSH storage domain `skill_store` (version 1, per-record) | See below |
| AgentSpace state | DSH storage domain `agent_space` (version 1, per-record) | See below |
| Bundled methodology skill | `skills/yao-meta-skill/` inside the package | Read-only package content, not user data; a same-named store-installed skill wins |

### Storage domain `skill_store`

| Record | Fields | Purpose |
| --- | --- | --- |
| global `settings` | arbitrary record, initially `{}` | Store settings placeholder |
| global `account` (optional) | `email`, `accessToken`, `refreshToken`, `expiresAt` | Platform session; written on successful sign-in or renewal, removed on sign-out, platform token refusal, or origin change |
| global `network` (optional) | `apiBaseUrl` | Runtime origin override saved by the network dialog |
| global `rememberedEmail` (optional) | email string | Saved only after opting into "remember account and password" and a successful sign-in; removed when unchecked, cleared, or retargeted |
| table `installations` | `skillId`, `slug`, `version`, `zipHash`, `installedAt` | Installed store skill inventory |
| table `publishes` | `skillId`, `version`, `status`, `updatedAt` | Last known publish state |
| table `login_attempts` | keys are SHA-256 of the remote address; values contain `recent` timestamps | Failed-login rate limiting; cleared on successful sign-in |

### Storage domain `agent_space`

| Record | Fields | Purpose |
| --- | --- | --- |
| global `links` | string map | AgentSpace entry/account links |
| table `receipts` | `slug`, `version`, `sha256`, `pushedAt`, `status` | Receipts for local skill pushes to the private library |

AgentSpace SSO tickets are returned only to the caller and are not logged, cached, or persisted (source-code contract).

## Credential references and browser exposure

| Reference / setting | Default name | When written | Who reads it |
| --- | --- | --- | --- |
| `store.tokenRef` | `QUSEIT_SAAS_TOKEN` | Access token is mirrored to the host credential store whenever a session is persisted | Store falls back to it when no signed-in account record exists; AgentSpace reads the same reference |
| `store.rememberRef` | `QUSEIT_SAAS_PASSWORD` | Only after explicit opt-in and successful sign-in; `unset` when unchecked, cleared, or origin changes | Read back only for same-origin sign-in form prefill |

- **Session tokens** are kept host-side in the `skill_store` `account` record (including refresh token), with the access token also in the host credential store. Account status routes return only linked state, email, expiry, etc., never tokens. Remembered passwords are an explicit opt-in stored in the host credential store; the email is in the storage domain.
- **Signing out** clears the session tokens but keeps remembered email/password for the next prefilled sign-in. Unchecking remember clears immediately. Changing to a different platform origin clears both the old session and remembered credentials. Credentials supplied by the environment may not be removable with `unset`; in that case the local account/email record is cleared so the store no longer uses them.
- The login rate-limit key is a SHA-256 of the remote address, not raw IP.

## Outbound network

| Trigger | Destination | Controlled by |
| --- | --- | --- |
| Store sign-in, renewal, publish/review, org library, purchase quote, install download, etc. | Effective SaaS origin, default `https://api.quseit.cn`, API under `/api/v1/…` | `store.apiBaseUrl`, overridden by the runtime network override when set |
| AgentSpace status, SSO entry, push local skill | Same default origin | Reuses the store's effective client when the store row is mounted; otherwise `agentSpace.apiBaseUrl` |
| Studio chat and compile | The model provider behind the host's current **default model** | DSH `llm` service and default-model settings; this plugin stores no model keys |
| Clicking the registration link | Browser navigates to the effective platform origin with `?redirect=register` | Same effective origin as the store; no longer derived from `skills_store_home_url` |

- The runtime origin override accepts any `http(s)` URL, including plain `http:`. Production deployments should use a trusted `https:` origin; pointing it at an untrusted host would send sign-in email, password, and bearer tokens there.
- The plugin adds no telemetry or analytics requests of its own.
- Mounted store, AgentSpace, and studio routes first pass `ctx.connection.admit(req)` (DSH Connection admission) and reject unauthorized calls before method/body checks.

## Deployment and cleanup advice

1. Restrict OS access to `$DSH_HOME` and profile directories; treat backups as sensitive because storage domains may contain session tokens, remembered email, and rate-limit records, while the credential store is managed by DSH.
2. Use `https:` platform origins and only import `brand.yml`, patches, and tarballs from trusted sources. The package is `private: true` and is distributed from this repository's controlled builds and signed/traceable GitHub Releases.
3. Sanitize logs and screenshots before sharing: the plugin does not log tokens, but profile/home paths, email addresses, and business data may still appear.
4. Before uninstalling or handing over a device, uncheck remember-password and sign out in the store UI, then revoke sessions on the platform. Removing the plugin package alone does not erase DSH storage domains or credential-store entries; clean them according to DSH's storage/credential management.
5. After changing network settings or brand config, confirm the destination. If credential leakage is suspected, revoke sessions and change passwords on the platform immediately.

## Third-party material

The plugin is MIT-licensed ([LICENSE](../../LICENSE)). Bundled third-party content and shipped license copies are listed in [plugins/quseit-agent/THIRD_PARTY_NOTICES.md](../../plugins/quseit-agent/THIRD_PARTY_NOTICES.md) and the repository [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md). `yao-meta-skill` is prompt/guidance text only; it executes no code and takes no part in credential handling.

Report vulnerabilities privately as described in [SECURITY.md](../../SECURITY.md). Chinese reference: [数据与安全](../data-and-security.md).
