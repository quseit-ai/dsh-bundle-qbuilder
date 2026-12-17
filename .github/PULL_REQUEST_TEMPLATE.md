## Summary

<!-- What problem does this solve and what changed? Link related issues. -->

Fixes #

## Type of change

- [ ] Bug fix
- [ ] New feature or behavior change
- [ ] Documentation / repository tooling / CI only
- [ ] Third-party dependency, vendored skill, or build preset update

## Verification

<!-- Paste commands you ran and their results; include runtime versions for manual/e2e checks. -->

- [ ] `pnpm run check`
- [ ] `pnpm run test`
- [ ] `pnpm run bundle`
- [ ] `pnpm run verify`
- [ ] Runtime/e2e verified (state DSH/Desktop version and surface) or not applicable
- [ ] Browser-side row toggling/UI checked manually or not applicable

## Checklist

- [ ] User-visible changes are listed under `[Unreleased]` in `plugins/quseit-agent/CHANGELOG.md` and docs/config/data-security guides are updated where needed.
- [ ] New behavior or regressions have tests.
- [ ] No secrets, tokens, passwords, remembered credentials, private keys, personal data, or internal-only information are included in code, tests, fixtures, logs, or screenshots.
- [ ] Generated artifacts (`lib/`, `node_modules/`, `*.tgz`, `dist/`) are not committed.
- [ ] New or updated third-party code/content is compatible with MIT distribution and `THIRD_PARTY_NOTICES.md` plus shipped license texts are updated.
- [ ] If `tools/client-bundle/` changed or upstream drift was reviewed, `tools/client-bundle/upstream.json` and the development guide were updated.
- [ ] I agree my contribution is provided under the repository's MIT License and I have the right to submit it.

## Notes for reviewers

<!-- Risks, follow-ups, screenshots (sanitized), or areas needing extra attention. -->
