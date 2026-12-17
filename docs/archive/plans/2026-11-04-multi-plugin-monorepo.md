# 多插件 monorepo 改造 Implementation Plan

> **历史实施计划（归档，仅供追溯）**：本文是 2026-11-04 的一次性执行脚本，其中的路径、命令与清单已被后续重组取代，请勿按步骤重放。现行开发流程见[开发指南](../../development.md)，归档索引见[归档说明](../README.md)。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把单插件仓库改造成 pnpm workspace 多插件仓库,并用最小占位插件实证 patch 叠加与纯 Node 插件形态。

**Architecture:** 现有插件整体 `git mv` 进 `plugins/qbuilder/`(纯重命名一刀,保历史);根目录变 workspace(单一 lockfile),全部依赖版本进 `pnpm-workspace.yaml` 的 catalog;`tools/client-bundle/` 留根共享;新增 `plugins/placeholder/` 作为叠加探针与新插件活模板。

**Tech Stack:** pnpm 10 workspace + catalog、tsdown、TypeScript(node --test 直接跑 .TS)。

**Spec:** `docs/superpowers/specs/2026-11-04-multi-plugin-monorepo-design.md`

## Global Constraints

- Node.js ≥ 22.18;pnpm 10+(测试直接 `import` `.TS` 依赖内置类型剥离)。
- 精确同版三件套(README「与上游同步」):`@deepseek-ai/cordis` **4.0.6-alpha.2**、`@deepseek-ai/schemastery` **3.18.6-alpha.2**、`zod` **4.4.3**。
- `catalog:` 只出现在 `dependencies` / `devDependencies`;`peerDependencies` 保持字面量区间不动。
- Task 1 的提交必须是**纯重命名**(`git show --name-status -M` 全部 `R100`,无任何内容差异)。
- 产物 `//#region` 注释不得出现构建机绝对路径(含 `tools/client-bundle/` 路径)。
- tarball 落在**插件目录**(`plugins/<name>/*.tgz`),不在仓库根。
- 提交信息以英文 conventional 前缀开头,末尾加 `Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 环境为 Windows + Git Bash:命令用正斜杠;`pnpm pack` 产物文件名不含路径。
- 注意:spec 写"提交分两刀",本计划在保住"纯重命名单独一刀"这一意图的前提下,把第二刀内部拆为 wiring / 占位插件 / 文档三个提交,便于逐个 review;如需严格两刀,执行完 squash 即可。

---

### Task 1: 纯重命名迁移(git mv)

**Files:**
- Move: `src/`、`test/`、`e2e/`、`tsconfig.json`、`brand.yml`、`cordis.patch.yml`、`tsdown.config.ts`、`package.json` → `plugins/qbuilder/`
- Move: `docs/DESIGN.chat-tools.zh.md`、`docs/UI_REVAMP_PLAN.zh.md` → `plugins/qbuilder/docs/`
- 不动:`pnpm-workspace.yaml`、`pnpm-lock.yaml`、`README.md`、`.gitignore`、`tools/`、`docs/superpowers/`

**Interfaces:**
- Consumes: 无(起点)。
- Produces: `plugins/qbuilder/`(完整插件包,内容与迁移前逐字节一致);根 `docs/` 只剩 `superpowers/`。

注意:本任务提交后、Task 2 完成前构建是断的——预期内,不回滚。

- [ ] **Step 1: 创建目标目录并整体移动**

```bash
mkdir -p plugins/qbuilder
git mv src test e2e tsconfig.json brand.yml cordis.patch.yml tsdown.config.ts package.json plugins/qbuilder/
mkdir -p plugins/qbuilder/docs
git mv docs/DESIGN.chat-tools.zh.md docs/UI_REVAMP_PLAN.zh.md plugins/qbuilder/docs/
```

- [ ] **Step 2: 确认工作区只有重命名**

```bash
git add -A && git status --short
git diff --cached --name-status -M | grep -v '^R100' || echo "pure renames only"
```

Expected: 第二条命令输出 `pure renames only`(所有变更均为 R100 重命名,无增删改)。

- [ ] **Step 3: 提交**

```bash
git commit -m "chore: relocate qbuilder plugin into plugins/ (pure renames)

Co-Authored-By: Claude Code <noreply@anthropic.com>"
git show --format= --name-status -M HEAD | grep -v '^R100' || echo "verified: rename-only commit"
```

Expected: `verified: rename-only commit`。

---

### Task 2: workspace 接线(packages + catalog + 两处代码细节)

**Files:**
- Modify: `pnpm-workspace.yaml`(顶部前置 `packages:` 与 `catalog:`,现有 `minimumReleaseAgeExclude:` 46 行列表**原样保留在后面,一个字符都不动**)
- Create: 根 `package.json`(重写;旧包 manifest 已在 Task 1 移至 `plugins/qbuilder/package.json`)
- Modify: `plugins/qbuilder/package.json`(依赖值改 `catalog:`)
- Modify: `plugins/qbuilder/tsdown.config.ts`(两处:vendored 预设导入路径、`stripBuildRoot` 的根参数)

**Interfaces:**
- Consumes: Task 1 的 `plugins/qbuilder/` 布局。
- Produces: 可在根目录 `pnpm install` / `pnpm -r run check|test` 全绿的双包 workspace;catalog 键集合(供 Task 3 引用):见 Step 1 的完整 yaml。

- [ ] **Step 1: 扩写 `pnpm-workspace.yaml`**

在文件**顶部**(现 `minimumReleaseAgeExclude:` 之前)加入以下内容,现有块保持不变:

```yaml
packages:
  - 'plugins/*'

# 全部插件的依赖版本唯一来源:dependencies/devDependencies 一律引用 catalog:;
# peerDependencies 是对运行时的契约描述,保持字面量区间,不进 catalog。
# 升级运行时 = 只改这里 → pnpm install && pnpm -r run check。
catalog:
  '@deepseek-ai/cordis': 4.0.6-alpha.2
  '@deepseek-ai/schemastery': 3.18.6-alpha.2
  '@deepseek-ai/dsh-credentials': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-home-paths': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-storage-domain': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-tools': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-client-connection': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-client-locale': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-client-ui-primitives': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-client-ui-renderer': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-client-ui-settings': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-client-ui-sidebar': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-client-ui-slots': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-commands': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-host-webserver': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-plugin-manager': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-skill': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-package-manifest': ^0.2.2-alpha.3
  '@types/js-yaml': ^4.0.9
  '@types/node': ^22.20.1
  '@types/react': ~18.3.1
  lightningcss: ^1.33.0
  react: ^18.2.0
  react-dom: ^18.2.0
  tsdown: ^0.22.2
  typescript: '>=5 <7'
  fflate: ^0.8.2
  js-yaml: ^4.3.2
  zod: 4.4.3
```

(`@deepseek-ai/dsh-package-manifest` 目前无插件直依赖,但它是 `minimumReleaseAgeExclude` 在管的同族运行时包,预入 catalog 备将来插件引用——不入也不算错。)

- [ ] **Step 2: 写根 `package.json`**

```json
{
  "name": "dsh-site-plugins",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "bundle": "pnpm -r run bundle",
    "check": "pnpm -r run check",
    "test": "pnpm -r run test",
    "pack:all": "pnpm -r pack"
  }
}
```

- [ ] **Step 3: 重写 `plugins/qbuilder/package.json` 的依赖值**

除下面两个字段外的一切(name、version、dsh、exports、files、scripts)保持原样:

`dependencies` 改为:

```json
  "dependencies": {
    "fflate": "catalog:",
    "js-yaml": "catalog:",
    "zod": "catalog:"
  },
```

`devDependencies` 改为:

```json
  "devDependencies": {
    "@deepseek-ai/cordis": "catalog:",
    "@deepseek-ai/dsh-credentials": "catalog:",
    "@deepseek-ai/dsh-home-paths": "catalog:",
    "@deepseek-ai/dsh-storage-domain": "catalog:",
    "@deepseek-ai/dsh-tools": "catalog:",
    "@deepseek-ai/schemastery": "catalog:",
    "@deepseek-ai/dsh-client-connection": "catalog:",
    "@deepseek-ai/dsh-client-locale": "catalog:",
    "@deepseek-ai/dsh-client-ui-primitives": "catalog:",
    "@deepseek-ai/dsh-client-ui-renderer": "catalog:",
    "@deepseek-ai/dsh-client-ui-settings": "catalog:",
    "@deepseek-ai/dsh-client-ui-sidebar": "catalog:",
    "@deepseek-ai/dsh-client-ui-slots": "catalog:",
    "@deepseek-ai/dsh-commands": "catalog:",
    "@deepseek-ai/dsh-host-webserver": "catalog:",
    "@deepseek-ai/dsh-plugin-manager": "catalog:",
    "@deepseek-ai/dsh-skill": "catalog:",
    "@types/js-yaml": "catalog:",
    "@types/node": "catalog:",
    "@types/react": "catalog:",
    "lightningcss": "catalog:",
    "react": "catalog:",
    "react-dom": "catalog:",
    "tsdown": "catalog:",
    "typescript": "catalog:"
  },
```

- [ ] **Step 4: 修 `plugins/qbuilder/tsdown.config.ts` 两处**

第一处(导入路径):

```ts
// 旧
import { clientBundle } from './tools/client-bundle/tsdown.client.ts'
// 新
import { clientBundle } from '../../tools/client-bundle/tsdown.client.ts'
```

第二处(`stripBuildRoot` 的根参数;`import.meta.dirname` 现指 `plugins/qbuilder`,
不再覆盖 `tools/`,会把构建机绝对路径漏进产物):

```ts
// 旧
    return { code: stripBuildRoot(code, import.meta.dirname), map: null }
// 新
    return { code: stripBuildRoot(code, resolve(import.meta.dirname, '../..')), map: null }
```

(`resolve` 已在文件头部从 `node:path` 导入,无需新增 import。)

- [ ] **Step 5: 根目录 `pnpm install` 并构建**

```bash
pnpm install
ls plugins/qbuilder/lib/index.js plugins/qbuilder/lib/client.js
```

Expected: install 成功(prepare 自动对 qbuilder 跑 bundle);两个产物文件存在。若报 catalog 键缺失,对照 Step 1 清单补键。

- [ ] **Step 6: 验证产物无绝对路径泄漏**

```bash
grep -cE '(//#region|// \\0)' plugins/qbuilder/lib/client.js
grep -E '(C:\\\\|/c/WORK)' plugins/qbuilder/lib/client.js && echo "LEAK" || echo "clean"
grep -m1 -oE '//#region [^ ]*tools/client-bundle[^ ]*' plugins/qbuilder/lib/client.js || true
```

Expected: 第一条 `>0`;第二条 `clean`;第三条若命中,路径应为相对形式(不含盘符/`/c/WORK`)。

- [ ] **Step 7: 全仓检查与测试**

```bash
pnpm -r run check
pnpm -r run test
```

Expected: 两者全绿(tsc 秒级完成;若退化到分钟级,说明出现了同名双份类型——对照 Global Constraints 的三个精确版本检查 catalog)。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "feat: convert repo to pnpm workspace with shared catalog

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: 占位插件 `plugins/placeholder/`

**Files:**
- Create: `plugins/placeholder/package.json`
- Create: `plugins/placeholder/tsconfig.json`
- Create: `plugins/placeholder/tsdown.config.ts`
- Create: `plugins/placeholder/cordis.patch.yml`
- Create: `plugins/placeholder/src/index.ts`

**Interfaces:**
- Consumes: Task 2 的 catalog 键(`@deepseek-ai/cordis`、`@deepseek-ai/schemastery`、`@types/node`、`tsdown`、`typescript`)。
- Produces: 包 `dsh-bundle-placeholder` v0.0.1;bundle 行 id `dshx-placeholder`;日志输出 `dshx-placeholder mounted`(Task 5 的断言用)。

纯 Node 插件(无 client 段),依赖只有 cordis 一个 peer——这是它要验证的第二件事。

- [ ] **Step 1: 写 `plugins/placeholder/package.json`**

```json
{
  "name": "dsh-bundle-placeholder",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "main": "lib/index.js",
  "files": ["lib", "cordis.patch.yml"],
  "exports": {
    ".": "./lib/index.js",
    "./cordis.patch.yml": "./cordis.patch.yml",
    "./package.json": "./package.json"
  },
  "dsh": {
    "bundle": {
      "patch": ["./cordis.patch.yml"]
    }
  },
  "scripts": {
    "prepack": "pnpm run bundle",
    "prepare": "pnpm run bundle",
    "bundle": "tsdown",
    "check": "tsc -p tsconfig.json"
  },
  "peerDependencies": {
    "@deepseek-ai/cordis": ">=4.0.5 <5"
  },
  "devDependencies": {
    "@deepseek-ai/cordis": "catalog:",
    "@deepseek-ai/schemastery": "catalog:",
    "@types/node": "catalog:",
    "tsdown": "catalog:",
    "typescript": "catalog:"
  },
  "license": "MIT"
}
```

- [ ] **Step 2: 写 `plugins/placeholder/src/index.ts`**

```ts
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/**
 * Stacking probe and live template for new plugins: the row carries no
 * config, so the schema exists only for shape parity with qbuilder's entry.
 */
export interface Config {}

export const Config: z<Config> = z.object({})

export const name = 'dshx-placeholder'

/**
 * Mount the probe: one log line proves the second bundle row reached a
 * plugin in a real host boot.
 * @param ctx - Host plugin context.
 */
export function apply(ctx: Context): void {
  ctx.logger.info('dshx-placeholder mounted')
}
```

- [ ] **Step 3: 写 `plugins/placeholder/cordis.patch.yml`**

```yaml
# The dsh-bundle-placeholder patch: a stacking probe proving a second
# site-local bundle row layers cleanly beside dshx-qbuilder in one profile.
# Kept after validation as the live template the root README points to.
- insert:
    - id: dshx-placeholder
      name: 'dsh-bundle-placeholder'
```

- [ ] **Step 4: 写 `plugins/placeholder/tsdown.config.ts`**

```ts
import type { UserConfig } from 'tsdown'

/** Node-only probe: one entry, no client preset, no asset handling. */
export default (): UserConfig => ({
  entry: ['src/index.ts'],
  outDir: 'lib',
  format: 'esm',
})
```

- [ ] **Step 5: 写 `plugins/placeholder/tsconfig.json`**

(qbuilder 副本去掉浏览器相关项:无 `jsx`、`lib` 无 `dom`。)

```json
{
  "compilerOptions": {
    "target": "es2024",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "lib": ["es2024"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["node"],
    "rewriteRelativeImportExtensions": true
  },
  "include": ["src"]
}
```

- [ ] **Step 6: 安装并构建**

```bash
pnpm install
ls plugins/placeholder/lib/index.js
```

Expected: install 识别新 workspace 包并跑 prepare;产物存在。

- [ ] **Step 7: 双包检查**

```bash
pnpm -r run check
```

Expected: qbuilder 与 placeholder 都通过(placeholder 无 test 脚本,`pnpm -r run test` 自动跳过它)。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "feat: add placeholder plugin as stacking probe and template

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: 打包与 tarball 检查(验证,无提交)

**Files:**
- 无 tracked 变更;产物为 gitignored 的两个 `.tgz`。
- Delete: 根目录遗留的旧产物 `dsh-bundle-qbuilder-0.0.3.tgz`(未跟踪文件,直接删)。

**Interfaces:**
- Consumes: Task 2/3 的可打包双包。
- Produces: `plugins/qbuilder/dsh-bundle-qbuilder-0.0.3.tgz`、`plugins/placeholder/dsh-bundle-placeholder-0.0.1.tgz`(Task 5 的输入)。

- [ ] **Step 1: 清理旧产物并打包**

```bash
rm -f dsh-bundle-qbuilder-0.0.3.tgz
pnpm -r pack
ls plugins/qbuilder/*.tgz plugins/placeholder/*.tgz
```

Expected: 恰好两个 tgz,落在各自插件目录。

- [ ] **Step 2: 断言 catalog 已替换为真实版本**

```bash
tar -xOf plugins/qbuilder/dsh-bundle-qbuilder-0.0.3.tgz package/package.json | grep -n 'catalog:'
tar -xOf plugins/qbuilder/dsh-bundle-qbuilder-0.0.3.tgz package/package.json | grep -n '"zod"'
tar -xOf plugins/placeholder/dsh-bundle-placeholder-0.0.1.tgz package/package.json | grep -nE '(catalog:|"@deepseek-ai/cordis")'
```

Expected: 第一/三条 `catalog:` 零命中(grep 退出码 1);第二条显示 `"zod": "4.4.3"`;第三条 cordis 显示真实版本区间 peer + devDep 为 `4.0.6-alpha.2`。若出现字面 `catalog:`,停止——按 spec 风险表退回字面量版本并回报。

- [ ] **Step 3: 断言 files 清单齐全**

```bash
tar -tzf plugins/qbuilder/dsh-bundle-qbuilder-0.0.3.tgz | grep -E 'package/(lib/index.js|lib/client.js|brand.yml|cordis.patch.yml|package.json)'
tar -tzf plugins/placeholder/dsh-bundle-placeholder-0.0.1.tgz | grep -E 'package/(lib/index.js|cordis.patch.yml|package.json)'
```

Expected: qbuilder 命中 5 项、placeholder 命中 3 项,无缺。

---

### Task 5: patch 叠加实证 + qbuilder 回归(依赖 dsh CLI 环境)

**Files:**
- 无仓库变更(纯运行验证)。临时目录在系统 temp 下,不复用、不提交。

**Interfaces:**
- Consumes: Task 4 的两个 tgz;PATH 上的 `dsh`(或 `$DSH_CLI`);已安装的 web profile(Task 5.3 需要)。
- Produces: "多 patch 叠加在真实 host 里成立"的结论(本次改造的核心未知数)。

前置自检:`dsh --version`(或 `"$DSH_CLI" --version`)可用、`$USERPROFILE/.dsh/profiles/web` 存在。任一不满足 → **报告阻塞**,不要静默跳过。

- [ ] **Step 1: 临时 profile 上安装两个 tarball**

```bash
export PROBE_HOME=$(mktemp -d)
export DSH_HOME="$PROBE_HOME/.dsh"
DSH="${DSH_CLI:-dsh}"
"$DSH" plugin --profile probe add "$(pwd)/plugins/qbuilder/dsh-bundle-qbuilder-0.0.3.tgz"
"$DSH" plugin --profile probe add "$(pwd)/plugins/placeholder/dsh-bundle-placeholder-0.0.1.tgz"
```

Expected: 两次 add 都成功;报错则原样记录命令与输出。

- [ ] **Step 2: 启动 host 并断言双行挂载**

```bash
"$DSH" web --profile probe >"$PROBE_HOME/boot.log" 2>&1 &
sleep 20
grep -n 'dshx-placeholder mounted' "$PROBE_HOME/boot.log" && echo "PLACEHOLDER OK"
grep -niE '(dshx-qbuilder|dsh-bundle-qbuilder)' "$PROBE_HOME/boot.log" | head -5
kill %1 2>/dev/null || true
```

Expected: `PLACEHOLDER OK` 出现;boot.log 含 qbuilder 行(无 error 级别的插件加载失败)。若 `dsh web` 不认 `--profile probe` 这种冷启动方式,改用 `e2e/run-e2e.mjs` 的 junction 手法(隔离 `$DSH_HOME` + 复用已装 profile 的 `node_modules`)搭环境后再执行同样的断言。

- [ ] **Step 3: qbuilder 回归(web 验收)**

```bash
cd plugins/qbuilder
node e2e/run-e2e.mjs
```

Expected: 全部 PASS。若启动即失败并提示找不到插件:已安装 web profile 的安装 spec
还指着旧仓库根路径——按该插件 README 的导入方式,从 `plugins/qbuilder/` 的 tgz
重新 `dsh plugin --profile web add` 一次,再跑。

- [ ] **Step 4: 清理**

```bash
rm -rf "$PROBE_HOME"
```

---

### Task 6: 文档(根 README 重写 + qbuilder README 修订)

**Files:**
- Rewrite: `README.md`(根)
- Modify: `plugins/qbuilder/README.md`

**Interfaces:**
- Consumes: 前五个任务的最终布局与结论。
- Produces: 面向"下一个加插件的人"的仓库入口文档。

- [ ] **Step 1: 重写根 `README.md` 为以下内容**

````markdown
# dsh-site-plugins

Quseit 站点定制 DSH 插件的 monorepo。pnpm workspace,一个插件一个子包,
依赖版本全部收敛在根 `pnpm-workspace.yaml` 的 catalog 里。

## 插件

| 目录 | 包 | 说明 |
| --- | --- | --- |
| `plugins/qbuilder/` | `dsh-bundle-qbuilder` | 品牌、技能商店、智空间入口(见其目录内 README) |
| `plugins/placeholder/` | `dsh-bundle-placeholder` | 叠加探针 + 新插件活模板 |

## 日常命令(仓库根执行)

```sh
pnpm install        # prepare 会对每个插件跑一次 bundle,首装稍慢属预期
pnpm run bundle     # 全部插件构建(pnpm -r)
pnpm run check      # 全部插件 tsc
pnpm run test       # 全部插件单测(无测试的插件自动跳过)
pnpm run pack:all   # 全部插件打包
```

tarball 落在各**插件目录**(`plugins/<name>/<pkg>-<version>.tgz`),不在仓库根。
单个插件的操作进它的目录执行,或在根用 `pnpm --filter <包名> …`。

## 新增插件(三步)

1. `mkdir plugins/<name>`,从 `plugins/placeholder/` 整目录拷贝起步;
2. 改包名、`name`(bundle 行 id)、`cordis.patch.yml` 的 insert 行;
   依赖一律写 `"catalog:"`,缺的键补进根 `pnpm-workspace.yaml` 的 catalog;
3. 根目录 `pnpm install`,确认 `pnpm -r run check` 全绿。

## 与上游同步(版本纪律)

`devDependencies` 里的 `@deepseek-ai/*` 与 `zod` 必须和目标运行时发布的包**完全同版**
(cordis `4.0.6-alpha.2`、schemastery `3.18.6-alpha.2`、zod `4.4.3`)。版本漂移会让 tsc
同时加载两份同名类型,`pnpm run check` 从秒级退化到分钟级。升级流程:只改根
`pnpm-workspace.yaml` 的 catalog → `pnpm install && pnpm run check` 确认仍秒级。
`tools/client-bundle/` 是从 deepseek-harness(0.2.2-alpha.3)vendor 的客户端打包预设,
上游改产物格式/模块表时整体重新同步该目录。

## 环境要求

Node.js ≥ 22.18,pnpm 10+。仓库级设计文档在 `docs/superpowers/`。
````

- [ ] **Step 2: 修订 `plugins/qbuilder/README.md` 三处**

1. 顶部第一段之后加一行:
   `> 本目录是仓库 `plugins/qbuilder/` 里的一个 workspace 子包;仓库级说明见根 README。`
2. 目录结构表中 `docs/` 一行的说明改为:
   `| plugins/qbuilder/docs/ | 改造方案与聊天工具设计(拆分前编写,文中的 custom/... 是旧路径) |`
3. 「打包并导入」一节 `pnpm pack` 产物说明改为:
   `# 产物:plugins/qbuilder/dsh-bundle-qbuilder-<version>.tgz(prepack 会先重新构建)`

- [ ] **Step 3: 提交**

```bash
git add README.md plugins/qbuilder/README.md
git commit -m "docs: workspace README and qbuilder README updates for monorepo

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## 完成定义

Task 1–6 全部勾完,且:rename-only 提交已验证;`pnpm install / -r check / -r test` 全绿;两个 tgz 解包检查通过;Task 5 双行挂载断言通过(spec 的核心未知数);文档与最终布局一致。
