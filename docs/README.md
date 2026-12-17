# 文档索引

[English guides](en/README.md) · 中文

仓库根目录 `README.md` 是入口；本目录只放面向维护者与部署者的**现行**文档。历史设计稿与实施计划单独归档，不作为现状依据。配置、数据与安全、开发、发布已有英文版（`docs/en/`）；架构与迁移文档暂为中文。

## 现行文档

| 文档 | 内容 |
| --- | --- |
| [架构](architecture.md) | 仓库布局、`dsh-quseit-agent` 单包多组件结构、宿主/浏览器半边、构建产物 |
| [配置参考](configuration.md) | 三行插件配置键与默认值、`brand.yml` 键、网络覆盖与配置覆盖规则 |
| [数据与安全](data-and-security.md) | 本地落盘位置、存储域与凭据引用、出站网络、登录与记住密码、清理建议 |
| [开发指南](development.md) | 环境与命令、新增插件、上游版本纪律、e2e 同步、vendored 客户端构建预设的基线与校验 |
| [发布指南](release.md) | 版本号与 CHANGELOG、打包与分发、桌面端导入、发布检查清单 |
| [迁移说明](migrations.md) | 旧包名 `dsh-bundle-qbuilder` / `dsh-quseit-store` 到 `dsh-quseit-agent` 的一次性迁移 |
| [插件包 README](../plugins/quseit-agent/README.md) · [English](../plugins/quseit-agent/README.en.md) | `dsh-quseit-agent` 的组件、安装、配置概览与开发命令 |
| [插件 CHANGELOG](../plugins/quseit-agent/CHANGELOG.md) | `dsh-quseit-agent` 版本变更记录 |
| [English README](../README.en.md) | 英文仓库入口 |
| [SECURITY.md](../SECURITY.md) | 漏洞报告渠道与敏感信息提醒（中英） |
| [CONTRIBUTING.md](../CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) · [SUPPORT.md](../SUPPORT.md) | 贡献流程、行为准则与支持渠道 |
| [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) | 第三方组件清单与许可文本位置 |

## 历史归档

旧文档已迁到 [docs/archive/](archive/README.md)，文件顶部都有状态横幅：

- `archive/specs/`：2026-11-04/05 的 monorepo、单包多组件、技能工作室设计记录。
- `archive/plans/`：对应的实施计划，仅作追溯，不要按步骤重放。
- `archive/legacy-plugin-docs/`：早期 `dshx-*` 多包阶段的聊天工具设计与 UI 改造方案，包名与路径多已不存在。

## 维护约定

- 现状变化先改本目录的现行文档与插件 README；设计决策可另写 ADR/设计稿，但不要让它替代现行文档。
- 历史文档只加横幅、不重写正文；需要更正的事实在现行文档里说明并链接归档。
- 内部地址、默认站点配置与部署细节只留在内部仓库；对外开源前需另行脱敏与翻译。
