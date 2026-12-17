# Security Policy / 安全策略

## Supported versions / 支持范围

| Version | Supported |
| --- | --- |
| Latest released `0.2.x` of `dsh-quseit-agent` (currently `0.2.13`) | Yes |
| Older versions and local dev builds | No |

This repository is Quseit's site-custom DSH plugin collection. Fixed releases are published as tarballs through GitHub Releases and are not published to public npm. Security fixes target the latest released version only. Report vulnerabilities in DSH itself or upstream packages to their respective maintainers.

## Reporting a vulnerability / 报告漏洞

**Use GitHub Private Vulnerability Reporting:** open the repository's **Security** tab → **Report a vulnerability**. This creates a private Security Advisory visible only to you and the maintainers. Please use this channel for suspected credential leakage, authentication or authorization bypasses, request smuggling, unsafe file writes, or any issue that needs exploit details kept private.

If the private form is unavailable, open a minimal public issue asking the maintainers to provide a private channel, **without** vulnerability details, tokens, passwords, email addresses, internal URLs, or user data. Do not post exploit details publicly.

Please include, when possible:

- affected `dsh-quseit-agent` version and DSH/Desktop version, plus deployment surface (web/CLI profile or Desktop) and OS;
- reproduction steps or a proof of concept, and the security impact;
- whether credentials, SaaS tokens, remembered passwords, stored domain data, or host routes are involved;
- any known mitigation and whether you plan to disclose publicly.

Maintainers will acknowledge the report privately, assess it, and coordinate a fix and disclosure timeline with the reporter. Please give reasonable time for a fix before public disclosure.

## Sensitive areas / 敏感面

- Skill store sessions, remembered sign-in credentials, runtime network origin overrides, and brand/profile configuration. See the Chinese [Data and security guide](docs/data-and-security.md) and [Configuration reference](docs/configuration.md) for storage locations, credential references, outbound endpoints, and cleanup advice.
- Only import tarballs built from trusted sources or downloaded from this repository's GitHub Releases and verified with `SHA256SUMS.txt`.
- Remembered credentials and account sessions are stored host-side; removing the plugin package does not automatically erase DSH storage domains or credential-store entries. Sign out, clear remembered credentials, and revoke sessions before decommissioning a host.
- `tools/client-bundle/` is a vendored build preset from upstream deepseek-harness; its baseline and recorded differences are in [tools/client-bundle/upstream.json](tools/client-bundle/upstream.json) and [tools/client-bundle/LICENSE](tools/client-bundle/LICENSE). The bundled third-party skill and dependencies are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

**中文摘要：** 仅维护 `dsh-quseit-agent` 最新发布的 `0.2.x` 版本。请通过 GitHub 仓库的 **Security → Report a vulnerability** 私下报告漏洞，不要在公开 issue 中披露利用细节、令牌、密码、邮箱、内网地址或用户数据。报告请附插件与 DSH 版本、部署形态、操作系统、复现步骤与影响。涉及凭据、网络设置、存储域或安装清理的部署注意事项见 [数据与安全](docs/data-and-security.md)。
