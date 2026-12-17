# Third-Party Notices

`dsh-quseit-agent` and the rest of this repository are licensed under the MIT License (see [LICENSE](LICENSE), Copyright (c) 2026 Quseit). They include or vendor the following third-party material. Each component remains under its own license and copyright.

## Runtime package `dsh-quseit-agent`

The published tarball bundles the following MIT-licensed components. Their full license texts are shipped inside the package under `licenses/` and `skills/yao-meta-skill/LICENSE`, and are listed in [plugins/quseit-agent/THIRD_PARTY_NOTICES.md](plugins/quseit-agent/THIRD_PARTY_NOTICES.md).

| Component | Version | Copyright | License | Location in package |
| --- | --- | --- | --- | --- |
| `yao-meta-skill` | 1.1.0 | (c) 2026 Yao Team | MIT | `skills/yao-meta-skill/LICENSE` (upstream `SKILL.md` and `references/`) |
| `fflate` | 0.8.3 | (c) 2026 Arjun Barrett | MIT | `licenses/fflate.LICENSE` |
| `js-yaml` | 4.3.2 | (c) 2011-2015 Vitaly Puzrin | MIT | `licenses/js-yaml.LICENSE` |
| `zod` | 4.4.3 | (c) 2025 Colin McDonnell | MIT | `licenses/zod.LICENSE` |

`yao-meta-skill` source: <https://github.com/yaojingang/yao-meta-skill> (declared MIT in its `SKILL.md` frontmatter; upstream license blob sha `766e4f1459a29c3d249fe5e000c39e963d512f23`).

## Repository-only vendored build preset

`tools/client-bundle/` contains a modified copy of the internal client build preset from [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) at tag `dsh-v0.2.2-alpha.3` (commit `05b1cae8db6e674c5685101494d4eec24652424a`), Copyright (c) 2026 DeepSeek, MIT License. The upstream license text is shipped as [tools/client-bundle/LICENSE](tools/client-bundle/LICENSE); the exact file mapping and local differences are recorded in [tools/client-bundle/upstream.json](tools/client-bundle/upstream.json).

This preset is development-only build tooling. It is not included in the `dsh-quseit-agent` tarball.

## Scope notes

- This table covers code and content copied or bundled by this repository. Transitive dependencies installed by pnpm during development are governed by their own package licenses in the pnpm store and are not vendored into this repository.
- When updating a vendored component, update its upstream license file and this notice together; review [docs/development.md](docs/development.md) for the preset resync procedure.
