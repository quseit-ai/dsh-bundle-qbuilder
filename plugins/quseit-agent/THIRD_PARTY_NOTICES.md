# Third-Party Notices for `dsh-quseit-agent`

`dsh-quseit-agent` itself is MIT-licensed (see [LICENSE](LICENSE), Copyright (c) 2026 Quseit). Its distributed tarball includes or bundles the following third-party material under separate licenses and copyrights.

| Component | Version | Copyright | License | Shipped license text | Role |
| --- | --- | --- | --- | --- | --- |
| `yao-meta-skill` | 1.1.0 | (c) 2026 Yao Team | MIT | `skills/yao-meta-skill/LICENSE` | Upstream `SKILL.md` and `references/` bundled as prompt guidance and a host skill; see `skills/yao-meta-skill/NOTICE.md` |
| `fflate` | 0.8.3 | (c) 2026 Arjun Barrett | MIT | `licenses/fflate.LICENSE` | Bundled into `lib/store.js` for skill archive packing/extraction |
| `js-yaml` | 4.3.2 | (c) 2011-2015 Vitaly Puzrin | MIT | `licenses/js-yaml.LICENSE` | Bundled into host entries for `brand.yml` and skill frontmatter parsing |
| `zod` | 4.4.3 | (c) 2025 Colin McDonnell | MIT | `licenses/zod.LICENSE` | Bundled into `lib/store.js` for storage-domain record schemas |

`yao-meta-skill` source: <https://github.com/yaojingang/yao-meta-skill>. The repository's vendored build tooling under `tools/client-bundle/` is not part of this package; see the repository [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).

When updating a dependency or the bundled skill, update the version, copyright, notice table, and shipped license text together.
