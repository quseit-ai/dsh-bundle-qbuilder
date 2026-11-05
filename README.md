# dsh-site-plugins

Quseit 站点定制 DSH 插件的 monorepo。pnpm workspace，一个插件一个子包
（一个包内可含多个可在插件管理器里按行启停的组件），依赖版本全部收敛在根
`pnpm-workspace.yaml` 的 catalog 里。

## 插件

| 目录 | 包 | 说明 |
| --- | --- | --- |
| `plugins/quseit-agent/` | `dsh-quseit-agent` | 品牌商店 + 技能工作室等多组件单包，插件管理器按行启停（见其目录内 README） |
| `plugins/placeholder/` | `dsh-bundle-placeholder` | 叠加探针 + 新插件活模板 |

## 日常命令（仓库根执行）

```sh
pnpm install        # prepare 会对每个插件跑一次 bundle，首装稍慢属预期
pnpm run bundle     # 全部插件构建（pnpm -r）
pnpm run check      # 全部插件 tsc
pnpm run test       # 全部插件单测（无测试的插件自动跳过）
pnpm run pack:all   # 全部插件打包
```

tarball 落在各**插件目录**（`plugins/<name>/<pkg>-<version>.tgz`），不在仓库根。
单个插件的操作进它的目录执行，或在根用 `pnpm --filter <包名> …`。

## 新增插件（三步）

1. `mkdir plugins/<name>`，从 `plugins/placeholder/` 整目录拷贝起步；
2. 改包名、`name`（bundle 行 id）、`cordis.patch.yml` 的 insert 行；
   依赖一律写 `"catalog:"`，缺的键补进根 `pnpm-workspace.yaml` 的 catalog；
3. 根目录 `pnpm install`，确认 `pnpm -r run check` 全绿。

插件的运行时依赖（`@deepseek-ai/*`、`schemastery`）应声明为 **peerDependencies**，
由 DSH 安装本身提供；只声明在 devDependencies 里会被打进产物。

## 与上游同步（版本纪律）

`devDependencies` 里的 `@deepseek-ai/*` 与 `zod` 必须和目标运行时发布的包**完全同版**
（cordis `4.0.6-alpha.2`、schemastery `3.18.6-alpha.2`、zod `4.4.3`）。版本漂移会让 tsc
同时加载两份同名类型，`pnpm run check` 从秒级退化到分钟级。升级流程：只改根
`pnpm-workspace.yaml` 的 catalog → `pnpm install && pnpm run check` 确认仍秒级。

`tools/client-bundle/` 是从 deepseek-harness（0.2.2-alpha.3）vendor 的客户端打包预设，
各插件共用；上游改产物格式/模块表时整体重新同步该目录。

## 从单插件仓库迁移

本仓库原先只有 `dsh-bundle-qbuilder`，内容已整体移入 `plugins/quseit-store/`，
包名随后更名为 `dsh-quseit-store`（bundle 行 id `dshx-qbuilder` 不变）。

已安装的 profile 需要一次迁移：移除旧的 `dsh-bundle-qbuilder` 依赖，再把
`plugins/quseit-store`（路径或 tarball）按新包名重新安装一次；profile 里
`id: dshx-qbuilder` 的 `config:` 段和 patch 覆盖不受影响。

## 从 dsh-quseit-store 迁移（2026-11）

`plugins/quseit-store` 已并入 `plugins/quseit-agent`：一个包、一条 patch 三行
（`quseit-skill-store` / `quseit-skill-studio` 组件行 + `quseit-agent` 承载行），
桌面端插件管理器可按组件行启停。已安装 profile 迁移一次：卸载 `dsh-quseit-store`，
导入 `dsh-quseit-agent` tarball（`plugins/quseit-agent` 下 `pnpm pack`）。旧行
`dshx-qbuilder` 的 `config:` 段不再对应任何行，品牌/商店配置需在新行下重配一次。

## 环境要求

Node.js ≥ 22.18，pnpm 10+。仓库级设计文档在 `docs/superpowers/`。
