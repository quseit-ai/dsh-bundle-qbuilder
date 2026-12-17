# Contributing

Thanks for considering a contribution to `dsh-bundle-qbuilder` / `dsh-quseit-agent`. This guide applies to issues, discussions, documentation, tests, and code changes.

## Before you start

- For bugs, include the plugin version, DSH runtime version, deployment surface (DSH CLI/web profile or Desktop), OS, reproduction steps, and sanitized logs. Use the bug report template.
- For larger changes, open an issue or draft PR first so the approach can be agreed before significant work.
- **Never paste tokens, passwords, remembered credentials, private keys, internal URLs, or personal data into issues, PRs, logs, or screenshots.** Report security problems privately as described in [SECURITY.md](SECURITY.md).
- Behavior is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Development setup

Requirements: Node.js ≥ 22.18 and pnpm ≥ 10 (the repository pins `pnpm@11.28.5` via `packageManager`).

```sh
pnpm install            # frozen-lockfile friendly; prepare builds plugins
pnpm run bundle         # tsdown build for the workspace packages
pnpm run check          # TypeScript checks
pnpm run test           # node --test unit tests; no DSH installation needed
pnpm run verify         # package baseline + vendored preset integrity
```

Run `pnpm run verify` after `pnpm install` or `pnpm run bundle` because it checks built export targets. Tests and build outputs are generated; do not commit `lib/`, `node_modules/`, `*.tgz`, or a local `dist/`.

Detailed design and configuration guides under [`docs/`](docs/README.md) are currently written in Chinese; the [English root README](README.en.md) and [plugin README](plugins/quseit-agent/README.en.md) cover the main concepts and commands. Documentation fixes, English translations, and corrections are welcome.

## Making changes

- Keep changes scoped and consistent with the existing TypeScript style (ESM, `.ts` extensions in imports, `node:test` for plugin tests, no new runtime dependency without discussion).
- All dependency versions live in the root `pnpm-workspace.yaml` catalog; plugin `dependencies` / `devDependencies` reference `"catalog:"`. Host-provided `@deepseek-ai/*` and `schemastery` packages belong in both `peerDependencies` (literal range) and `devDependencies` (`catalog:`).
- When changing plugin runtime behavior, routes, configuration keys, storage, credentials, or network calls, update the relevant docs (`docs/configuration.md`, `docs/data-and-security.md`, `plugins/quseit-agent/README*.md`, `CHANGELOG.md`) and tests together.
- Add user-visible changes under `[Unreleased]` in [plugins/quseit-agent/CHANGELOG.md](plugins/quseit-agent/CHANGELOG.md); do not bump the released version in an ordinary PR unless a maintainer asks for a release prep change.
- Do not copy third-party code or content without updating [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and shipping the applicable license text. The vendored preset in `tools/client-bundle/` must be updated together with `tools/client-bundle/upstream.json`.

### Vendored client preset

`tools/client-bundle/` is a recorded copy of an internal deepseek-harness build preset; see [docs/development.md](docs/development.md#vendored-client-构建预设). `pnpm run verify:client-bundle` checks local integrity. To compare against a harness checkout, run `node tools/client-bundle/verify.mjs --upstream <checkout>`. Do not reformat or "fix" vendored files without reviewing upstream drift and running the full build plus target-runtime verification.

### End-to-end tests

`pnpm test` does not cover a live DSH host. `plugins/quseit-agent/e2e/run-e2e.mjs` runs against the copy inside a local deepseek-harness checkout; follow the sync procedure in [docs/development.md](docs/development.md#本地验证与-e2e) if you can run it. In your PR, state clearly which checks you ran and which runtime versions you tested; browser-side row toggling is currently a manual check.

## Pull requests

A good PR description explains the problem, the approach, user-visible impact, and verification evidence. Use the pull request template and confirm:

- [ ] `pnpm run check`, `pnpm run test`, `pnpm run bundle`, and `pnpm run verify` pass locally (and CI is green when it runs on GitHub).
- [ ] Tests cover new behavior or regressions; docs/CHANGELOG are updated where user-facing behavior changed.
- [ ] No secrets, credentials, internal-only information, or unrelated generated artifacts are included.
- [ ] Changes are made by you or use compatible third-party material with notices updated.

Maintainers may ask for changes, squash commits, or edit commit messages to keep history readable. CI results and reviewer approval are required before merge; do not force-push to `main`.

## License and contribution terms

By submitting a pull request, issue, or other contribution you agree that your contribution may be distributed under the repository's [MIT License](LICENSE), and that you have the right to submit it. No separate CLA is currently required. Third-party material remains under its own license and must be attributed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Reporting conduct or security issues

- Security: follow [SECURITY.md](SECURITY.md), never open a public issue with exploit details or secrets.
- Conduct: follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) and contact the maintainers privately.
