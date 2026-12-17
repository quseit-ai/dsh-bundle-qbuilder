# dsh-quseit-agent 单包多组件重组 实施计划

> **历史实施计划（归档，仅供追溯）**：本文是 2026-11-05 的一次性执行脚本，包清单、导出与命令片段可能已过时，请勿按步骤重放。现行开发流程见[开发指南](../../development.md)，归档索引见[归档说明](../README.md)。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `plugins/quseit-store` 重组进单一插件包 `dsh-quseit-agent`(组件行 + 承载行三行 patch),桌面端插件管理器可按组件行启停。

**Architecture:** 一个包、四个构建入口(宿主 `.`/`./store`/`./studio` + client bundle)。patch 插三行:两个组件行(subpath,独立 fiber/开关/配置)+ 一个承载行(精确包名,贡献唯一浏览器 bundle)。客户端单 bundle 按 `pluginInventory` 行状态动态挂/卸组件 UI 子 fiber。

**Tech Stack:** cordis 4 / schemastery 3 / tsdown + `tools/client-bundle` 预设 / node --test / React 18 client。

**Spec:** `docs/superpowers/specs/2026-11-05-dsh-quseit-agent-restructure-design.md`(证据链、决策、行命名都在其中,执行前先读)。

## Global Constraints

- Node ≥ 22.18、pnpm ≥ 10;所有命令在仓库根执行(单插件操作进目录或 `--filter`)。
- 依赖一律 `"catalog:"`(版本唯一来源是根 `pnpm-workspace.yaml`);**peerDependencies 用字面量区间,不进 catalog**。
- 包名 `dsh-quseit-agent`,版本 `0.1.0`(新包,绝不与旧包同版本号)。
- 行 id:组件行 `quseit-skill-store`、`quseit-skill-studio`,承载行 `quseit-agent`(无 `dshx-` 前缀)。
- 宿主入口 basename 必须互不相同(`index` / `store` / `studio`)——tsdown 数组形多入口按 basename 命名产物,同名互相覆盖。
- 客户端图片资产只能放 `src/client/assets/`(预设 `tsdown.client.ts` 硬编码该目录,不可移动)。
- 每个任务结束:仓库根 `pnpm install`(若 package.json 有变)→ `pnpm run check` → `pnpm run test` 全绿 → commit(conventional commit,末尾加 `Co-Authored-By: Claude Code <noreply@anthropic.com>`)。
- `lib/`、`*.tgz` 已被 .gitignore;不要提交构建产物。

---

### Task 1: 新包脚手架(patch 三行 + 四入口构建 + locale 显示名)

**Files:**
- Create: `plugins/quseit-agent/package.json`
- Create: `plugins/quseit-agent/cordis.patch.yml`
- Create: `plugins/quseit-agent/tsconfig.json`(从 `plugins/quseit-store/tsconfig.json` 原样拷贝)
- Create: `plugins/quseit-agent/tsdown.config.ts`
- Create: `plugins/quseit-agent/src/index.ts`、`src/store.ts`、`src/studio.ts`
- Create: `plugins/quseit-agent/src/store/index.ts`、`src/studio/index.ts`(桩,Task 2/后续替换)
- Create: `plugins/quseit-agent/src/build/regions.ts`(从 `plugins/quseit-store/src/build/regions.ts` 拷贝;旧包自己的不动)
- Create: `plugins/quseit-agent/locale/` 下 6 个 json
- Test: `plugins/quseit-agent/test/patch.test.mjs`、`test/entries.test.mjs`

**Interfaces:**
- Consumes: `tools/client-bundle/tsdown.client.ts` 的 `clientBundle(packageDir, libEntry)`。
- Produces: 三个可寻址宿主入口(exports `.`/`./store`/`./studio`)、`./client` 占位、行 id 三元组(后续所有任务引用);`src/store/index.ts` 桩导出 `apply/Config/name`(Task 2 整体替换)。

- [ ] **Step 1: 建目录与 package.json**

```json
{
  "name": "dsh-quseit-agent",
  "description": "Site-local Quseit plugin: skill store and skill studio components in one bundle",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "lib/index.js",
  "files": ["lib", "brand.yml", "locale", "cordis.patch.yml"],
  "exports": {
    ".": "./lib/index.js",
    "./store": "./lib/store.js",
    "./studio": "./lib/studio.js",
    "./client": "./lib/client.js",
    "./locale/en.json": "./locale/agent.en.json",
    "./locale/zh.json": "./locale/agent.zh.json",
    "./store/locale/en.json": "./locale/store.en.json",
    "./store/locale/zh.json": "./locale/store.zh.json",
    "./studio/locale/en.json": "./locale/studio.en.json",
    "./studio/locale/zh.json": "./locale/studio.zh.json",
    "./cordis.patch.yml": "./cordis.patch.yml",
    "./package.json": "./package.json"
  },
  "dsh": {
    "bundle": {
      "patch": ["./cordis.patch.yml"]
    },
    "client": {
      "platform": "web",
      "inject": [
        "@deepseek-ai/dsh-client-ui-renderer",
        "@deepseek-ai/dsh-client-ui-settings"
      ]
    }
  },
  "scripts": {
    "prepack": "pnpm run bundle",
    "prepare": "pnpm run bundle",
    "bundle": "tsdown",
    "check": "tsc -p tsconfig.json",
    "test": "node --test \"test/*.test.mjs\"",
    "e2e": "node e2e/run-e2e.mjs"
  },
  "license": "MIT",
  "dependencies": {
    "fflate": "catalog:",
    "js-yaml": "catalog:",
    "zod": "catalog:"
  },
  "peerDependencies": {
    "@deepseek-ai/cordis": ">=4.0.5 <5",
    "@deepseek-ai/dsh-credentials": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/dsh-home-paths": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/dsh-storage-domain": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/dsh-tools": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/schemastery": "^3.18.1"
  },
  "devDependencies": {
    "@deepseek-ai/cordis": "catalog:",
    "@deepseek-ai/schemastery": "catalog:",
    "@deepseek-ai/dsh-credentials": "catalog:",
    "@deepseek-ai/dsh-home-paths": "catalog:",
    "@deepseek-ai/dsh-storage-domain": "catalog:",
    "@deepseek-ai/dsh-tools": "catalog:",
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
  }
}
```

(devDependencies 是 quseit-store 现集合;`brand.yml` 尚不存在——Task 2 移入,`files` 先声明。)

- [ ] **Step 2: 写 cordis.patch.yml**

```yaml
# The dsh-quseit-agent patch: one site-local package, three rows. Component
# rows name subpath exports of this package and mount one host fiber each, so
# the plugin manager can switch every component off alone; the carrier row
# names the package exactly — only an exact-name row contributes the browser
# bundle (client-modules resolves client sources by exact package specifier),
# so switching the carrier row off removes every browser surface while host
# components keep running.
#
# Stock surface this bundle replaces, carried over from the dsh-quseit-store
# patch verbatim: DeepSeek account settings stay in the state that deployment
# pinned.
- id: ui-settings-account
  disabled: false

- insert:
    # Brand injector, skill store, and AgentSpace entry (host): pack/preview/
    # publish to the Quseit SaaS, library, purchase, and installation below
    # $DSH_HOME/store-skills. Per-section config nests under brand/store/
    # agentSpace as before.
    - id: quseit-skill-store
      name: 'dsh-quseit-agent/store'
    # Skill studio (host): guided SKILL.md compiler; placeholder until the
    # studio component lands (docs/superpowers/specs/2026-11-05-dsh-skill-studio-design.md).
    - id: quseit-skill-studio
      name: 'dsh-quseit-agent/studio'
    # Browser bundle carrier: no host behavior, mounts nothing.
    - id: quseit-agent
      name: 'dsh-quseit-agent'
```

- [ ] **Step 3: 写宿主入口(承载 + 两个薄入口 + 两个桩)**

`src/index.ts`(承载行):

```ts
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/**
 * Carrier row entry: the row that names the package exactly. It mounts no
 * host behavior — its only job is to keep an exact-name Loader entry active
 * so client-modules contributes this package's single browser bundle. The
 * component rows (./store, ./studio subpath entries) carry the host halves.
 */
export interface Config {}

export const Config: z<Config> = z.object({})

export const name = 'quseit-agent'

export function apply(_ctx: Context): void {}
```

`src/store.ts`(薄入口——basename 唯一性要求宿主入口放 src 根):

```ts
/**
 * Host entry for the quseit-skill-store row. Thin re-export only: tsdown
 * names each array-form entry artifact by its basename (src/store.ts →
 * lib/store.js), so the component implementation stays in src/store/.
 */
export * from './store/index.ts'
```

`src/studio.ts` 同构:

```ts
/** Host entry for the quseit-skill-studio row (see src/store.ts for the layout). */
export * from './studio/index.ts'
```

`src/store/index.ts`(桩,Task 2 整体替换):

```ts
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/** Placeholder until the store component moves here (Task 2). */
export interface Config {}

export const Config: z<Config> = z.object({})

export const name = 'quseit-skill-store'

export function apply(_ctx: Context): void {}
```

`src/studio/index.ts`(桩,studio 组件实现时替换):

```ts
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/**
 * Placeholder component: the skill studio lands here per
 * docs/superpowers/specs/2026-11-05-dsh-skill-studio-design.md.
 */
export interface Config {}

export const Config: z<Config> = z.object({})

export const name = 'quseit-skill-studio'

export function apply(_ctx: Context): void {}
```

- [ ] **Step 4: 写 tsdown.config.ts 与拷贝 regions.ts / tsconfig.json**

`cp plugins/quseit-store/src/build/regions.ts plugins/quseit-agent/src/build/regions.ts`;
`cp plugins/quseit-store/tsconfig.json plugins/quseit-agent/tsconfig.json`。
tsdown.config.ts:整文件从 `plugins/quseit-store/tsdown.config.ts` 拷贝,只改两处——(a) `clientBundle` 第二参从 `['src/index.ts']` 改为 `['src/index.ts', 'src/store.ts', 'src/studio.ts']`;(b) 顶部注释"both halves"段改为:

```ts
// One package carries both halves: three host entries build the Node plugins
// that the component and carrier rows mount (lib/index.js, lib/store.js,
// lib/studio.js), and the preset also builds src/client/index.ts into the
// browser bundle that exports["./client"] declares.
```

(inlinePng / relativeRegions 两个插件原样保留。)

- [ ] **Step 5: 写 6 个 locale 文件**

`locale/agent.en.json`:

```json
{
  "title": "Quseit UI",
  "description": "Browser surfaces of the Quseit plugin. Switching this row off removes every browser surface while host components keep running."
}
```

`locale/agent.zh.json`:

```json
{
  "title": "Quseit 界面",
  "description": "Quseit 插件的浏览器界面总开关。关闭本行将移除全部浏览器界面,宿主功能继续运行。"
}
```

`locale/store.en.json`:

```json
{
  "title": "Quseit Skill Store",
  "description": "Site brand, the skill store, and the AgentSpace entry."
}
```

`locale/store.zh.json`:

```json
{
  "title": "Quseit 技能商店",
  "description": "站点品牌、技能商店与智空间入口。"
}
```

`locale/studio.en.json`:

```json
{
  "title": "Quseit Skill Studio",
  "description": "Compile skills from a guided conversation. Placeholder until the studio lands."
}
```

`locale/studio.zh.json`:

```json
{
  "title": "Quseit 技能工作室",
  "description": "通过引导对话编译技能。工作室组件落地前为占位。"
}
```

- [ ] **Step 6: 写失败测试 patch.test.mjs**

```js
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { load } from 'js-yaml'

const patch = load(readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8'))
const inserted = patch.flatMap(item => item.insert ?? [])

test('the patch inserts exactly the three site rows in order', () => {
  assert.deepEqual(inserted.map(row => row.id), ['quseit-skill-store', 'quseit-skill-studio', 'quseit-agent'])
})

test('component rows name subpaths, the carrier names the package exactly', () => {
  const byId = Object.fromEntries(inserted.map(row => [row.id, row]))
  assert.equal(byId['quseit-skill-store'].name, 'dsh-quseit-agent/store')
  assert.equal(byId['quseit-skill-studio'].name, 'dsh-quseit-agent/studio')
  assert.equal(byId['quseit-agent'].name, 'dsh-quseit-agent')
})

test('the stock account-settings override carries over verbatim', () => {
  assert.deepEqual(
    patch.find(item => item.id === 'ui-settings-account'),
    { id: 'ui-settings-account', disabled: false },
  )
})
```

- [ ] **Step 7: 写失败测试 entries.test.mjs**

```js
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('exports map every runtime entry to a built artifact', () => {
  for (const [specifier, target] of [
    ['.', pkg.exports['.']],
    ['./store', pkg.exports['./store']],
    ['./studio', pkg.exports['./studio']],
    ['./client', pkg.exports['./client']],
  ]) {
    assert.equal(typeof target, 'string', `${specifier} must be a string export`)
    assert.ok(existsSync(new URL(`../${target}`, import.meta.url)), `${target} missing — run: pnpm --filter dsh-quseit-agent run bundle`)
  }
})

test('component locales are exported for the plugin manager display names', () => {
  for (const specifier of [
    './locale/en.json', './store/locale/en.json', './studio/locale/en.json',
    './locale/zh.json', './store/locale/zh.json', './studio/locale/zh.json',
  ]) {
    assert.ok(existsSync(new URL(`../${pkg.exports[specifier]}`, import.meta.url)), `${specifier} target missing`)
  }
})
```

- [ ] **Step 8: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/patch.test.mjs test/entries.test.mjs`
Expected: entries.test.mjs FAIL(`lib/*.js` 不存在);patch.test.mjs 应已 PASS(若 FAIL 说明 yml 写错,先修 yml)。

- [ ] **Step 9: 构建并全绿**

Run: `cd 仓库根 && pnpm install && pnpm --filter dsh-quseit-agent run bundle && pnpm --filter dsh-quseit-agent run check && pnpm --filter dsh-quseit-agent run test`
Expected: 全 PASS(`lib/index.js`、`lib/store.js`、`lib/studio.js`、`lib/client.js` 四产物生成)。

- [ ] **Step 10: Commit**

```bash
git add plugins/quseit-agent
git commit -m "feat: scaffold dsh-quseit-agent with three-row patch and four build entries

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: 迁移 store 宿主半边

**Files:**
- Move: `plugins/quseit-store/src/{brand.ts,store/,agent-space/,skill-pack/}` → `plugins/quseit-agent/src/store/`(整树 `git mv`,内部相对导入不变)
- Move+Modify: `plugins/quseit-store/src/index.ts` → `plugins/quseit-agent/src/store/index.ts`(替换 Task 1 桩)
- Modify: `plugins/quseit-agent/src/store/brand.ts`(brand.yml 相对层级)
- Move: `plugins/quseit-store/brand.yml` → `plugins/quseit-agent/brand.yml`
- Move+Modify: `plugins/quseit-store/test/*.mjs` → `plugins/quseit-agent/test/`(7 个文件,导入路径改 `../src/…` → `../src/store/…`,regions 测试除外)
- Move: `plugins/quseit-store/docs/` → `plugins/quseit-agent/docs/`
- Move+Modify: `plugins/quseit-store/e2e/{run-e2e.mjs,saas-mock.mjs}` → `plugins/quseit-agent/e2e/`(check-desktop/prepare-desktop-home 留给 Task 6)
- Delete: `plugins/quseit-agent/src/build/regions.ts` 不删——保留(Task 1 已拷);若迁移后测试与旧包重复,旧包文件不动,Task 5 整体删除

**Interfaces:**
- Consumes: Task 1 的 `src/store.ts` 薄入口、exports `./store` → `lib/store.js`。
- Produces: `src/store/index.ts` 导出 `apply(ctx, config)`、`Config`(brand/store/agentSpace 三节 schema,形状不变)、`name = 'quseit-skill-store'`、`export { packSkill }`;Task 3/4/6 依赖 `packSkill` 在 `lib/store.js`。

- [ ] **Step 1: 移测试并改导入(先红)**

```bash
cd 仓库根
git mv plugins/quseit-store/test plugins/quseit-agent/test
```

把 `plugins/quseit-agent/test/` 内 7 个 `.mjs` 的导入从 `../src/…` 改为 `../src/store/…`,**两个例外**:
- `build-output.test.mjs` 里 `../src/build/regions.ts` 保持不变(regions 在 Task 1 已拷到新包 `src/build/`);
- 该文件若含旧产物断言(如 `lib/index.js` 里的符号),把断言目标改到 `lib/store.js`。

Run: `cd plugins/quseit-agent && node --test`
Expected: FAIL——`../src/store/*.ts` 不存在。

- [ ] **Step 2: 迁宿主代码与 brand.yml**

```bash
git mv plugins/quseit-store/src/brand.ts plugins/quseit-agent/src/store/brand.ts
git mv plugins/quseit-store/src/store plugins/quseit-agent/src/store/store
git mv plugins/quseit-store/src/agent-space plugins/quseit-agent/src/store/agent-space
git mv plugins/quseit-store/src/skill-pack plugins/quseit-agent/src/store/skill-pack
git mv plugins/quseit-store/src/index.ts plugins/quseit-agent/src/store/index.ts
git mv plugins/quseit-store/brand.yml plugins/quseit-agent/brand.yml
git mv plugins/quseit-store/docs plugins/quseit-agent/docs
```

(迁移后覆盖 Task 1 的 `src/store/index.ts` 桩;`src/store/store/` 与包内 `store/` 模块同名是既有结构,不动。)

- [ ] **Step 3: 改两处层级敏感代码**

(a) `src/store/brand.ts` 的内置品牌文件相对层级(原从 `src/brand.ts` 上一级取包根,现在深一级):

```ts
export const BUILTIN_BRAND_FILE = fileURLToPath(new URL('../../brand.yml', import.meta.url))
```

(b) `src/store/index.ts`:`export const name = 'dshx-qbuilder'` 改为 `export const name = 'quseit-skill-store'`,文件头注释"one row mounts the whole site surface"改为"the quseit-skill-store component row mounts the three site sections as child fibers"。

- [ ] **Step 4: 移 e2e 并适配引用**

```bash
git mv plugins/quseit-store/e2e/run-e2e.mjs plugins/quseit-agent/e2e/run-e2e.mjs
git mv plugins/quseit-store/e2e/saas-mock.mjs plugins/quseit-agent/e2e/saas-mock.mjs
```

`run-e2e.mjs` 三处:
- 第 30 行附近 `join(PLUGIN_ROOT, 'lib', 'index.js')` → `join(PLUGIN_ROOT, 'lib', 'store.js')`(packSkill 所在入口);
- 第 199-200 行 overlay 行声明:

```js
    '- id: quseit-skill-store',
    '  name: dsh-quseit-agent/store',
    '- id: quseit-agent',
    '  name: dsh-quseit-agent',
```

- 其余 `grep -n "quseit-store\|dshx-qbuilder" e2e/run-e2e.mjs e2e/saas-mock.mjs` 的命中逐个改为新包名/新行 id。

- [ ] **Step 5: 全绿验证**

Run: `cd 仓库根 && pnpm install && pnpm --filter dsh-quseit-agent run bundle && pnpm --filter dsh-quseit-agent run check && pnpm --filter dsh-quseit-agent run test`
Expected: 全 PASS(7 个迁移测试 + Task 1 的 2 个)。旧包此刻 src 大半搬空、`pnpm -r` 会失败是**预期**——本任务只跑新包 filter,旧包在 Task 5 删除。

- [ ] **Step 6: Commit**

```bash
git add plugins/quseit-agent plugins/quseit-store
git commit -m "feat: move the skill-store host half into dsh-quseit-agent as the store component

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: 迁移 store 客户端 UI(临时无条件挂载)

**Files:**
- Move: `plugins/quseit-store/src/client/brand/` → `plugins/quseit-agent/src/client/store/brand/`
- Move: `plugins/quseit-store/src/client/store/` → `plugins/quseit-agent/src/client/store/settings/`
- Move: `plugins/quseit-store/src/client/assets/` 与 `assets.d.ts` → `plugins/quseit-agent/src/client/`(**保持原位级,不可再下移**——预设硬编码 `src/client/assets/`)
- Create: `plugins/quseit-agent/src/client/store/index.ts`(store 组件 client 子插件)
- Create: `plugins/quseit-agent/src/client/index.ts`(临时无条件 apply;Task 4 换胶水)
- Delete: 搬空后的 `plugins/quseit-store/src/client/index.ts` 等残留(随 git mv 自然处理)

**Interfaces:**
- Consumes: brand 子模块 `{ inject: ['slots'], apply(ctx) }`、settings 子模块 `{ inject: ['slots', 'locale'], apply(ctx) }`(原 `client/brand/index.ts`、`client/store/index.ts`,内容不变)。
- Produces: `src/client/store/index.ts` 导出 `{ name: 'quseit-skill-store-ui', inject: ['slots', 'locale'], apply(ctx) }`——Task 4 的组件注册表引用它。

- [ ] **Step 1: 迁移目录**

```bash
git mv plugins/quseit-store/src/client/brand plugins/quseit-agent/src/client/store/brand
git mv plugins/quseit-store/src/client/store plugins/quseit-agent/src/client/store/settings
git mv plugins/quseit-store/src/client/assets plugins/quseit-agent/src/client/assets
git mv plugins/quseit-store/src/client/assets.d.ts plugins/quseit-agent/src/client/assets.d.ts
git mv plugins/quseit-store/src/client/index.ts plugins/quseit-agent/src/client/index.ts
```

- [ ] **Step 2: 修越层导入**

`grep -rn "assets/" plugins/quseit-agent/src/client/store/brand/`——brand 子树深了一级,其指向 `src/client/assets/` 的相对导入各加一层 `../`(如 `../assets/logo.png` → `../../assets/logo.png`)。settings 子树整体平移,内部互引不变。

- [ ] **Step 3: 写 store client 子插件 `src/client/store/index.ts`**

```ts
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import * as brand from './brand/index.ts'
import * as settings from './settings/index.ts'

/**
 * The quseit-skill-store browser half: brand occupants plus the store
 * settings section, mounted as child fibers so the enablement glue can mount
 * and dispose the whole component as one unit.
 * @param ctx - browser plugin context.
 */
export const inject = ['slots', 'locale']

export const name = 'quseit-skill-store-ui'

export function apply(ctx: ClientContext): void {
  ctx.plugin(brand)
  ctx.plugin(settings)
}
```

- [ ] **Step 4: 改写 client 入口为临时无条件挂载**

`src/client/index.ts` 整体替换为:

```ts
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import * as storeClient from './store/index.ts'

/**
 * Interim entry: mounts the store component unconditionally. Task 4 replaces
 * this with the enablement glue that follows the plugin-manager rows.
 * @param ctx - browser plugin context.
 */
export const inject = ['slots', 'locale']

export function apply(ctx: ClientContext): void {
  ctx.plugin(storeClient)
}
```

- [ ] **Step 5: 构建验证(client bundle 必须成功且含双 UI)**

Run: `cd 仓库根 && pnpm --filter dsh-quseit-agent run bundle && pnpm --filter dsh-quseit-agent run check && pnpm --filter dsh-quseit-agent run test`
Expected: 全 PASS;`plugins/quseit-agent/lib/client.js` 存在。抽查:`grep -c "skill-store" plugins/quseit-agent/lib/client.js` 非 0(settings locale 注册已编入)。

- [ ] **Step 6: Commit**

```bash
git add plugins/quseit-agent plugins/quseit-store
git commit -m "feat: move the store browser UI under the quseit-agent client bundle

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: enablement 胶水(按行状态挂/卸组件 UI)

**Files:**
- Create: `plugins/quseit-agent/src/client/enablement.ts`(纯逻辑,零运行时导入)
- Modify: `plugins/quseit-agent/src/client/index.ts`(换胶水)
- Test: `plugins/quseit-agent/test/enablement.test.mjs`

**Interfaces:**
- Consumes: Task 3 的 `storeClient` 插件对象;宿主 remote `ctx.remote.pluginInventory.list()` → `{ ok: true, value: { entries: … } }`(条目含 `moduleName`/`enabled`);事件 `ctx.remote.$on('plugin-manager/changed', cb)` 返回注销函数(模式出处:`dsh-harness/packages/client/ui-plugin-manager/src/client/index.ts:106-121`)。
- Produces: `enabledComponents(entries) → Set<string>`、`componentOf(moduleName) → string | undefined`、`reconcileComponents(ctx, components, wanted, fibers)`;组件注册表形状 `{ [subpath: string]: plugin | undefined }`(studio 落地时加一行 `'studio': studioClient` 即接入)。

- [ ] **Step 1: 写失败测试 enablement.test.mjs**

```js
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { componentOf, enabledComponents, PKG, reconcileComponents } from '../src/client/enablement.ts'

const entry = (moduleName, enabled) => ({ entryId: moduleName, moduleName, enabled, fiberPhase: 'active' })

test('componentOf maps this package subpaths only', () => {
  assert.equal(componentOf('dsh-quseit-agent/store'), 'store')
  assert.equal(componentOf('dsh-quseit-agent/studio'), 'studio')
  assert.equal(componentOf('dsh-quseit-agent'), undefined)
  assert.equal(componentOf('dsh-quseit-agent/store/deep'), undefined)
  assert.equal(componentOf('some-other-package/store'), undefined)
})

test('enabledComponents keeps enabled component rows and drops the rest', () => {
  const entries = [
    entry('dsh-quseit-agent/store', true),
    entry('dsh-quseit-agent/studio', false),
    entry('dsh-quseit-agent', true),
    entry('@deepseek-ai/dsh-llm', true),
  ]
  assert.deepEqual([...enabledComponents(entries)].sort(), ['store'])
})

test('reconcile mounts the missing, disposes the unwanted, keeps the running', () => {
  const mounted = [], disposed = []
  const fakeCtx = { plugin: (plugin) => { mounted.push(plugin.id); return { dispose: () => { disposed.push(plugin.id); return Promise.resolve() } } } }
  const components = { store: { id: 'store-ui' }, studio: undefined }
  const fibers = new Map()
  reconcileComponents(fakeCtx, components, new Set(['store']), fibers)
  assert.deepEqual(mounted, ['store-ui'])
  reconcileComponents(fakeCtx, components, new Set(), fibers)
  assert.deepEqual(disposed, ['store-ui'])
  reconcileComponents(fakeCtx, components, new Set(['store']), fibers)
  reconcileComponents(fakeCtx, components, new Set(['store']), fibers)
  assert.deepEqual(mounted, ['store-ui'], 'a wanted running component is not remounted')
})

test('a wanted component without a plugin never mounts (studio placeholder)', () => {
  const mounted = []
  const fakeCtx = { plugin: (plugin) => { mounted.push(plugin.id); return { dispose: () => {} } } }
  const fibers = new Map()
  reconcileComponents(fakeCtx, { studio: undefined }, new Set(['studio']), fibers)
  assert.deepEqual(mounted, [])
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/enablement.test.mjs`
Expected: FAIL(模块不存在)。

- [ ] **Step 3: 实现 src/client/enablement.ts**

```ts
/**
 * Enablement glue between the plugin-manager rows and this package's browser
 * halves. The client bundle is one per package (carried by the exact-name
 * row), so which component rows are switched on must be read from the Host
 * inventory: `ctx.remote.pluginInventory.list()` answers entries keyed by
 * row module name, and the `plugin-manager/changed` event says when to
 * re-read. Pure logic lives here with structural interfaces so node --test
 * can run it without a browser.
 */

/** This package: the specifier component rows extend with their subpath. */
export const PKG = 'dsh-quseit-agent'

/** Structural slice of a plugin-inventory entry the mapping reads. */
export interface InventoryEntry {
  readonly moduleName: string
  readonly enabled: boolean
}

/** Structural slice of a client context reconcile needs (tests fake it). */
export interface MountContext {
  plugin(plugin: object): { dispose(): void | Promise<void> }
}

/** The component subpath a row module name names, or undefined (carrier, foreign, or nested). */
export function componentOf(moduleName: string): string | undefined {
  if (!moduleName.startsWith(`${PKG}/`)) return undefined
  const sub = moduleName.slice(PKG.length + 1)
  return sub === '' || sub.includes('/') ? undefined : sub
}

/** The enabled component subpaths of this package among the inventory entries. */
export function enabledComponents(entries: readonly InventoryEntry[]): ReadonlySet<string> {
  const enabled = new Set<string>()
  for (const entry of entries) {
    if (entry.enabled !== true) continue
    const sub = componentOf(entry.moduleName)
    if (sub !== undefined) enabled.add(sub)
  }
  return enabled
}

/**
 * Mount and dispose child fibers so exactly the wanted components with a
 * registered plugin run. A wanted component without a plugin (the studio
 * placeholder) never mounts; an unwanted one disposes.
 */
export function reconcileComponents(
  ctx: MountContext,
  components: Readonly<Record<string, object | undefined>>,
  wanted: ReadonlySet<string>,
  fibers: Map<string, { dispose(): void | Promise<void> }>,
): void {
  for (const [sub, plugin] of Object.entries(components)) {
    const running = fibers.get(sub)
    if (wanted.has(sub) && plugin !== undefined) {
      if (running === undefined) fibers.set(sub, ctx.plugin(plugin))
    } else if (running !== undefined) {
      fibers.delete(sub)
      void running.dispose()
    }
  }
}
```

- [ ] **Step 4: 跑单测确认通过**

Run: `cd plugins/quseit-agent && node --test test/enablement.test.mjs`
Expected: 4 个 PASS。

- [ ] **Step 5: 改写 client 入口为胶水**

`src/client/index.ts` 整体替换为:

```ts
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import * as storeClient from './store/index.ts'
import { enabledComponents, reconcileComponents, type InventoryEntry } from './enablement.ts'

/**
 * The package's single browser bundle. Registers every component's UI as a
 * child fiber gated by the plugin-manager rows: the store component mounts
 * while its row runs, the studio component joins when it lands. When the
 * inventory cannot be read the fallback mounts every registered component
 * (the pre-glue behavior), logged once, never blocking boot.
 */
export const inject = ['slots', 'locale']

/** Component registry: row subpath → browser half. The studio entry lands with the studio. */
const COMPONENTS: Readonly<Record<string, object | undefined>> = { store: storeClient }

export function apply(ctx: ClientContext): void {
  const fibers = new Map<string, { dispose(): void | Promise<void> }>()
  const wanted = async (): Promise<ReadonlySet<string>> => {
    try {
      const inventory = await ctx.remote.pluginInventory.list() as
        | { ok: true, value: { entries: readonly InventoryEntry[] } }
        | { ok: false }
      if (inventory.ok) return enabledComponents(inventory.value.entries)
      ctx.logger.warn('quseit-agent: plugin inventory refused; mounting every component')
    } catch (error) {
      ctx.logger.warn('quseit-agent: plugin inventory unreachable; mounting every component', error)
    }
    return new Set(Object.keys(COMPONENTS))
  }
  ctx.effect(() => {
    let stopped = false
    const fibersLocal = fibers
    const sync = (): void => {
      void wanted().then(target => {
        if (stopped) return
        reconcileComponents(ctx, COMPONENTS, target, fibersLocal)
      })
    }
    sync()
    const off = ctx.remote.$on('plugin-manager/changed', sync)
    return () => {
      stopped = true
      off()
      for (const fiber of fibers.values()) void fiber.dispose()
    }
  }, 'quseit-agent: component enablement')
}
```

- [ ] **Step 6: 构建 + 全测 + 提交**

Run: `cd 仓库根 && pnpm --filter dsh-quseit-agent run bundle && pnpm --filter dsh-quseit-agent run check && pnpm --filter dsh-quseit-agent run test`
Expected: 全 PASS。

```bash
git add plugins/quseit-agent
git commit -m "feat: gate quseit-agent browser halves on plugin-manager row enablement

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

- [ ] **Step 7: 探针验证(实现首日风险项)**

真实 `dsh web` 起来后(或 Task 6 的 harness 同步后)在浏览器控制台确认:`ctx.remote.pluginInventory` 在第三方 client bundle 里可调(不被 remoteAccess 拦)。若被拦:胶水已按"读取失败→全挂"降级,行为等同现状,记录到本计划的执行备注,后续再接 `remoteAccess.whenAccess('pluginInventory/list', …)` 门。

---

### Task 5: 删除旧包 + 仓库收尾

**Files:**
- Delete: `plugins/quseit-store/`(整目录)
- Modify: `README.md`(根)
- Create: `plugins/quseit-agent/README.md`
- Modify: `plugins/placeholder/cordis.patch.yml`(注释里的 `dshx-qbuilder` 提法)
- Modify: `docs/superpowers/specs/2026-11-05-dsh-skill-studio-design.md`(归属修订注)

**Interfaces:**
- Consumes: Task 1-4 的最终结构。
- Produces: 仓库唯一插件包 `plugins/quseit-agent`;根 README 成为唯一入口文档。

- [ ] **Step 1: 删除旧包**

```bash
git rm -r plugins/quseit-store
```

残留检查:`grep -rn "quseit-store\|dshx-qbuilder" --include="*.ts" --include="*.mjs" --include="*.json" --include="*.md" --include="*.yml" . | grep -v node_modules | grep -v docs/superpowers`——历史设计文档(docs/superpowers)里的提及保留(它们是历史记录),其余命中清零(placeholder 注释、README、本计划自身除外)。

- [ ] **Step 2: 根 README 更新**

插件表行替换为:

```markdown
| `plugins/quseit-agent/` | `dsh-quseit-agent` | 品牌商店 + 技能工作室等多组件单包,插件管理器按行启停(见其目录内 README) |
```

"从单插件仓库迁移"节之后新增一节(旧节保留):

```markdown
## 从 dsh-quseit-store 迁移(2026-11)

`plugins/quseit-store` 已并入 `plugins/quseit-agent`:一个包、一条 patch 三行
(`quseit-skill-store` / `quseit-skill-studio` 组件行 + `quseit-agent` 承载行),
桌面端插件管理器可按组件行启停。已安装 profile 迁移一次:卸载 `dsh-quseit-store`,
导入 `dsh-quseit-agent` tarball(`plugins/quseit-agent` 下 `pnpm pack`)。旧行
`dshx-qbuilder` 的 `config:` 段不再对应任何行,品牌/商店配置需在新行下重配一次。
```

- [ ] **Step 3: 写 plugins/quseit-agent/README.md**

```markdown
# dsh-quseit-agent

Quseit 站点定制 DSH 插件的**单包多组件**形态:一个 tarball 安装,DSH 插件
管理界面按组件行启停。

## 组件(= patch 行)

| 行 id | 入口 | 宿主职责 | 浏览器 UI |
| --- | --- | --- | --- |
| `quseit-skill-store` | `dsh-quseit-agent/store` | 品牌注入、技能商店(SaaS 打包/购买/安装)、智空间入口 | 侧栏品牌位 + 设置分区 |
| `quseit-skill-studio` | `dsh-quseit-agent/studio` | 技能工作室(开发中,占位) | 工作室面板(开发中) |
| `quseit-agent`(承载行) | `dsh-quseit-agent` | 无——仅贡献唯一浏览器 bundle | 关闭 = 全部浏览器界面消失 |

浏览器半边按 `plugin-inventory` 行状态动态挂载(`src/client/enablement.ts`),
`plugin-manager/changed` 事件驱动刷新;清单读取失败时保守全挂。

## 日常

```sh
pnpm pack          # 产物 dsh-quseit-agent-<version>.tgz(prepack 自动构建)
pnpm test          # 单测(无需 DSH)
node e2e/run-e2e.mjs  # 需同步 harness 副本后运行(见仓库根 README 版本纪律)
```

行显示名/描述在 `locale/*.json`(管理界面按 subpath 解析)。
```

- [ ] **Step 4: placeholder 注释与 studio 设计稿修订注**

`plugins/placeholder/cordis.patch.yml` 第 2 行 `beside dshx-qbuilder` → `beside dshx-quseit-agent's rows`。
`docs/superpowers/specs/2026-11-05-dsh-skill-studio-design.md` 的"已确认的决策"表中"插件归属"行后追加脚注段:

```markdown
> 2026-11-05 修订:归属决策已被 `2026-11-05-dsh-quseit-agent-restructure-design.md`
> 取代——studio 不再独立成包,作为 `dsh-quseit-agent` 的组件落在
> `src/studio/`(行 id `quseit-skill-studio`,宿主入口 `./studio`,client 注册进
> `src/client/index.ts` 的组件表)。下文"工程脚手架"节按此解读。
```

- [ ] **Step 5: 全仓验证 + 提交**

Run: `cd 仓库根 && pnpm install && pnpm run check && pnpm run test && pnpm run bundle && pnpm --filter dsh-quseit-agent exec pnpm pack`
Expected: 全绿;产出 `plugins/quseit-agent/dsh-quseit-agent-0.1.0.tgz`。

```bash
git add -A
git commit -m "chore: retire dsh-quseit-store, fold docs into the quseit-agent package

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 6: 桌面/e2e 脚本适配与真机验证

**Files:**
- Move+Modify: `plugins/quseit-store/e2e/{check-desktop.mjs,prepare-desktop-home.mjs}` → `plugins/quseit-agent/e2e/`(Task 2 只移了 run-e2e/saas-mock;若旧包已删则从 git 历史恢复:`git checkout HEAD~n -- …`,按 Task 5 提交前的版本取)

**Interfaces:**
- Consumes: `packSkill` 自 `lib/store.js`;桌面 profile 管理(`%LOCALAPPDATA%\dshx-desktop\profiles/desktop`,Electron 托管,导入 tgz 走应用内插件管理器)。
- Produces: 可重复的桌面验证流程(README 引用)。

- [ ] **Step 1: 移入并适配两个桌面脚本**

```bash
git mv plugins/quseit-store/e2e/check-desktop.mjs plugins/quseit-agent/e2e/check-desktop.mjs
git mv plugins/quseit-store/e2e/prepare-desktop-home.mjs plugins/quseit-agent/e2e/prepare-desktop-home.mjs
```

(若 Task 5 已删旧包:`git show <Task4提交>:plugins/quseit-store/e2e/check-desktop.mjs` 恢复。)
改动点:
- `check-desktop.mjs:219-220`:`dsh-quseit-store` → `dsh-quseit-agent`(client.js roster 与 source 匹配串);
- `prepare-desktop-home.mjs:18`:`const PACKAGES = ['dsh-quseit-agent']`;`:40-41`:`bundles.includes('dsh-quseit-agent')` 与 `push('dsh-quseit-agent')`;
- `grep -n "quseit-store" plugins/quseit-agent/e2e/*.mjs` 清零。

- [ ] **Step 2: harness 副本同步(外部步骤,见仓库纪律)**

web profile 的 bundle 链接指向 harness 检出内的 vendored 副本(`C:/MyData/github_pro/deepseek-harness/custom/dsh-bundle-qbuilder`)。同步:`cd plugins/quseit-agent && pnpm pack`,把 tarball 内容解包覆盖到该副本目录(或按该目录现有方式重链);profile `package.json` 里的依赖名改为 `dsh-quseit-agent` 后 `pnpm install`。

- [ ] **Step 3: 真机验证清单(逐项记录结果)**

`node e2e/run-e2e.mjs`(仓库同步后):
1. 三行出现在管理界面,显示名:Quseit 技能商店 / Quseit 技能工作室 / Quseit 界面;
2. 关 `quseit-skill-studio` 行(占位组件):无报错,store 不受影响;
3. 关 `quseit-skill-store` 行:商店设置分区与品牌位消失,重开恢复;
4. 关 `quseit-agent` 承载行:全部浏览器 UI 消失、宿主路由仍在(404 由 UI 缺失自然体现);重开恢复;
5. 商店主流程回归(登录/库/安装/卸载)。

桌面端:应用内卸载 `dsh-quseit-store` → 导入 `dsh-quseit-agent-0.1.0.tgz` → 重复上面 1-4。

- [ ] **Step 4: 提交**

```bash
git add plugins/quseit-agent
git commit -m "test: adapt desktop and e2e scripts to the quseit-agent package

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## Self-Review 记录

- **Spec 覆盖**:三行 patch(T1)、包结构/exports(T1)、locale 显示名(T1)、宿主迁移与 brand 层级(T2)、客户端迁移与 assets 位置约束(T3)、enablement 胶水+失败兜底+changed 订阅(T4)、旧包删除/README/迁移文档/studio 稿修订(T5)、桌面迁移与 e2e(T6)——设计稿各节均有任务对应。studio 功能本体不在本计划(其设计稿另立计划),占位桩已交代。
- **占位符扫描**:所有代码块完整可抄;两处"按规则改导入"的指令配有 grep 命令与确切改法(层级规则),非空泛授权。
- **类型一致性**:`enabledComponents`/`componentOf`/`reconcileComponents`/`PKG` 名称在 T4 测试、实现、入口三处一致(T4 Step 5 已注明统一用全名);`storeClient` 的 `name = 'quseit-skill-store-ui'`;行 id 三元组全计划一致。
