# 开发指南

## 环境要求

- Node.js ≥ 22.18（根与各插件 `engines.node` 已声明；CI 使用 Node 24）
- pnpm ≥ 10；仓库根 `package.json` 的 `packageManager` 固定为 `pnpm@11.28.5`
- 单测与类型检查不需要安装 DSH；e2e 需要本机有 `dsh` 命令、已安装的 Web profile 与 deepseek-harness 检出

## 首次安装与日常命令

以下命令都在仓库根执行：

```sh
pnpm install          # lockfile 固定；各插件的 prepare 会各跑一次 bundle，首装稍慢属预期
pnpm run check        # pnpm -r run check：各插件 tsc --noEmit
pnpm run test         # pnpm -r run test：node --test，当前运行 dsh-quseit-agent 的测试
pnpm run bundle       # pnpm -r run bundle：tsdown 生成各插件 lib/
pnpm run verify       # 校验包清单/图标/导出目标（verify:packages）与 vendored 预设完整性（verify:client-bundle）
pnpm run pack:all     # 各插件 pnpm pack；tarball 落在各自插件目录（gitignore）
```

`verify` 会检查导出与 `files` 指向的 `lib/` 产物是否存在，因此应在 `pnpm install`（触发 `prepare`）或 `pnpm run bundle` 之后运行。CI 的 `.github/workflows/ci.yml` 在 push / pull_request 上依次执行 `pnpm install --frozen-lockfile`、`check`、`test`、`bundle`、`verify`；e2e 不在 CI 中。

单个插件的操作在它的目录执行，或 `pnpm --filter dsh-quseit-agent <script>`。

## 新增插件

仓库不再保留占位插件模板；新增时在 `plugins/<name>/` 直接按正式包基线创建，可参考 `plugins/quseit-agent` 的清单、`tsconfig.json`、`tsdown.config.ts` 与测试写法（纯宿主最小骨架见 git 历史中已移除的 `plugins/placeholder/`）。

1. `package.json`：`name`（建议 `dsh-<name>` 或 `dsh-bundle-<name>`）、非空 `description`、`version`、`private: true`、`type: "module"`、`license`、`author`、`repository.directory: "plugins/<name>"`、`homepage` / `bugs` / `keywords`、`engines.node` 与 `engines.dsh`、`main`、`exports`、`files`、`icon`（相对路径，≤ 256 KiB）。
2. `cordis.patch.yml`：在 `- insert:` 下加一行，`id` 用站点唯一标识（如 `quseit-<name>`），`name` 为包名；`dsh.bundle.patch` 指向该文件。一个包需要多个可独立启停的组件时，再为组件加 subpath 导出与组件行（见 [架构](architecture.md#dsh-quseit-agent单包多组件)）。
3. `src/index.ts`：导出 Cordis 插件 `name`、可选 `inject`、`Config` schema 与 `apply(ctx, config)`；纯宿主编译配置使用 `tsdown` 的 ESM 输出 `lib/index.js`。需要浏览器半边时接入共享客户端预设并声明 `exports["./client"]` 与 `dsh.client`。
4. 图标放 `assets/` 并导出 `./icon`；每个可切换 specifier 配独立 locale 目录（`en.json`、`zh.json`，仅语言 id 文件名，`meta.title` / `meta.description` 非空）；补 README.md、README.en.md、CHANGELOG、LICENSE、THIRD_PARTY_NOTICES 与测试。
5. 新依赖在插件 `package.json` 写 `"catalog:"`，缺的键补进根 `pnpm-workspace.yaml` 的 catalog；运行时由 DSH 提供的 `@deepseek-ai/*` 与 `schemastery` 必须声明在 `peerDependencies` 并同时在 `devDependencies` 引用 catalog 供类型检查/构建使用。只声明在 devDependencies 的宿主依赖会被打进产物。
6. 根目录 `pnpm install && pnpm run check && pnpm run test && pnpm run bundle && pnpm run verify`，确认全绿。

`scripts/verify-packages.mjs` 强制检查每个插件目录：非空 `description` / `license` / `author`、`engines.node` 与 `engines.dsh`、`repository.directory`、`README.md` / `README.en.md` / `CHANGELOG.md` / `LICENSE` / `THIRD_PARTY_NOTICES.md`、`icon` 文件存在且 ≤ 256 KiB、`dsh.bundle.patch` 目标存在、`dsh.client` 必须配 `exports["./client"]`、所有导出目标与 `files` 字面条目存在、locale 目录只含合法语言 id 的 `.json`。需要浏览器半边时按 `plugins/quseit-agent` 接入共享客户端预设。

## 上游版本纪律

- `pnpm-workspace.yaml` 的 catalog 是全部依赖版本的唯一来源；插件 `dependencies` / `devDependencies` 一律写 `"catalog:"`。`peerDependencies` 是对运行时的契约，保持字面量区间，不进 catalog。
- 当前 catalog 以 `0.4.0-rc.1` 系列为开发基线（`@deepseek-ai/dsh-*` 写作 `^0.4.0-rc.1`，`@deepseek-ai/cordis` 为 `4.3.0`、`@deepseek-ai/schemastery` 为 `3.21.0`），`zod` 固定 `4.6.6`，`react` / `react-dom` 为 `^19.3.1`、`@types/react` 为 `~19.3.4`。`devDependencies` 的宿主类型必须与目标运行时同版；漂移会让 tsc 同时加载两份同名类型，`pnpm run check` 从秒级退化到分钟级（`zod` 还必须与 `@deepseek-ai/dsh-storage-domain` 依赖的版本一致，否则存储域 schema 类型不兼容）。
- 升级运行时：只改根 `pnpm-workspace.yaml` 的 catalog → `pnpm install && pnpm run check` 确认仍秒级 → 在目标 DSH / Desktop 上重跑 e2e 与管理界面人工核对 → 同步更新各 `package.json` 的 `engines.dsh` 与 `peerDependencies` 区间并发布。
- 当前声明范围：`engines.dsh` 与 dsh peers 为 `>=0.2.1-rc.1 <0.5.0-0`（自 `0.2.17`；`0.2.14`–`0.2.16` 为 `<0.4.0-0`）。开发 catalog 已对齐 DSH `0.4.0-rc.1`，运行时兼容 0.2.x–0.4.x：0.3 的 WebServer 会先完成 exact 路由鉴权并把 `peer` 作为第三参数传给 handler，插件路由必须用 `src/shared/route-admission.ts` 的 `admitRoute(ctx, req, res, peer)`，仅在 0.2.x 没有 `peer` 时才调用旧 `ctx.connection.admit(req)`（0.3 下重复调用会抛 `cannot get property "connection.authentication" without inject`，表现为空响应 400）；0.4 起 Cordis 关联服务键用 `:`（客户端 `inject` 用 `remote:pluginInventory`，属性访问仍写 `ctx.remote.pluginInventory`）、`ctx.on` / `ctx.once` 第三参数为 `EventOptions`、timer 服务为 `std:timer`、LLM 类型增强写在 `@deepseek-ai/dsh-llm/types`。已在隔离的真实 `0.3.0-rc.2` 宿主验证路由准入；`0.4.0-rc.1` 已按其包类型与源码核对并通过 `pnpm run check` / `test`，登录、安装、编译完整 e2e 与桌面端界面仍需在目标环境人工核对。`engines.dsh` 是显式契约，改它前先有对应运行时的实测结果。
- DSH 在 `engines.dsh` 缺省时才逐个检查 `@deepseek-ai/dsh*` peers；声明 `engines.dsh` 后以它为准，因此两者要保持一致。

## 本地验证与 e2e

单测与类型检查不需要 DSH：`pnpm run check && pnpm run test`。`dsh-quseit-agent` 的 24 个测试文件在 `plugins/quseit-agent/test/`，覆盖配置默认值、工具/命令/路由、构建产物、客户端 enablement 状态与 vendored 技能等。

**web e2e 不读本仓库**：`plugins/quseit-agent/e2e/run-e2e.mjs` 启动本机已安装的 `dsh` web profile（`~/.dsh/profiles/web`），该 profile 的依赖链接到 deepseek-harness 检出里的副本 `custom/dsh-bundle-qbuilder`。被测代码来自那个副本，不是本检出；改了本仓库后必须先同步再跑：

```sh
cd plugins/quseit-agent && pnpm pack
# 备份并换新副本（tar 源路径用 POSIX 写法，Git Bash 会把 c: 当远程主机）
mv <副本> <副本>.bak-<date> && mkdir <副本>
tar -xzf /c/.../dsh-quseit-agent-<ver>.tgz --strip-components=1 -C <副本>
mv <副本>.bak-<date>/node_modules <副本>/node_modules
# profile package.json 的依赖名改为 dsh-quseit-agent 后 pnpm install
node e2e/run-e2e.mjs
```

e2e 覆盖宿主与 HTTP 行为（SSE、路由、发布/安装等）；浏览器侧的按行启停、主题与交互需在管理界面人工核对。e2e 需要真实宿主和本机 profile，不放进 CI。

## vendored client 构建预设

`tools/client-bundle/` 是从 deepseek-harness vendor 的客户端打包预设，上游未将其作为公开包发布，因此按相对路径整体复制。基线记录在 [tools/client-bundle/upstream.json](../tools/client-bundle/upstream.json)：

- 基线：上游 tag `dsh-v0.2.2-alpha.3`，commit `05b1cae8db6e674c5685101494d4eec24652424a`（2026-11-04 vendor）。
- **7 个文件映射**：`tsdown.client.ts` ← `packages/client/tsdown.client.ts`；`modules/src/assets.ts` ← `packages/client/modules/src/assets.ts`；`modules/src/client/manifest.ts` ← `packages/client/modules/src/client/manifest.ts`（仅摘取 `optionalStringArray` 的 22 行）；`scripts/{bundle-input-isolation,client-build-environment,experimental-package-policy}.ts` ← 上游 `scripts/` 同名文件；`web/src/platform.ts` ← `packages/client/web/src/platform.ts`。
- **与该 tag 的已知差异**（由校验脚本记录，不隐瞒为"原样副本"）：5 个文件逐字节相同；`tsdown.client.ts` 改了导入相对路径与头部注释，且相对该 tag 少了 `INLINE_SAFE` 中的 `util-time`、`dsh-commands/builtin` 两项，也少了中间 bundle 的 `process.env.NODE_ENV` define；`manifest.ts` 是摘取而非整文件。这些差异先按原样保留，是否补齐或重新同步需对照上游变更与目标运行时验证后再决定。上游许可证全文随附在 `tools/client-bundle/LICENSE`，第三方清单见仓库根 `THIRD_PARTY_NOTICES.md`。
- **本仓库追加的本地差异**：`tsdown.client.ts` 的 banner、footer 与两个样式加载器改为委托同目录的 `client-styles.ts`（仓库原创，不在 `files` 映射里）。原因是 DSH `0.2.2-rc.2` 的 `client-module-metadata` 变更把样式安装移交给 renderer（读 `meta().stylesheets`），且 Modules 不再删除旧预设注入的 `<style data-plugin>`；`client-styles.ts` 按该契约发布样式描述符，并为忽略 `meta` 的旧运行时保留会自我更新的兜底标签。重新同步上游预设时，若上游已自带该契约，删除委托并还原这三处接线。

校验命令：

```sh
pnpm run verify:client-bundle                                   # 校验 vendor 本地文件仍与 upstream.json 记录的哈希一致
node tools/client-bundle/verify.mjs --upstream <harness 检出目录>  # 另比对上游工作树是否已偏离基线，列出漂移文件并非零退出
```

`--upstream` 读取的是给定检出目录的当前工作树，不是 git ref；要比对某个 tag/commit 请先在该检出切到对应版本（或 `git worktree` 检出）。没有上游检出时 CI 只跑默认完整性校验；上游漂移需在升级时人工检查。2026-12-17 记录：该 tag 之后上游已到 `0.2.3-alpha.3`，本地另有 `0.2.2-rc.5` 的 quseit fork 检出，二者都可能报告漂移，漂移本身不等于必须立即升级，但必须评估产物格式、平台模块表与实验策略变化。

重新同步流程：

1. 在 harness 检出切到目标提交，运行 `--upstream` 查看漂移文件与变更内容。
2. 按映射复制新版本到 `tools/client-bundle/` 对应位置；保留路径改写（上游 `../../scripts/…` → 本地 `./scripts/…`）、`modules/src/client/manifest.ts` 只摘取被预设实际调用的函数。
3. 更新 `upstream.json` 的 tag、commit、每个文件的 `localSha256` / `upstreamSha256` 与 `notes`；若是从检出工作树取得而非 tag，先确认其对应的提交。
4. 运行 `pnpm run bundle && pnpm run check && pnpm run test && pnpm run verify`，随后在目标 DSH 运行时做 e2e / 人工核对。

## 相关文档

- [架构](architecture.md) · [配置参考](configuration.md) · [数据与安全](data-and-security.md) · [发布指南](release.md)
- [插件 README](../plugins/quseit-agent/README.md) · [English plugin README](../plugins/quseit-agent/README.en.md) · [插件 CHANGELOG](../plugins/quseit-agent/CHANGELOG.md)
- [贡献指南](../CONTRIBUTING.md) · [行为准则](../CODE_OF_CONDUCT.md) · [第三方声明](../THIRD_PARTY_NOTICES.md)
