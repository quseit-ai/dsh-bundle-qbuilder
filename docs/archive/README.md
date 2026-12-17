# 历史归档

本目录保存已经完成其阶段性使命的设计稿与实施计划。它们对理解当时的取舍仍有价值，但**不是现状依据**：其中的包名、路径、命令、配置键与界面方案可能已不存在或被取代。每个文件顶部都有状态横幅，正文保持原样以便追溯。

现行文档见 [docs/README.md](../README.md)，架构现状见 [architecture.md](../architecture.md)。

| 归档文件 | 原始日期 | 状态 | 说明 |
| --- | --- | --- | --- |
| [specs/2026-11-04-multi-plugin-monorepo-design.md](specs/2026-11-04-multi-plugin-monorepo-design.md) | 2026-11-04 | 历史设计 | pnpm workspace + `plugins/` + catalog 的由来；当时插件目录为 `plugins/qbuilder/`，后有改名与合并 |
| [plans/2026-11-04-multi-plugin-monorepo.md](plans/2026-11-04-multi-plugin-monorepo.md) | 2026-11-04 | 已完成实施计划 | 上述改造的一次性执行步骤 |
| [specs/2026-11-05-dsh-quseit-agent-restructure-design.md](specs/2026-11-05-dsh-quseit-agent-restructure-design.md) | 2026-11-05 | 历史设计 | 单包多组件重组的核心决策与源码依据，仍是现行结构的基础；新增图标/元数据/文档布局不在其中 |
| [plans/2026-11-05-dsh-quseit-agent-restructure.md](plans/2026-11-05-dsh-quseit-agent-restructure.md) | 2026-11-05 | 已完成实施计划 | 重组的一次性执行步骤 |
| [specs/2026-11-05-dsh-skill-studio-design.md](specs/2026-11-05-dsh-skill-studio-design.md) | 2026-11-05 | 历史设计 | 技能工作室初版设计；之后新增内置 `yao-meta-skill`、内联进度、主题适配与 Windows 写入修复 |
| [plans/2026-11-05-dsh-skill-studio.md](plans/2026-11-05-dsh-skill-studio.md) | 2026-11-05 | 已完成实施计划 | 技能工作室落地过程（约 4000 行），仅供追溯 |
| [legacy-plugin-docs/DESIGN.chat-tools.zh.md](legacy-plugin-docs/DESIGN.chat-tools.zh.md) | 2026-10-30 基线 | 已过时 | 早期 `dshx-plugin-skill-store` / `dshx-skill-pack` 多包阶段的聊天工具设计；旧包名与 `src/tools.ts` 等路径已不存在，功能已并入 `src/store/` |
| [legacy-plugin-docs/UI_REVAMP_PLAN.zh.md](legacy-plugin-docs/UI_REVAMP_PLAN.zh.md) | 2026-10-20 修订 | 已过时 | 早期自建 Cordis 登录墙、多客户端包与 UI 改造方案；登录墙与多客户端包后来已移除，现状并非按本文实施 |

## 为什么归档而不是删除

- 设计稿记录了当时的约束、备选与否决理由，对后续判断有参考价值。
- 实施计划里含有当时的验证数据与踩坑记录，但其中的代码片段与命令不要重放。
- 旧插件文档含有内部站点早期方案与默认配置，只应留在内部仓库；若仓库对外开源，需先脱敏或移除。
