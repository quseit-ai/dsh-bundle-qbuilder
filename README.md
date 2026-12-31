# dsh-site-plugins

[![CI](https://github.com/quseit-ai/dsh-bundle-qbuilder/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/quseit-ai/dsh-bundle-qbuilder/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[English](README.en.md) | 中文

QUSEIT 站点定制的 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 插件 monorepo：pnpm workspace，一个插件一个子包（一个包内可含多个可在插件管理器里按行启停的组件），依赖版本全部收敛在根 `pnpm-workspace.yaml` 的 catalog。包默认 `private: true`，以仓库构建的 tarball / GitHub Release 附件分发。

> **定位说明**：本仓库是 QUSEIT 官方站点插件，默认连接 QUSEIT SaaS（`https://api.quseit.cn`）；SaaS 后端、账号服务与运营平台不在本仓库内。外部部署请按 [配置参考](docs/configuration.md) 替换平台地址、组织码与品牌（`auth`）配置后再使用。

> 仓库目录名沿用历史 `dsh-bundle-qbuilder`；根包名是 `dsh-site-plugins`。旧包名的迁移步骤见 [docs/migrations.md](docs/migrations.md)。

## 界面预览

![技能工作室：对话式编译 SKILL.md，右侧实时显示五个维度的覆盖率](docs/assets/screenshots/skill-studio.png)

## 插件

| 目录 | 包 | 说明 |
| --- | --- | --- |
| [`plugins/quseit-agent/`](plugins/quseit-agent/README.md) | `dsh-quseit-agent` | QUSEIT 技能中心：技能商店（官方托管 / 私有部署）+ 智空间 + 技能工作室，单包三行按组件启停；不替换 DSH 侧栏 Logo 与标题 |

## 快速开始

要求 Node.js ≥ 22.18、pnpm ≥ 10（`packageManager` 固定 `pnpm@11.28.5`）。以下命令在仓库根执行：

```sh
pnpm install          # prepare 会为各插件跑一次 bundle
pnpm run bundle       # 全部插件构建
pnpm run check        # 全部插件 tsc
pnpm run test         # 全部插件单测（无需 DSH）
pnpm run verify       # 校验包元数据、图标、导出目标与 vendored 预设
pnpm run pack:all     # 各插件 pnpm pack，tarball 落在各自插件目录
```

单测与类型检查不需要 DSH。e2e 需要本机已安装的 `dsh` profile 与 deepseek-harness 检出，且被测的是 harness 检出里的副本，改了本仓库后要先同步；步骤见[开发指南](docs/development.md#本地验证与-e2e)。

## 兼容性

| 项目 | 状态 |
| --- | --- |
| 声明范围（`engines.dsh` / peers） | `>=0.2.1-rc.1 <0.4.0-rc.2`；包含 0.2.x–0.3.x 与 0.4.0 的预发布（至 rc.1），排除 0.4.0-rc.2 及之后版本 |
| 当前开发基线（catalog） | `0.4.0-rc.1` 系列；`cordis` `4.3.0`、`schemastery` `3.21.0`、`zod` `4.6.6`、`react` `^19.3.1` |
| 自动化验证 | 每次 push / PR：Ubuntu + Node 24 上运行 `check`、`test`、`bundle`、`verify` |
| 真实宿主兼容 | 自 `0.2.14` 修复 DSH `0.3.0-rc.2` 的 exact 路由重复准入问题；已在隔离的真实 DSH `0.3.0-rc.2` 宿主上验证商店 `/account`、`/network`、`/account/remembered`、`/status` 返回 200，AgentSpace `/status` 返回 200，工作室路由通过准入（GET 返回 405）；未认证请求保持 401。自 `0.2.17` 兼容 DSH `0.4.0-rc.1`（关联服务键 `:`、`@deepseek-ai/dsh-llm/types`、catalog 对齐 0.4.0-rc.1），已对照 0.4 类型与源码通过 `check` / `test` |
| 真实宿主 e2e / 界面 | 需本机 DSH profile 与 harness 副本，目前不跑在 CI；登录、安装、编译等完整 e2e 与界面仍需目标运行时人工核对；预览截图来自真实 DSH Desktop |

## 结构要点

- **单包多组件**：`dsh-quseit-agent` 一条 patch 三行——`quseit-skill-store`（`/store`，显示名「QUSEIT 技能商店」）与 `quseit-skill-studio`（`/studio`，显示名「QUSEIT 技能工作室」）两个组件行只贡献宿主半边；`quseit-agent` 承载行（显示名「QUSEIT 技能中心」）使用精确包名，唯一贡献浏览器 bundle，并注册内置 `yao-meta-skill`。浏览器界面按 `plugin-inventory` 行状态动态挂载；插件不再替换 DSH 侧栏 Logo 与标题，本地插件发布通过对话命令 `/quseit-plugin-publish-to-hub`（或 `publish_plugin_to_store` 工具）触发。
- **正式包基线**：插件带 `engines.dsh`、仓库元数据、图标、双语 locale、README、CHANGELOG、LICENSE 与测试；`pnpm run verify` 与 CI 强制检查。新增插件按同一基线创建，步骤与清单见[开发指南](docs/development.md#新增插件)。
- **共享客户端构建预设**：`tools/client-bundle/` 是从 deepseek-harness vendor 的副本，真实基线、已知差异与同步校验见 [tools/client-bundle/upstream.json](tools/client-bundle/upstream.json) 和[开发指南](docs/development.md#vendored-client-构建预设)。

## 文档

| 文档 | 内容 |
| --- | --- |
| [文档索引](docs/README.md) · [English index](docs/en/README.md) | 全部现行文档与历史归档入口；配置、数据与安全、开发、发布的英文版 |
| [架构](docs/architecture.md) | 仓库布局、单包多组件、宿主/浏览器半边、构建产物 |
| [配置参考](docs/configuration.md) | 三行插件的全部配置键、默认值、`brand.yml`、网络覆盖 |
| [数据与安全](docs/data-and-security.md) | 本地落盘、存储域与凭据引用、出站网络、清理建议 |
| [开发指南](docs/development.md) | 日常命令、新增插件、上游版本纪律、e2e 同步、vendored 预设维护 |
| [发布指南](docs/release.md) | 版本与 CHANGELOG、发布检查、打包、CLI/桌面端交付与回滚 |
| [迁移说明](docs/migrations.md) | 旧包名 `dsh-bundle-qbuilder` / `dsh-quseit-store` 到当前包 |
| [插件 CHANGELOG](plugins/quseit-agent/CHANGELOG.md) | `dsh-quseit-agent` 版本变更 |
| [English README](README.en.md) | 英文仓库入口与安装/发布概览 |
| [参与贡献](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) · [支持](SUPPORT.md) | 社区协作规范与求助渠道 |
| [第三方声明](THIRD_PARTY_NOTICES.md) | vendored 与随包第三方组件的版权、版本与许可文本位置 |
| [历史归档](docs/archive/README.md) | 已完成的设计稿与实施计划，仅作追溯，不作为现状依据 |

## 许可与安全

插件与文档以 [MIT](LICENSE) 发布（每个插件目录各带一份 `LICENSE` 随 tarball 分发）。随包内置的 `yao-meta-skill`、运行时依赖，以及仓库中 vendored 的构建预设属于第三方组件，版权与许可文本见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。漏洞与敏感信息请按 [SECURITY.md](SECURITY.md) 通过 GitHub 私下漏洞报告提交。

## 参与贡献

- [CONTRIBUTING.md](CONTRIBUTING.md)：开发环境、验证命令、PR 要求、变更记录与第三方声明约定
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)：社区行为准则
- [SUPPORT.md](SUPPORT.md)：获取帮助与报告问题的渠道
- [English README](README.en.md)：英文入口
