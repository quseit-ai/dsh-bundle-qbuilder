# dsh-site-plugins

Quseit 站点定制 DSH 插件的 monorepo。pnpm workspace，一个插件一个子包
（一个包内可含多个可在插件管理器里按行启停的组件），依赖版本全部收敛在根
`pnpm-workspace.yaml` 的 catalog 里。

## 插件

| 目录 | 包 | 说明 |
| --- | --- | --- |
| `plugins/quseit-agent/` | `dsh-quseit-agent` | 品牌商店 + 技能工作室等多组件单包，插件管理器按行启停（见其目录内 README） |
| `plugins/placeholder/` | `dsh-bundle-placeholder` | 叠加探针 + 新插件活模板 |

## 单包多组件（quseit-agent 形态）

一个包可以带多个可在插件管理器里按行启停的组件。以 `dsh-quseit-agent` 为例：

| patch 行示例 | 行 `name` | 含义 |
| --- | --- | --- |
| `quseit-skill-store` | `dsh-quseit-agent/store` | 组件行：subpath 入口，只贡献宿主半边 |
| `quseit-skill-studio` | `dsh-quseit-agent/studio` | 组件行 |
| `quseit-agent` | `dsh-quseit-agent` | 承载行：精确包名，唯一贡献 `exports["./client"]` |

要点（源码依据见 `docs/superpowers/specs/2026-11-05-dsh-quseit-agent-restructure-design.md`）：

- **只有精确包名行贡献浏览器 bundle**，subpath 行是纯宿主行；一个包只有一个 client bundle。
- 组件 UI 的启停由 `src/client/enablement.ts` 读 `plugin-inventory` 行状态决定，
  `plugin-manager/changed` 事件驱动挂/卸；清单读不到时保守全挂。
- 行显示名/描述：每个 specifier 独占一个 locale 目录（`locale/`、`store/locale/`…），
  文件名只能是语言 id（`en.json`/`zh.json`），内容为 `{ "meta": { "title", "description" } }`。
- 加组件 = 加一条 subpath 入口 + patch 行 + locale 目录 + 客户端组件表一行。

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
发布前记得升 `package.json` 版本：同名同版本的 tarball 会被安装器/管理器缓存。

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

## 本地验证（web / 桌面）

单测与类型检查不需要 DSH：`pnpm run check && pnpm run test`。

**web e2e 不读本仓库**：`plugins/quseit-agent/e2e/run-e2e.mjs` 启动的 web profile
（`~/.dsh/profiles/web`）链接的是 deepseek-harness 检出里的副本
`custom/dsh-bundle-qbuilder`。改了本仓库后要先同步再跑 e2e：

```sh
cd plugins/quseit-agent && pnpm pack
# 备份并换新副本（tar 源路径用 POSIX 写法，Git Bash 会把 c: 当远程主机）
mv <副本> <副本>.bak-<date> && mkdir <副本>
tar -xzf /c/.../dsh-quseit-agent-<ver>.tgz --strip-components=1 -C <副本>
mv <副本>.bak-<date>/node_modules <副本>/node_modules
# profile package.json 的依赖名改为 dsh-quseit-agent 后 pnpm install
node e2e/run-e2e.mjs
```

e2e 覆盖宿主与 HTTP 行为；浏览器侧的按行启停需在管理界面人工核对。

**桌面端**由 Electron 托管（`%LOCALAPPDATA%\dshx-desktop\profiles\desktop`），
不能 `dsh plugin` 直接装：在应用内插件管理器导入 tarball。每次改动先升
`package.json` 版本——管理器会缓存同版本 tgz，装到旧内容会表现成"改动没生效"。

## 从单插件仓库迁移（历史）

> 该节的 `plugins/quseit-store` 已于 2026-11 并入 `plugins/quseit-agent`，见下节。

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
