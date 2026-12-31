# Development guide (English)

This is the English adaptation of the Chinese [development guide](../development.md); the Chinese page is more detailed about historical and e2e context.

## Requirements

- Node.js ≥ 22.18 (declared in `engines.node`; CI uses Node 24)
- pnpm ≥ 10; root `packageManager` pins `pnpm@11.28.5`
- Unit tests and type checks need no DSH installation. Live e2e requires a local `dsh` command, an installed web profile, and a deepseek-harness checkout.

## Everyday commands (from repository root)

```sh
pnpm install          # frozen lockfile; each plugin's prepare runs bundle once
pnpm run check        # tsc --noEmit for every plugin
pnpm run test         # node --test; currently 184 tests in dsh-quseit-agent
pnpm run bundle       # tsdown build into each plugin's lib/
pnpm run verify       # package baseline + vendored preset integrity
pnpm run pack:all     # pnpm pack per plugin; tarballs land in each plugin directory (gitignored)
```

Run `pnpm run verify` after `install` or `bundle` because it checks built export targets. `.github/workflows/ci.yml` runs `pnpm install --frozen-lockfile`, `check`, `test`, `bundle`, and `verify` on push/PR. Live e2e is not in CI. For one plugin use its directory or `pnpm --filter dsh-quseit-agent <script>`.

## Adding a new plugin

There is no placeholder package. Create `plugins/<name>/` following the same baseline as `plugins/quseit-agent` (manifest, `tsconfig.json`, `tsdown.config.ts`, tests). A minimal host-only skeleton can be recovered from git history's former `plugins/placeholder/`.

1. `package.json`: `name` (`dsh-<name>` or `dsh-bundle-<name>`), non-empty `description`, `version`, `private: true`, `type: "module"`, `license`, `author`, `repository.directory: "plugins/<name>"`, `homepage`/`bugs`/`keywords`, `engines.node` and `engines.dsh`, `main`, `exports`, `files`, `icon` (relative path ≤ 256 KiB).
2. `cordis.patch.yml`: add an inserted row with a unique `id` and package `name`; point `dsh.bundle.patch` at it. For several independently toggleable components use subpath exports and component rows like `dsh-quseit-agent`.
3. `src/index.ts`: export Cordis plugin `name`, optional `inject`, `Config` schema, and `apply(ctx, config)`. For a browser half, use the shared client preset and declare `exports["./client"]` plus `dsh.client`.
4. Ship `assets/` icon and `./icon`; each toggleable specifier gets its own locale directory (`en.json`, `zh.json`; language-id filenames only; non-empty `meta.title`/`meta.description`). Add `README.md`, `README.en.md`, `CHANGELOG.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, tests.
5. New dependencies use `"catalog:"` in the plugin and a catalog key in root `pnpm-workspace.yaml`. Host-provided `@deepseek-ai/*` and `schemastery` belong in both `peerDependencies` (literal range) and `devDependencies` (`catalog:`). Host dependencies declared only in devDependencies would be bundled or fail at runtime.
6. Run `pnpm install && pnpm run check && pnpm run test && pnpm run bundle && pnpm run verify`.

`scripts/verify-packages.mjs` enforces for every plugin directory: non-empty `description`/`license`/`author`, `engines.node` and `engines.dsh`, `repository.directory`, `README.md`/`README.en.md`/`CHANGELOG.md`/`LICENSE`/`THIRD_PARTY_NOTICES.md`, a bounded supported `icon`, existing `dsh.bundle.patch`, `dsh.client` requiring `exports["./client"]`, all export targets and literal `files` entries existing, and locale directories containing only valid language-id `.json` files with `meta` fields.

## Upstream version policy

- The root `pnpm-workspace.yaml` catalog is the single source of dependency versions. Plugins use `"catalog:"` in dependencies/devDependencies; runtime `peerDependencies` stay literal ranges.
- The catalog currently tracks the `0.4.0-rc.1` generation (most `@deepseek-ai/dsh-*` use `^0.4.0-rc.1`; `@deepseek-ai/cordis` is `4.3.0`, `@deepseek-ai/schemastery` is `3.21.0`, `zod` is fixed at `4.6.6`, `react` / `react-dom` are `^19.3.1`, `@types/react` is `~19.3.4`). DSH type packages in devDependencies must match the target runtime; drift makes tsc load duplicate types and slow `pnpm run check` from seconds to minutes (`zod` must also match the version `@deepseek-ai/dsh-storage-domain` depends on, or the storage-domain schema types mismatch).
- To upgrade the runtime: change only the catalog → `pnpm install && pnpm run check` → run live e2e and manual UI checks on the target DSH/Desktop → update every plugin's `engines.dsh` and peer ranges → release. Do not upgrade a single runtime package casually.
- Declared range: since `0.2.17`, `engines.dsh` and dsh peers are `>=0.2.1-rc.1 <0.5.0-0` (`0.2.14`–`0.2.16` used `<0.4.0-0`). The development catalog is aligned with DSH `0.4.0-rc.1` and the runtime supports 0.2.x–0.4.x: DSH 0.3 webServer pre-authorizes exact routes and passes the admitted `peer` as the third handler argument, so plugin routes must use `admitRoute(ctx, req, res, peer)` from `src/shared/route-admission.ts` and call the legacy `ctx.connection.admit(req)` only when no `peer` is supplied (0.2.x; calling the old path on 0.3 throws `cannot get property "connection.authentication" without inject`, which turns into an empty HTTP 400). Since 0.4, Cordis associated service keys use `:` (the client `inject` uses `remote:pluginInventory` while property access stays `ctx.remote.pluginInventory`), `ctx.on` / `ctx.once` take `EventOptions` as the third argument, the timer service is `std:timer`, and LLM type augmentations live on `@deepseek-ai/dsh-llm/types`. Route admission was verified on an isolated real `0.3.0-rc.2` host; `0.4.0-rc.1` was checked against its package types and sources with `pnpm run check` / `test`, while full sign-in, install, compile e2e and desktop UI still need manual checks on the target runtime. Dependabot ignores `@deepseek-ai/*` and `zod`; runtime upgrades remain manual migrations (the automated 0.3.0-rc.1 catalog bump failed type checking and was closed).
- DSH checks `engines.dsh` alone when present, otherwise individual `@deepseek-ai/dsh*` peers. Keep both declarations consistent.

## Local verification and e2e

`pnpm run check && pnpm run test` needs no DSH. The 24 test files under `plugins/quseit-agent/test/` cover defaults, tools, commands, routes, build output, client enablement, and the vendored skill.

**Web e2e does not read this repository directly:** `plugins/quseit-agent/e2e/run-e2e.mjs` boots the installed `dsh` web profile (`~/.dsh/profiles/web`), whose dependency links to `custom/dsh-bundle-qbuilder` inside a deepseek-harness checkout. The code under test comes from that copy. After changes, pack and sync it first:

```sh
cd plugins/quseit-agent && pnpm pack
# Back up and replace the copy (use a POSIX source path in Git Bash).
mv <copy> <copy>.bak-<date> && mkdir <copy>
tar -xzf /c/.../dsh-quseit-agent-<ver>.tgz --strip-components=1 -C <copy>
mv <copy>.bak-<date>/node_modules <copy>/node_modules
# Set the profile package.json dependency name to dsh-quseit-agent, then pnpm install
node e2e/run-e2e.mjs
```

E2E covers host and HTTP behavior; row toggling, themes, and UI interaction are still manual checks. Because it needs a real host and local profile, it is not part of CI.

## Vendored client build preset

`tools/client-bundle/` is copied from the internal deepseek-harness client preset, which upstream does not publish as a standalone package. Provenance is machine-readable in [tools/client-bundle/upstream.json](../../tools/client-bundle/upstream.json):

- Baseline tag `dsh-v0.2.2-alpha.3`, commit `05b1cae8db6e674c5685101494d4eec24652424a`, vendored 2026-11-04.
- Seven mapped files: `tsdown.client.ts`, `modules/src/assets.ts`, `modules/src/client/manifest.ts` (22-line excerpt exposing only `optionalStringArray`), `scripts/{bundle-input-isolation,client-build-environment,experimental-package-policy}.ts`, and `web/src/platform.ts`.
- Recorded differences from that tag: five files are byte-identical; `tsdown.client.ts` rewrites relative imports and adds a provenance header, lacks `util-time` and `dsh-commands/builtin` in `INLINE_SAFE`, and lacks the intermediate bundle's `process.env.NODE_ENV` define; `manifest.ts` is an excerpt. These differences are kept as-is pending upstream review and target-runtime verification. The upstream MIT license ships as [tools/client-bundle/LICENSE](../../tools/client-bundle/LICENSE) and is listed in [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).

Checks:

```sh
pnpm run verify:client-bundle                                      # local integrity against upstream.json hashes
node tools/client-bundle/verify.mjs --upstream <harness checkout>  # additionally report drift vs recorded baseline tag
```

`--upstream` hashes the checkout's working tree, not a git ref; switch that checkout to the tag/commit under comparison first. Without a checkout, CI only runs the integrity check. Drift is a signal to review artifact format, platform module table, and experimental policy—not an automatic upgrade. A quseit fork checkout at `0.2.2-rc.5` already reports drift for two of seven files.

Resync procedure:

1. Check out the target harness commit and run `--upstream` to see changed files.
2. Copy mapped files into `tools/client-bundle/`, keeping import rewrites (`../../scripts/…` → `./scripts/…`) and the manifest excerpt limited to functions the preset actually calls.
3. Update tag, commit, `localSha256`, `upstreamSha256`, and notes in `upstream.json`.
4. Run `pnpm run bundle && pnpm run check && pnpm run test && pnpm run verify`, then verify on the target DSH runtime (including e2e/manual UI checks).

## Dependency updates

Dependabot opens weekly grouped PRs for GitHub Actions and non-breaking dev/build dependency updates. It ignores `@deepseek-ai/*` and `zod` entirely, holds `tsdown` (0.x minor bumps can change bundle output), and ignores major bumps of React, TypeScript, js-yaml, and Node type packages. Always let CI finish and review lockfile changes; release notes and `THIRD_PARTY_NOTICES.md` plus `licenses/` copies must be updated when resolved dependency versions change (see `PR #6`: fflate 0.8.4, js-yaml 4.3.3).

Related: [Architecture (Chinese)](../architecture.md) · [Configuration](configuration.md) · [Data and security](data-and-security.md) · [Release](release.md) · [Contributing](../../CONTRIBUTING.md).
