# Vendored notice

`SKILL.md` and `references/` are unmodified copies of
[yao-meta-skill](https://github.com/yaojingang/yao-meta-skill) v1.1.0 by Yao Team,
licensed under the MIT License (Copyright (c) 2026 Yao Team). The full upstream
license text is shipped beside this notice as `LICENSE`.

They ship inside `dsh-quseit-agent` so the skill studio can use the same
skill-authoring guidelines without requiring a separate store installation, and
so the skill is registered with the host skill registry.

Vendored on 2026-11-06. To update, replace `SKILL.md` and `references/` with the
upstream release, refresh `LICENSE` if the upstream license changed, and rerun
`pnpm --filter dsh-quseit-agent test`.
