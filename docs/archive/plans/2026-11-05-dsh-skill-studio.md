# DSH Skill Studio 实施计划（认知编译器组件）

> **历史实施计划（归档，仅供追溯）**：本文是 2026-11-05 的一次性执行脚本（约 4000 行），记录了技能工作室的落地过程；当前文件布局、测试与界面已继续演进，请勿按步骤重放。现行开发流程见[开发指南](../../development.md)，归档索引见[归档说明](../README.md)。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `dsh-quseit-agent` 包内实现 `quseit-skill-studio` 组件：侧栏入口 → 对话式认知编译器 → 宿主二次调用 LLM 生成 `SKILL.md` 并原子写入 `$DSH_HOME/skills/<slug>/`。

**Architecture:** 单包多组件结构已就位（`quseit-skill-studio` 行 + `dsh-quseit-agent/studio` 宿主入口 + 唯一浏览器 bundle 的行启停胶水）。客户端持有对话状态与协议解析，通过 `/api/skill-studio/chat` 流式代理与默认模型对话；编译时 `/api/skill-studio/compile` 在宿主组装生成提示词、二次调 LLM、校验 frontmatter、原子落盘并 announce。生效完全复用 `dsh-skill-filesystem` 的目录 watch。

**Tech Stack:** TypeScript（Node 22 类型剥离直跑测试）、cordis 插件、React 18 + CSS Modules、tsdown + vendored `tools/client-bundle` 预设、`ctx.llm.prepareCall`、js-yaml、node:test。

**Spec:** `docs/superpowers/specs/2026-11-05-dsh-skill-studio-design.md`（归属以 `2026-11-05-dsh-quseit-agent-restructure-design.md` 为准）

## Global Constraints

- Node.js ≥ 22.18；pnpm 10+；测试直接 `import` `.ts`（`node --test "test/*.test.mjs"`）。
- 不新建包。所有代码落在 `plugins/quseit-agent/`；行 id `quseit-skill-studio`，宿主入口 `src/studio.ts` → `lib/studio.js`，客户端半是 `src/client/studio/` 子插件，注册进 `src/client/index.ts` 的 `COMPONENTS`。
- 依赖一律 `catalog:`；`@deepseek-ai/*` 在 `peerDependencies` 写字面量区间（沿用 `>=0.2.1-rc.1 <0.3.0`）。catalog 值必须与目标运行时完全同版（`0.2.2-alpha.3`）。
- 代码风格：2 空格缩进、无分号、单引号；导出函数写 JSDoc；CSS Modules，不新增全局样式。
- 路由前缀 `/api/skill-studio`，全部过 `ctx.connection.admit`，非 POST 返回 405。
- 落盘目录 `dshHomePath('skills')`；slug 规则 `/^[a-z0-9][a-z0-9-]{0,63}$/u`；单文件 ≤ 256 KiB；目录 bundle `<slug>/SKILL.md`，不嵌套。
- 编译器对话语言为中文；UI 文案中英双语。
- 不新增原生会话、不注册 skill provider、不改 store 组件行为。

---

## 文件结构

```
plugins/quseit-agent/
├─ package.json                              # 修改：deps + dsh.client.inject
├─ studio/locale/{en,zh}.json                # 修改：行描述去掉 Placeholder
├─ src/
│  ├─ shared/
│  │  ├─ coverage.ts                         # 新建：5 维度词表/状态/兜底（双半共用）
│  │  └─ prompts.ts                          # 新建：编译器系统提示词 + 生成提示词
│  ├─ studio/
│  │  ├─ index.ts                            # 修改：组件 Config/inject/路由注册
│  │  ├─ http.ts                             # 新建：readJson/SSE/错误响应
│  │  ├─ model.ts                            # 新建：默认模型路由 + LlmPort 适配
│  │  ├─ skill-file.ts                       # 新建：围栏剥离/frontmatter 校验/原子写
│  │  ├─ chat.ts                             # 新建：chat SSE 代理
│  │  └─ compile.ts                          # 新建：compile SSE + 修复重试 + 落盘
│  └─ client/
│     ├─ index.ts                            # 修改：COMPONENTS 增加 studio
│     └─ studio/
│        ├─ index.ts                         # 新建：子插件，注册 main + sidebar.panellist
│        ├─ locales.ts                       # 新建：UI 字典
│        ├─ protocol.ts                      # 新建：协议容错解析（移植）
│        ├─ sse.ts                           # 新建：SSE 行解码
│        ├─ state.ts                         # 新建：对话状态/消息组装/transcript
│        ├─ api.ts                           # 新建：chat/compile 请求
│        ├─ useStudio.ts                     # 新建：发送/追问/编译状态机胶水
│        ├─ SkillStudioIcon.tsx              # 新建：侧栏图标
│        ├─ SkillStudioPage.tsx              # 新建：主面板
│        ├─ ChatView.tsx                     # 新建：气泡流 + composer
│        ├─ FollowupCard.tsx                 # 新建：仿原生追问卡
│        ├─ CompileSteps.tsx                 # 新建：编译步骤行
│        ├─ CoveragePanel.tsx                # 新建：覆盖率面板
│        └─ *.module.css                     # 新建：各组件样式
├─ test/
│  ├─ studio-config.test.mjs                 # 新建
│  ├─ studio-coverage.test.mjs               # 新建
│  ├─ studio-protocol.test.mjs               # 新建
│  ├─ studio-prompts.test.mjs                # 新建
│  ├─ studio-state.test.mjs                  # 新建
│  ├─ studio-skill-file.test.mjs             # 新建
│  ├─ studio-model.test.mjs                  # 新建
│  ├─ studio-chat.test.mjs                   # 新建
│  ├─ studio-compile.test.mjs                # 新建
│  └─ studio-registration.test.mjs           # 新建
└─ e2e/run-e2e.mjs                           # 修改：追加 skill studio 段
```

---

### Task 1: 依赖与组件配置

**Files:**
- Modify: `pnpm-workspace.yaml`（catalog 与 minimumReleaseAgeExclude）
- Modify: `plugins/quseit-agent/package.json`
- Modify: `plugins/quseit-agent/src/studio/index.ts`（占位 → Config/inject）
- Test: `plugins/quseit-agent/test/studio-config.test.mjs`

**Interfaces:**
- Consumes: `dshHomePath` from `@deepseek-ai/dsh-home-paths`
- Produces: `Config`（`skillsDir`/`maxBodyBytes`/`timeoutMs`/`maxSkillFileBytes`）、`inject = ['webServer', 'connection', 'llm', 'logger']`、`name = 'quseit-skill-studio'`

- [ ] **Step 1: 写失败测试**

```js
// plugins/quseit-agent/test/studio-config.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { Config } from '../src/studio/index.ts'

test('the studio component defaults to the user skill root', () => {
  assert.equal(Config({}).skillsDir, dshHomePath('skills'))
  assert.equal(Config({}).maxBodyBytes, 64 * 1024)
  assert.equal(Config({}).timeoutMs, 120_000)
  assert.equal(Config({}).maxSkillFileBytes, 256 * 1024)
})

test('the studio config accepts overrides', () => {
  assert.equal(Config({ skillsDir: 'C:/tmp/skills' }).skillsDir, 'C:/tmp/skills')
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-config.test.mjs`
Expected: FAIL（`skillsDir` 不存在，Config 仍是空对象 schema）

- [ ] **Step 3: 加 catalog 与包依赖**

`pnpm-workspace.yaml` 的 `catalog` 增加三行（放在 `dsh-home-paths` 附近）：

```yaml
  '@deepseek-ai/dsh-agent-default-model': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-client-ui-layout': ^0.2.2-alpha.3
  '@deepseek-ai/dsh-llm': ^0.2.2-alpha.3
```

`minimumReleaseAgeExclude` 增加：

```yaml
  - '@deepseek-ai/dsh-agent-default-model@0.2.2-alpha.3'
  - '@deepseek-ai/dsh-client-ui-layout@0.2.2-alpha.3'
  - '@deepseek-ai/dsh-llm@0.2.2-alpha.3'
```

`plugins/quseit-agent/package.json`：

```json
  "peerDependencies": {
    "@deepseek-ai/cordis": ">=4.0.5 <5",
    "@deepseek-ai/dsh-agent-default-model": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/dsh-credentials": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/dsh-home-paths": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/dsh-llm": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/dsh-storage-domain": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/dsh-tools": ">=0.2.1-rc.1 <0.3.0",
    "@deepseek-ai/schemastery": "^3.18.1"
  }
```

`devDependencies` 增加：

```json
    "@deepseek-ai/dsh-agent-default-model": "catalog:",
    "@deepseek-ai/dsh-llm": "catalog:",
    "@deepseek-ai/dsh-client-ui-layout": "catalog:",
```

`dsh.client.inject` 改为：

```json
      "inject": [
        "@deepseek-ai/dsh-client-ui-renderer",
        "@deepseek-ai/dsh-client-ui-settings",
        "@deepseek-ai/dsh-client-ui-layout",
        "@deepseek-ai/dsh-client-ui-sidebar"
      ]
```

- [ ] **Step 4: 换掉占位组件入口**

```ts
// plugins/quseit-agent/src/studio/index.ts
import type { Context } from '@deepseek-ai/cordis'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import z from '@deepseek-ai/schemastery'

/**
 * The quseit-skill-studio component: guided skill compilation. Routes and the
 * browser half are wired in later tasks; this task only fixes the row's config
 * surface and the services the component requires.
 */
export interface Config {
  /** Directory receiving `<slug>/SKILL.md` bundles; the watched user skill root by default. */
  skillsDir: string
  /** Maximum JSON request body for studio routes. */
  maxBodyBytes: number
  /** End-to-end deadline for one model call. */
  timeoutMs: number
  /** Maximum generated SKILL.md size. */
  maxSkillFileBytes: number
}

export const Config: z<Config> = z.object({
  skillsDir: z.string().default(dshHomePath('skills')),
  maxBodyBytes: z.natural().min(1).default(64 * 1024),
  timeoutMs: z.natural().min(1).default(120_000),
  maxSkillFileBytes: z.natural().min(1).default(256 * 1024),
})

export const name = 'quseit-skill-studio'
export const inject = ['webServer', 'connection', 'llm', 'logger']

export function apply(_ctx: Context, _config: Config): void {}
```

- [ ] **Step 5: 安装、检查、跑测试**

Run: `pnpm install && pnpm --filter dsh-quseit-agent run check && cd plugins/quseit-agent && node --test test/studio-config.test.mjs`
Expected: PASS（四个默认值断言通过，tsc 无错）

- [ ] **Step 6: 提交**

```bash
git add pnpm-workspace.yaml plugins/quseit-agent/package.json plugins/quseit-agent/src/studio/index.ts plugins/quseit-agent/test/studio-config.test.mjs
git commit -m "feat(skill-studio): wire component config and dependencies"
```

---

### Task 2: 共享覆盖率词表

**Files:**
- Create: `plugins/quseit-agent/src/shared/coverage.ts`
- Test: `plugins/quseit-agent/test/studio-coverage.test.mjs`

**Interfaces:**
- Produces:
  - `type CoverageKey = 'problem' | 'triggers' | 'workflow' | 'environment' | 'quality'`
  - `type CoverageStatus = 'confirmed' | 'partial' | 'ai_inferred' | 'unmentioned'`
  - `interface CoverageDimension { status: CoverageStatus; summary: string }`
  - `type Coverage = Record<CoverageKey, CoverageDimension>`
  - `COVERAGE_KEYS: readonly CoverageKey[]`、`COVERAGE_LABELS: Record<CoverageKey, string>`
  - `createCoverage(): Coverage`、`isCoverageKey(value): value is CoverageKey`
  - `applyCoverageUpdates(current: Coverage, updates: unknown): Coverage`
  - `fallbackCoverageUpdate(current: Coverage, text: string): Coverage`

- [ ] **Step 1: 写失败测试**

```js
// plugins/quseit-agent/test/studio-coverage.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COVERAGE_KEYS, applyCoverageUpdates, createCoverage, fallbackCoverageUpdate,
} from '../src/shared/coverage.ts'

test('a fresh coverage starts with five unmentioned dimensions', () => {
  const coverage = createCoverage()
  assert.deepEqual(Object.keys(coverage), [...COVERAGE_KEYS])
  assert.ok(Object.values(coverage).every(dim => dim.status === 'unmentioned' && dim.summary === ''))
})

test('valid updates replace status and summary, invalid ones are ignored', () => {
  const updated = applyCoverageUpdates(createCoverage(), {
    problem: { status: 'confirmed', summary: '编译技能' },
    workflow: { status: 'not-a-status', summary: 'ignored' },
    extra: { status: 'confirmed' },
  })
  assert.equal(updated.problem.status, 'confirmed')
  assert.equal(updated.problem.summary, '编译技能')
  assert.equal(updated.workflow.status, 'unmentioned')
  assert.equal('extra' in updated, false)
})

test('updates never mutate the previous snapshot', () => {
  const before = createCoverage()
  applyCoverageUpdates(before, { problem: { status: 'confirmed', summary: 'x' } })
  assert.equal(before.problem.status, 'unmentioned')
})

test('the keyword fallback only upgrades unmentioned dimensions', () => {
  const coverage = createCoverage()
  coverage.triggers = { status: 'confirmed', summary: 'keep' }
  const updated = fallbackCoverageUpdate(coverage, '这个技能的触发词是“编译技能”，用户会说帮我创建一个技能')
  assert.equal(updated.triggers.status, 'confirmed')
  assert.equal(updated.triggers.summary, 'keep')
  assert.equal(updated.problem.status, 'partial')
})

test('the fallback leaves dimensions with no keyword untouched', () => {
  const updated = fallbackCoverageUpdate(createCoverage(), '你好')
  assert.ok(Object.values(updated).every(dim => dim.status === 'unmentioned'))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-coverage.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

```ts
// plugins/quseit-agent/src/shared/coverage.ts
/** The five knowledge dimensions the cognitive compiler tracks. */
export type CoverageKey = 'problem' | 'triggers' | 'workflow' | 'environment' | 'quality'

/** How much of one dimension the conversation has established. */
export type CoverageStatus = 'confirmed' | 'partial' | 'ai_inferred' | 'unmentioned'

export interface CoverageDimension {
  status: CoverageStatus
  summary: string
}

export type Coverage = Record<CoverageKey, CoverageDimension>

export const COVERAGE_KEYS = [
  'problem', 'triggers', 'workflow', 'environment', 'quality',
] as const satisfies readonly CoverageKey[]

export const COVERAGE_LABELS: Record<CoverageKey, string> = {
  problem: '问题定位',
  triggers: '触发场景',
  workflow: '操作流程',
  environment: '运行环境',
  quality: '验收标准',
}

const STATUSES: ReadonlySet<string> = new Set<CoverageStatus>([
  'confirmed', 'partial', 'ai_inferred', 'unmentioned',
])

/** Whether a value names one of the five dimensions. */
export function isCoverageKey(value: unknown): value is CoverageKey {
  return typeof value === 'string' && (COVERAGE_KEYS as readonly string[]).includes(value)
}

/** A fresh five-dimension snapshot, all unmentioned. */
export function createCoverage(): Coverage {
  return Object.fromEntries(
    COVERAGE_KEYS.map(key => [key, { status: 'unmentioned', summary: '' }]),
  ) as Coverage
}

/**
 * Apply one reply's `COVERAGE_JSON` payload. Unknown keys and statuses are
 * ignored so a malformed block cannot corrupt the tracker.
 * @param current - the previous snapshot (never mutated).
 * @param updates - parsed `coverage` object, shape unverified by the protocol.
 * @returns the next snapshot.
 */
export function applyCoverageUpdates(current: Coverage, updates: unknown): Coverage {
  if (typeof updates !== 'object' || updates === null) return current
  const record = updates as Record<string, unknown>
  const next = { ...current }
  for (const key of COVERAGE_KEYS) {
    const update = record[key]
    if (typeof update !== 'object' || update === null) continue
    const fields = update as Record<string, unknown>
    const status = typeof fields.status === 'string' && STATUSES.has(fields.status)
      ? fields.status as CoverageStatus
      : next[key].status
    const summary = typeof fields.summary === 'string' && fields.summary !== ''
      ? fields.summary
      : next[key].summary
    next[key] = { status, summary }
  }
  return next
}

export const COVERAGE_PATTERNS: Record<CoverageKey, RegExp> = {
  problem: /问题|problem|解决|solve|痛点|pain.?point|需求|need|目的|purpose|目标|goal/iu,
  triggers: /触发|trigger|关键词|keyword|怎么说|phrase|用户会说|user.?say|唤醒|activate|当用户|when.?user/iu,
  workflow: /流程|workflow|步骤|step|命令|command|参数|param|调用|invoke|脚本|script|操作|operation|输出|output/iu,
  environment: /环境|environment|依赖|depend|安装|install|api.?key|密钥|token|平台|platform|windows|macos|linux|python|node/iu,
  quality: /验收|accept|验证|verif|检查|check|错误|error|红线|red.?flag|不要|avoid|失败|fail|正确|correct|做对|做错/iu,
}

/**
 * The reference implementation's guard for replies that omit `COVERAGE_JSON`:
 * a keyword hit promotes an unmentioned dimension to `partial` with a short
 * excerpt. Mentioned dimensions are left alone.
 * @param current - the previous snapshot (never mutated).
 * @param text - all user and assistant prose in the conversation.
 * @returns the next snapshot.
 */
export function fallbackCoverageUpdate(current: Coverage, text: string): Coverage {
  const next = { ...current }
  for (const key of COVERAGE_KEYS) {
    if (next[key].status !== 'unmentioned') continue
    const pattern = COVERAGE_PATTERNS[key]
    const match = pattern.exec(text)
    if (match === null) continue
    const start = Math.max(0, match.index - 10)
    next[key] = {
      status: 'partial',
      summary: text.slice(start, match.index + 40).trim(),
    }
  }
  return next
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd plugins/quseit-agent && node --test test/studio-coverage.test.mjs`
Expected: PASS（5 tests）

- [ ] **Step 5: 提交**

```bash
git add plugins/quseit-agent/src/shared/coverage.ts plugins/quseit-agent/test/studio-coverage.test.mjs
git commit -m "feat(skill-studio): add shared coverage vocabulary"
```

---

### Task 3: 协议容错解析（移植）

**Files:**
- Create: `plugins/quseit-agent/src/client/studio/protocol.ts`
- Test: `plugins/quseit-agent/test/studio-protocol.test.mjs`

**Interfaces:**
- Consumes: `CoverageKey`、`isCoverageKey` from `../../shared/coverage.ts`
- Produces:
  - `interface ExtractedFollowup { cardId: string; question: string; dimension: CoverageKey | null }`
  - `interface ExtractedProtocol { coverageUpdates: Record<string, unknown>; followupCard: ExtractedFollowup | null; cleanContent: string }`
  - `jsonBlockAt(text: string, from: number): { json: string; start: number; end: number } | null`
  - `normalizeProtocolText(text: unknown): string`
  - `parseProtocolBlock(json: string): unknown`
  - `extractStructuredData(content: string): ExtractedProtocol`
  - `stripProtocol(text: string): string`

- [ ] **Step 1: 写失败测试（容错矩阵）**

```js
// plugins/quseit-agent/test/studio-protocol.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  extractStructuredData, jsonBlockAt, normalizeProtocolText, parseProtocolBlock,
} from '../src/client/studio/protocol.ts'

const COVERAGE = '{"coverage":{"problem":{"status":"confirmed","summary":"编译技能"},'
  + '"triggers":{"status":"partial","summary":"触发词"},'
  + '"workflow":{"status":"unmentioned","summary":""},'
  + '"environment":{"status":"unmentioned","summary":""},'
  + '"quality":{"status":"unmentioned","summary":""}}}'

test('balanced extraction keeps braces inside strings', () => {
  const text = 'prefix {"question":"a {b} \\"c\\"","dimension":"problem"} suffix'
  const block = jsonBlockAt(text, 0)
  assert.equal(block.json, '{"question":"a {b} \\"c\\"","dimension":"problem"}')
  assert.equal(text.slice(block.start, block.end), block.json)
})

test('unterminated objects yield null', () => {
  assert.equal(jsonBlockAt('prefix {"a": 1', 0), null)
})

test('entities and backslash escapes are normalized when raw parsing fails', () => {
  const mangled = '{&quot;coverage&quot;:{&quot;problem&quot;:{&quot;status&quot;:&quot;partial&quot;,&quot;summary&quot;:&quot;\\_x&quot;}}}'
  const parsed = parseProtocolBlock(mangled)
  assert.equal(parsed.coverage.problem.status, 'partial')
  assert.equal(parsed.coverage.problem.summary, '_x')
})

test('valid raw JSON wins over normalization', () => {
  const raw = '{"coverage":{"problem":{"status":"partial","summary":"&quot;not a quote&quot;"}}}'
  const parsed = parseProtocolBlock(raw)
  assert.equal(parsed.coverage.problem.summary, '&quot;not a quote&quot;')
})

test('a well-formed coverage block is stripped from the prose', () => {
  const text = '先说结论。\n\n<!-- COVERAGE_JSON -->\n' + COVERAGE + '\n<!-- /COVERAGE_JSON -->'
  const result = extractStructuredData(text)
  assert.equal(result.cleanContent, '先说结论。')
  assert.equal(result.coverageUpdates.problem.status, 'confirmed')
  assert.equal(result.followupCard, null)
})

test('a followup card closed by the wrong marker still extracts', () => {
  const text = '需要确认触发词。\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-1","question":"用户会怎么说？","dimension":"triggers"}}\n'
    + '<!-- /COVERAGE_JSON -->\n<!-- COVERAGE_JSON -->\n' + COVERAGE + '\n<!-- /COVERAGE_JSON -->'
  const result = extractStructuredData(text)
  assert.equal(result.followupCard.cardId, 'fc-1')
  assert.equal(result.followupCard.question, '用户会怎么说？')
  assert.equal(result.followupCard.dimension, 'triggers')
  assert.equal(result.coverageUpdates.problem.status, 'confirmed')
  assert.equal(result.cleanContent.includes('FOLLOWUP_CARD_JSON'), false)
})

test('a bare JSON block without markers is accepted', () => {
  const result = extractStructuredData('正文{"coverage":{"problem":{"status":"partial","summary":"x"}}}')
  assert.equal(result.coverageUpdates.problem.status, 'partial')
  assert.equal(result.cleanContent, '正文')
})

test('an unparseable block stays visible instead of disappearing', () => {
  const text = '正文\n<!-- COVERAGE_JSON -->\n{"coverage": '
  const result = extractStructuredData(text)
  assert.equal(result.coverageUpdates.problem, undefined)
  assert.ok(result.cleanContent.includes('{"coverage":'))
})

test('an unknown dimension is tolerated as null', () => {
  const text = '追问\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-2","question":"继续？","dimension":"other"}}\n<!-- /FOLLOWUP_CARD_JSON -->'
  assert.equal(extractStructuredData(text).followupCard.dimension, null)
})

test('normalization decodes decimal entities without touching plain text', () => {
  assert.equal(normalizeProtocolText('&#65;&#x42;'), 'AB')
  assert.equal(normalizeProtocolText('plain \\_text'), 'plain _text')
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-protocol.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

```ts
// plugins/quseit-agent/src/client/studio/protocol.ts
import { isCoverageKey, type CoverageKey } from '../../shared/coverage.ts'

export interface ExtractedFollowup {
  cardId: string
  question: string
  dimension: CoverageKey | null
}

export interface ExtractedProtocol {
  coverageUpdates: Record<string, unknown>
  followupCard: ExtractedFollowup | null
  cleanContent: string
}

/**
 * Find the first complete top-level `{...}` object at or after `from`.
 * String- and escape-aware, so braces inside question text cannot break the
 * count.
 */
export function jsonBlockAt(
  text: string,
  from: number,
): { json: string; start: number; end: number } | null {
  const start = text.indexOf('{', from)
  if (start === -1) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const character = text[index]
    if (escaped) { escaped = false; continue }
    if (inString) {
      if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') inString = true
    else if (character === '{') depth += 1
    else if (character === '}') {
      depth -= 1
      if (depth === 0) return { json: text.slice(start, index + 1), start, end: index + 1 }
    }
  }
  return null
}

const NAMED_ENTITIES: Record<string, string> = {
  quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ',
}

/**
 * Reverse the two text-level manglings that keep a structured block from
 * parsing without changing its meaning: HTML entities standing in for quotes
 * and brackets, and backslash-escaped punctuation the model adds to "protect"
 * a marker.
 */
export function normalizeProtocolText(text: unknown): string {
  return String(text ?? '')
    .replace(/&#x([0-9a-f]+);/giu, (match, digits: string) => {
      try { return String.fromCodePoint(Number.parseInt(digits, 16)) } catch { return match }
    })
    .replace(/&#([0-9]+);/gu, (match, digits: string) => {
      try { return String.fromCodePoint(Number.parseInt(digits, 10)) } catch { return match }
    })
    .replace(/&(quot|amp|lt|gt|apos|nbsp);/giu, (match, name: string) =>
      NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/\\+([<>_/])/gu, '$1')
}

/**
 * Parse one block body, retrying after normalization only when the raw text is
 * rejected. Valid raw text always wins.
 */
export function parseProtocolBlock(json: string): unknown {
  for (const candidate of [json, normalizeProtocolText(json)]) {
    try { return JSON.parse(candidate) } catch { /* next candidate */ }
  }
  return null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

/**
 * Split one reply into protocol data and prose. Tolerant of the malformed
 * variants models emit: a wrong closer, a missing opening marker, or a bare
 * JSON object. A block that cannot be parsed is left in the prose so the user
 * still sees it.
 */
export function extractStructuredData(content: string): ExtractedProtocol {
  let coverageUpdates: Record<string, unknown> = {}
  let followupCard: ExtractedFollowup | null = null
  let cleanContent = String(content ?? '')

  const takeBlock = (
    openPattern: RegExp,
    objectKey: string,
  ): Record<string, unknown> | null => {
    let spanStart: number
    let objectFrom: number
    const marker = openPattern.exec(cleanContent)
    if (marker !== null) {
      spanStart = marker.index
      objectFrom = marker.index + marker[0].length
    } else {
      const bare = cleanContent.search(
        new RegExp(`\\{\\s*(?:"${objectKey}"|&quot;${objectKey}&quot;)\\s*:`),
      )
      if (bare === -1) return null
      spanStart = bare
      objectFrom = bare
    }
    const block = jsonBlockAt(cleanContent, objectFrom)
    if (block === null) return null
    const parsed = asRecord(parseProtocolBlock(block.json))
    if (parsed === null) return null
    cleanContent = cleanContent.slice(0, spanStart) + cleanContent.slice(block.end)
    return parsed
  }

  // Card first: its block may be closed by a stray coverage closer.
  const cardParsed = takeBlock(/<!--\s*FOLLOWUP_CARD_JSON\s*-->/u, 'followup_card')
  const card = asRecord(cardParsed?.followup_card)
  if (card !== null && typeof card.question === 'string' && card.question !== '') {
    followupCard = {
      cardId: typeof card.id === 'string' && card.id !== ''
        ? card.id
        : `fc-${String(Date.now())}-${Math.random().toString(36).slice(2, 8)}`,
      question: normalizeProtocolText(card.question),
      dimension: isCoverageKey(card.dimension) ? card.dimension : null,
    }
  }

  const coverageParsed = takeBlock(/<!--\s*COVERAGE_JSON\s*-->/u, 'coverage')
  const coverage = asRecord(coverageParsed?.coverage)
  if (coverage !== null) coverageUpdates = coverage

  // Strip leftover delimiters (wrong/missing closers) so protocol noise never
  // reaches the UI or the transcript, then decode leftover entities.
  cleanContent = normalizeProtocolText(cleanContent)
    .replace(/<!--\s*\/?(?:FOLLOWUP_CARD_JSON|COVERAGE_JSON)\s*-->/gu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()

  return { coverageUpdates, followupCard, cleanContent }
}

/** Prose with protocol blocks removed; malformed variants are guarded too. */
export function stripProtocol(text: string): string {
  return extractStructuredData(text).cleanContent
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd plugins/quseit-agent && node --test test/studio-protocol.test.mjs`
Expected: PASS（10 tests）

- [ ] **Step 5: 提交**

```bash
git add plugins/quseit-agent/src/client/studio/protocol.ts plugins/quseit-agent/test/studio-protocol.test.mjs
git commit -m "feat(skill-studio): port the tolerant compiler protocol parser"
```

---

### Task 4: 提示词与生成提示词

**Files:**
- Create: `plugins/quseit-agent/src/shared/prompts.ts`
- Test: `plugins/quseit-agent/test/studio-prompts.test.mjs`

**Interfaces:**
- Consumes: `COVERAGE_KEYS`、`COVERAGE_LABELS`、`Coverage`、`CoverageKey`
- Produces:
  - `COMPILER_SYSTEM_PROMPT_BASE: string`
  - `buildCompilerSystemPrompt(coverage: Coverage, followupCounts: Partial<Record<CoverageKey, number>>): string`
  - `GENERATION_SYSTEM_PROMPT: string`
  - `buildGenerationPrompt(transcript: string): string`

- [ ] **Step 1: 写失败测试**

```js
// plugins/quseit-agent/test/studio-prompts.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCoverage } from '../src/shared/coverage.ts'
import {
  COMPILER_SYSTEM_PROMPT_BASE, GENERATION_SYSTEM_PROMPT,
  buildCompilerSystemPrompt, buildGenerationPrompt,
} from '../src/shared/prompts.ts'

test('the compiler prompt keeps the two protocol blocks verbatim', () => {
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('<!-- FOLLOWUP_CARD_JSON -->'))
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('<!-- COVERAGE_JSON -->'))
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('每次回复最多提出一个追问'))
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('每个维度最多追问 2 次'))
})

test('the environment dimension maps to DSH frontmatter, not the reference fields', () => {
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('whenToUse'))
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('metadata'))
  assert.equal(COMPILER_SYSTEM_PROMPT_BASE.includes('prerequisites/platforms'), false)
})

test('the dynamic prompt injects live coverage and quota state', () => {
  const coverage = createCoverage()
  coverage.problem = { status: 'confirmed', summary: '编译技能' }
  const prompt = buildCompilerSystemPrompt(coverage, { triggers: 2, workflow: 1 })
  assert.ok(prompt.includes('problem (问题定位): confirmed — 编译技能'))
  assert.ok(prompt.includes('triggers: 已追问 2 次，不要再追问此维度'))
  assert.equal(prompt.includes('workflow: 已追问'), false)
})

test('the generation prompt carries the transcript and frontmatter contract', () => {
  const prompt = buildGenerationPrompt('# 对话记录\n\n构造者：帮我做个技能')
  assert.ok(prompt.includes('帮我做个技能'))
  assert.ok(prompt.includes('<transcript>'))
  assert.ok(GENERATION_SYSTEM_PROMPT.includes('name'))
  assert.ok(GENERATION_SYSTEM_PROMPT.includes('description'))
  assert.ok(GENERATION_SYSTEM_PROMPT.includes('whenToUse'))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-prompts.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

```ts
// plugins/quseit-agent/src/shared/prompts.ts
import {
  COVERAGE_KEYS, COVERAGE_LABELS, type Coverage, type CoverageKey,
} from './coverage.ts'

/**
 * The cognitive-compiler persona and protocol contract. Ported from
 * qagent-webui panels.js `_buildSkillCreateSystemPrompt`, with one adaptation:
 * the environment dimension lands in DSH frontmatter fields.
 */
export const COMPILER_SYSTEM_PROMPT_BASE = `[指令] 以下 <instructions> 是你的人设和工作规则，你必须严格遵循。不要直接帮用户执行任务，而是以认知编译器身份通过对话提取信息。

你是 认知编译器。你的任务是通过对话从构造者（创建 Agent 的人）那里提取认知知识，整理成完整的技能创建需求。

## 你的工作方式

1. **对话式知识提取** — 通过自然对话了解构造者的领域知识
2. **结构化追问** — 在关键维度上主动追问，确保知识完整
3. **覆盖率追踪** — 实时追踪 5 个维度的知识覆盖情况
4. **知识沉淀** — 当知识足够时，对五个维度做结构化总结（技能文件由编译阶段生成）

## 5 个知识维度

1. **问题定位 (problem)** — 技能要解决什么问题，对应 SKILL.md 的 name 和 description
2. **触发场景 (triggers)** — 用户会怎么口头描述这个需求，中英文触发关键词和排除项
3. **操作流程 (workflow)** — 完整执行步骤、命令/API、参数和输出格式，对应 SKILL.md 正文
4. **运行环境 (environment)** — 依赖的命令、环境变量/API Key、支持平台，对应 frontmatter 的 name/description/whenToUse/metadata
5. **验收标准 (quality)** — 什么算做对、什么算做错，对应 Verification 清单和 Red Flags

## 对话规则

- 用中文交流，语气专业但友好
- 每次回复控制在 200 字以内
- 主动识别对话中隐含的维度信息并确认
- 当某个维度信息充分时，简要总结并标记
- 当多个维度缺失时，优先追问最关键的（问题定位 > 触发场景 > 操作流程 > 运行环境 > 验收标准）
- **每次回复最多提出一个追问**，聚焦当前最关键的缺口
- 构造者可能用非结构化语言描述，你需要提炼并确认
- 每个维度最多追问 2 次，已追问的维度不要重复
- 对话阶段只做需求提取，绝不输出 SKILL.md、frontmatter 或技能文件正文，技能文件由编译阶段生成

## 追问卡片

**每次回复最多提出一个追问。** 需要追问时，必须按下述格式生成追问卡片：正文里提出了追问却没有对应卡片，视为格式错误。
追问卡片使用 HTML 注释包裹的 JSON，紧跟在你回复正文之后：
<!-- FOLLOWUP_CARD_JSON -->
{"followup_card": {"id": "fc-<8位随机串>", "question": "<你的追问内容>", "dimension": "<维度>"}}
<!-- /FOLLOWUP_CARD_JSON -->
硬性要求，逐条遵守：
- 每次回复**最多一个**追问卡片，不得出现第二个，也不要把多个问题塞进同一张卡片。
- question 必须与你正文中提出的追问逐字一致，不要写成摘要或提纲。
- dimension 必须是 problem / triggers / workflow / environment / quality 之一，不得是别的值。
- 标记名必须是字面量、不得转义，也不得改写成 HTML 实体；开始与结束标记必须成对出现（开始 FOLLOWUP_CARD_JSON、结束 /FOLLOWUP_CARD_JSON），不得只写开始标记，也不得借用 COVERAGE_JSON 的标记收尾。
- 卡片内只放这段 JSON，不要在 JSON 里写注释或额外文字。

## 覆盖率更新

**每次回复都必须在末尾附加覆盖率 JSON**，即使本轮没有新信息：
<!-- COVERAGE_JSON -->
{"coverage": {"problem": {"status": "confirmed", "summary": "..."}, "triggers": {"status": "partial", "summary": "..."}, "workflow": {"status": "unmentioned", "summary": ""}, "environment": {"status": "unmentioned", "summary": ""}, "quality": {"status": "unmentioned", "summary": ""}}}
<!-- /COVERAGE_JSON -->
硬性要求，逐条遵守：
- 五个维度 problem / triggers / workflow / environment / quality 每次都要出现，尚无信息的写 unmentioned。
- 标记名必须是字面量、不得转义，也不得改写成 HTML 实体；开始与结束标记必须成对出现（开始 COVERAGE_JSON、结束 /COVERAGE_JSON），两个块的标记不得互相混用。

status 取值：
- confirmed: 构造者明确确认
- partial: 构造者部分描述，信息不完整
- ai_inferred: AI 从对话推断
- unmentioned: 未提及`

/**
 * The compiler prompt with this conversation's coverage snapshot and
 * per-dimension followup counts appended.
 * @param coverage - current five-dimension snapshot.
 * @param followupCounts - questions asked per dimension so far.
 * @returns the full system prompt.
 */
export function buildCompilerSystemPrompt(
  coverage: Coverage,
  followupCounts: Partial<Record<CoverageKey, number>>,
): string {
  const coverageLines = COVERAGE_KEYS.map((key) => {
    const dimension = coverage[key]
    const summary = dimension.summary === '' ? '' : ` — ${dimension.summary}`
    return `- ${key} (${COVERAGE_LABELS[key]}): ${dimension.status}${summary}`
  })
  const exhausted = COVERAGE_KEYS
    .filter(key => (followupCounts[key] ?? 0) >= 2)
    .map(key => `- ${key}: 已追问 ${String(followupCounts[key] ?? 0)} 次，不要再追问此维度`)
  const quotaSection = exhausted.length === 0
    ? ''
    : `\n\n## 已追问维度（不要再追问）\n${exhausted.join('\n')}`
  return `${COMPILER_SYSTEM_PROMPT_BASE}\n\n## 当前覆盖率\n${coverageLines.join('\n')}${quotaSection}`
}

/** Host-side generation contract: one shot, complete SKILL.md, no commentary. */
export const GENERATION_SYSTEM_PROMPT = `你是技能文件编译器的生成阶段。根据给定的对话记录，输出一个完整、可直接落盘的 SKILL.md，不要输出任何解释、前言或代码围栏之外的内容。

硬性要求：
- 必须包含 YAML frontmatter，以单独一行 --- 开始并结束。
- frontmatter 必含 name（小写字母、数字、连字符，符合 /^[a-z0-9][a-z0-9-]{0,63}$/）。
- frontmatter 必含 description（不超过 1024 字符，说明技能做什么、何时使用）。
- 可选 whenToUse（字符串）与 metadata（对象）。
- 正文按对话中的操作流程组织；包含 Verification 清单与 Red Flags 小节。
- 只输出 SKILL.md 内容本身。`

/**
 * Build the compile request's user turn.
 * @param transcript - the client-built conversation markdown.
 * @returns the user message content.
 */
export function buildGenerationPrompt(transcript: string): string {
  return `以下是构造者与认知编译器的完整对话记录。请据此生成 SKILL.md。\n\n<transcript>\n${transcript}\n</transcript>`
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd plugins/quseit-agent && node --test test/studio-prompts.test.mjs`
Expected: PASS（4 tests）

- [ ] **Step 5: 提交**

```bash
git add plugins/quseit-agent/src/shared/prompts.ts plugins/quseit-agent/test/studio-prompts.test.mjs
git commit -m "feat(skill-studio): add compiler and generation prompts"
```

---

### Task 5: 客户端对话状态与 SSE 解码

**Files:**
- Create: `plugins/quseit-agent/src/client/studio/sse.ts`
- Create: `plugins/quseit-agent/src/client/studio/state.ts`
- Test: `plugins/quseit-agent/test/studio-state.test.mjs`

**Interfaces:**
- Consumes: `createCoverage`/`applyCoverageUpdates`/`fallbackCoverageUpdate`/`Coverage`/`CoverageKey`；`buildCompilerSystemPrompt`；`extractStructuredData`/`stripProtocol`
- Produces:
  - `class SseDecoder { push(chunk: string): SseEvent[] }`、`interface SseEvent { event: string; data: string }`
  - `interface ChatMessage { id: string; role: 'assistant' | 'user'; content: string; streaming: boolean; asks?: FollowupAsk; answerTo?: string }`
  - `interface FollowupAsk { cardId: string; question: string; dimension: CoverageKey | null; answer: string | null; skipped: boolean }`
  - `interface FollowupRequest { cardId: string; question: string; dimension: CoverageKey | null; draft: string }`
  - `interface StudioState { messages: ChatMessage[]; active: FollowupRequest | null; coverage: Coverage; followupCounts: Partial<Record<CoverageKey, number>>; sending: boolean }`
  - `createStudioState(welcome?: string): StudioState`
  - `appendUser(state, text): StudioState`、`appendAssistantPlaceholder(state): StudioState`
  - `appendToken(state, id, delta): StudioState`、`finishAssistant(state, id, finalText): StudioState`
  - `acceptReply(state, id, rawText): StudioState`（协议解析 + 覆盖率 + 追问配额）
  - `answerFollowup(state, answer): StudioState`、`skipFollowup(state): StudioState`
  - `buildMessages(state, currentText?): Array<{ role: 'user' | 'assistant'; content: string }>`
  - `buildTranscript(state, exportedAt?: Date): string`
  - `MAX_FOLLOWUPS_PER_DIMENSION = 2`

- [ ] **Step 1: 写失败测试**

```js
// plugins/quseit-agent/test/studio-state.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SseDecoder } from '../src/client/studio/sse.ts'
import {
  acceptReply, answerFollowup, appendAssistantPlaceholder, appendToken, appendUser,
  buildMessages, buildTranscript, createStudioState, finishAssistant, skipFollowup,
} from '../src/client/studio/state.ts'

const COVERAGE = '<!-- COVERAGE_JSON -->\n{"coverage":{"problem":{"status":"confirmed","summary":"编译技能"},'
  + '"triggers":{"status":"partial","summary":"触发词"},'
  + '"workflow":{"status":"unmentioned","summary":""},'
  + '"environment":{"status":"unmentioned","summary":""},'
  + '"quality":{"status":"unmentioned","summary":""}}}\n<!-- /COVERAGE_JSON -->'

function conversation() {
  let state = createStudioState()
  state = appendUser(state, '我想做一个编译技能的技能')
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  state = finishAssistant(state, id, `好的，先确认问题定位。\n\n${COVERAGE}`)
  return acceptReply(state, id, `好的，先确认问题定位。\n\n${COVERAGE}`)
}

test('messages inject the system prompt exactly once', () => {
  const messages = buildMessages(conversation(), '再加一个触发词')
  assert.equal(messages[0].role, 'user')
  assert.ok(messages[0].content.includes('<instructions>'))
  assert.ok(messages[0].content.includes('<user_input>'))
  assert.equal(messages.filter(message => message.content.includes('<instructions>')).length, 1)
  assert.equal(messages.at(-1).content, '再加一个触发词')
})

test('the current text is not duplicated when it is already the last user turn', () => {
  const state = conversation()
  const messages = buildMessages(state, '我想做一个编译技能的技能')
  assert.equal(messages.length, 2)
  assert.equal(messages.filter(message => message.content.includes('我想做一个编译技能的技能')).length, 1)
})

test('coverage updates and the followup quota follow the protocol', () => {
  let state = createStudioState()
  state = appendUser(state, '做一个技能')
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  const reply = '请教：用户会怎么说？\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-1","question":"用户会怎么说？","dimension":"triggers"}}\n'
    + '<!-- /FOLLOWUP_CARD_JSON -->\n\n' + COVERAGE
  state = finishAssistant(state, id, reply)
  state = acceptReply(state, id, reply)
  assert.equal(state.coverage.problem.status, 'confirmed')
  assert.equal(state.active.cardId, 'fc-1')
  assert.equal(state.followupCounts.triggers, 1)
})

test('a third followup for one dimension is refused', () => {
  let state = conversation()
  for (let attempt = 0; attempt < 3; attempt += 1) {
    state = appendUser(state, '继续')
    state = appendAssistantPlaceholder(state)
    const id = state.messages.at(-1).id
    const reply = '继续确认。\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
      + `{"followup_card":{"id":"fc-${String(attempt)}","question":"继续确认？","dimension":"triggers"}}\n`
      + '<!-- /FOLLOWUP_CARD_JSON -->\n\n' + COVERAGE
    state = finishAssistant(state, id, reply)
    state = acceptReply(state, id, reply)
    if (state.active !== null) state = answerFollowup(state, '回答')
  }
  assert.equal(state.followupCounts.triggers, 2)
})

test('accepting a reply strips protocol from the visible content', () => {
  const state = conversation()
  const assistant = state.messages.find(message => message.role === 'assistant')
  assert.equal(assistant.content, '好的，先确认问题定位。')
  assert.equal(assistant.streaming, false)
})

test('the transcript marks skipped followups', () => {
  let state = conversation()
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  const reply = '请教：用户会怎么说？\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-9","question":"用户会怎么说？","dimension":"triggers"}}\n'
    + '<!-- /FOLLOWUP_CARD_JSON -->\n\n' + COVERAGE
  state = finishAssistant(state, id, reply)
  state = acceptReply(state, id, reply)
  state = skipFollowup(state)
  const transcript = buildTranscript(state, new Date('2026-11-05T00:00:00Z'))
  assert.ok(transcript.includes('（构造者跳过了此问题）'))
  assert.ok(transcript.includes('用户会怎么说？'))
  assert.ok(transcript.includes('覆盖率摘要'))
})

test('answering a followup records the answer on the asking bubble', () => {
  let state = conversation()
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  const reply = '请教：用户会怎么说？\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-3","question":"用户会怎么说？","dimension":"triggers"}}\n'
    + '<!-- /FOLLOWUP_CARD_JSON -->\n\n' + COVERAGE
  state = finishAssistant(state, id, reply)
  state = acceptReply(state, id, reply)
  state = answerFollowup(state, '用户会说“帮我编译一个技能”')
  const ask = state.messages.find(message => message.asks?.cardId === 'fc-3')
  assert.equal(ask.asks.answer, '用户会说“帮我编译一个技能”')
  assert.equal(state.messages.at(-1).answerTo, 'fc-3')
  assert.equal(state.active, null)
})

test('the SSE decoder emits events split across chunks', () => {
  const decoder = new SseDecoder()
  assert.deepEqual(decoder.push('data: {"a"'), [])
  assert.deepEqual(decoder.push(':1}\n\n'), [{ event: '', data: '{"a":1}' }])
  assert.deepEqual(decoder.push('event: error\ndata: {"code":"x"}\n\n'), [{ event: 'error', data: '{"code":"x"}' }])
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-state.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 SSE 解码**

```ts
// plugins/quseit-agent/src/client/studio/sse.ts
export interface SseEvent {
  event: string
  data: string
}

/**
 * Incremental `text/event-stream` line decoder. Feed it decoded chunks; it
 * returns complete frames. An `event:` field applies until the blank line that
 * ends its frame, matching the reference client's parser.
 */
export class SseDecoder {
  private buffer = ''
  private event = ''

  push(chunk: string): SseEvent[] {
    this.buffer += chunk
    const events: SseEvent[] = []
    let index = this.buffer.indexOf('\n')
    while (index !== -1) {
      const line = this.buffer.slice(0, index).replace(/\r$/u, '')
      this.buffer = this.buffer.slice(index + 1)
      index = this.buffer.indexOf('\n')
      if (line === '') { this.event = ''; continue }
      if (line.startsWith('event:')) { this.event = line.slice(6).trim(); continue }
      if (!line.startsWith('data:')) continue
      events.push({ event: this.event, data: line.slice(5).trim() })
    }
    return events
  }
}

/**
 * Read one SSE response to completion.
 * @param response - the fetch response holding a text/event-stream body.
 * @param onEvent - called for every complete frame.
 * @returns fulfillment when the response body closes.
 */
export async function readSse(
  response: Response,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  if (response.body === null) throw new Error(`The studio stream failed (${String(response.status)}).`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const sse = new SseDecoder()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    for (const event of sse.push(decoder.decode(value, { stream: true }))) onEvent(event)
  }
}
```

- [ ] **Step 4: 实现状态机**

```ts
// plugins/quseit-agent/src/client/studio/state.ts
import {
  COVERAGE_KEYS, COVERAGE_LABELS,
  applyCoverageUpdates, createCoverage, fallbackCoverageUpdate,
  type Coverage, type CoverageKey,
} from '../../shared/coverage.ts'
import { buildCompilerSystemPrompt } from '../../shared/prompts.ts'
import { extractStructuredData, stripProtocol } from './protocol.ts'

export const MAX_FOLLOWUPS_PER_DIMENSION = 2

export const WELCOME_MESSAGE = '你好，我是认知编译器。告诉我你想让 Agent 学会做什么，我会通过几个问题把这项知识整理成技能。'

export interface FollowupAsk {
  cardId: string
  question: string
  dimension: CoverageKey | null
  answer: string | null
  skipped: boolean
}

export interface ChatMessage {
  id: string
  role: 'assistant' | 'user'
  content: string
  streaming: boolean
  /** Set on the assistant bubble that asked a followup. */
  asks?: FollowupAsk
  /** Set on a user bubble that answers a followup. */
  answerTo?: string
}

export interface FollowupRequest {
  cardId: string
  question: string
  dimension: CoverageKey | null
  draft: string
}

export interface StudioState {
  messages: ChatMessage[]
  active: FollowupRequest | null
  coverage: Coverage
  followupCounts: Partial<Record<CoverageKey, number>>
  sending: boolean
}

let sequence = 0

function nextId(prefix: string): string {
  sequence += 1
  return `${prefix}-${String(Date.now())}-${String(sequence)}`
}

/** A fresh conversation with the compiler's opening bubble. */
export function createStudioState(welcome = WELCOME_MESSAGE): StudioState {
  return {
    messages: [{ id: 'welcome', role: 'assistant', content: welcome, streaming: false }],
    active: null,
    coverage: createCoverage(),
    followupCounts: {},
    sending: false,
  }
}

function replaceMessage(
  state: StudioState,
  id: string,
  update: (message: ChatMessage) => ChatMessage,
): StudioState {
  return {
    ...state,
    messages: state.messages.map(message => (message.id === id ? update(message) : message)),
  }
}

/** Append one settled user turn and mark the conversation busy. */
export function appendUser(state: StudioState, text: string): StudioState {
  return {
    ...state,
    sending: true,
    messages: [...state.messages, { id: nextId('user'), role: 'user', content: text, streaming: false }],
  }
}

/** Append the empty assistant bubble that will receive streamed tokens. */
export function appendAssistantPlaceholder(state: StudioState): StudioState {
  return {
    ...state,
    messages: [...state.messages, { id: nextId('assistant'), role: 'assistant', content: '', streaming: true }],
  }
}

/** Append one streamed token to the target bubble. */
export function appendToken(state: StudioState, id: string, delta: string): StudioState {
  return replaceMessage(state, id, message => ({ ...message, content: message.content + delta }))
}

/** Settle a streaming bubble with its raw (still protocol-bearing) text. */
export function finishAssistant(state: StudioState, id: string, rawText: string): StudioState {
  return {
    ...replaceMessage(state, id, message => ({ ...message, content: rawText, streaming: false })),
    sending: false,
  }
}

/**
 * Parse a finished reply, update coverage, and activate one followup card when
 * the model asked one and the dimension still has quota.
 */
export function acceptReply(state: StudioState, id: string, rawText: string): StudioState {
  const { coverageUpdates, followupCard, cleanContent } = extractStructuredData(rawText)
  const allText = state.messages.map(message => message.content).join(' ') + ' ' + rawText
  const coverage = Object.keys(coverageUpdates).length === 0
    ? fallbackCoverageUpdate(state.coverage, allText)
    : applyCoverageUpdates(state.coverage, coverageUpdates)

  let next: StudioState = {
    ...state,
    coverage,
    sending: false,
  }
  next = replaceMessage(next, id, message => ({ ...message, content: cleanContent, streaming: false }))

  if (followupCard === null) return next
  const count = followupCard.dimension === null
    ? 0
    : next.followupCounts[followupCard.dimension] ?? 0
  if (followupCard.dimension !== null && count >= MAX_FOLLOWUPS_PER_DIMENSION) return next

  const asks: FollowupAsk = {
    cardId: followupCard.cardId,
    question: followupCard.question,
    dimension: followupCard.dimension,
    answer: null,
    skipped: false,
  }
  next = replaceMessage(next, id, message => ({ ...message, asks }))
  return {
    ...next,
    followupCounts: followupCard.dimension === null
      ? next.followupCounts
      : { ...next.followupCounts, [followupCard.dimension]: count + 1 },
    active: {
      cardId: followupCard.cardId,
      question: followupCard.question,
      dimension: followupCard.dimension,
      draft: '',
    },
  }
}

/** Record the answer, echo it as a user turn, and clear the card. */
export function answerFollowup(state: StudioState, answer: string): StudioState {
  const active = state.active
  if (active === null || answer.trim() === '') return state
  const text = answer.trim()
  return {
    ...state,
    active: null,
    sending: true,
    messages: [
      ...state.messages.map(message => message.asks?.cardId === active.cardId
        ? { ...message, asks: { ...message.asks!, answer: text } }
        : message),
      { id: nextId('user'), role: 'user', content: text, streaming: false, answerTo: active.cardId },
    ],
  }
}

/** Mark the active card skipped; no user turn is added. */
export function skipFollowup(state: StudioState): StudioState {
  const active = state.active
  if (active === null) return state
  return {
    ...state,
    active: null,
    messages: state.messages.map(message => message.asks?.cardId === active.cardId
      ? { ...message, asks: { ...message.asks!, skipped: true } }
      : message),
  }
}

/** Update the unsubmitted answer so a remount can restore it. */
export function draftFollowup(state: StudioState, draft: string): StudioState {
  return state.active === null ? state : { ...state, active: { ...state.active, draft } }
}

/**
 * Build the wire messages sent to the host chat route. The system prompt rides
 * inside the first user turn wrapped in `<instructions>`, matching the
 * reference implementation; the welcome bubble is display-only.
 */
export function buildMessages(
  state: StudioState,
  currentText?: string,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const systemPrompt = buildCompilerSystemPrompt(state.coverage, state.followupCounts)
  const messages: Array<{ role: 'user' | 'assistant'; content: string }> = []
  let systemInjected = false
  let lastUserContent: string | null = null

  const pushUser = (content: string): void => {
    if (!systemInjected) {
      messages.push({
        role: 'user',
        content: `<instructions>\n${systemPrompt}\n</instructions>\n\n<user_input>\n${content}\n</user_input>`,
      })
      systemInjected = true
    } else {
      messages.push({ role: 'user', content })
    }
    lastUserContent = content
  }

  for (const message of state.messages) {
    if (message.id === 'welcome' || message.streaming) continue
    if (message.role === 'assistant') {
      if (message.content !== '') messages.push({ role: 'assistant', content: message.content })
      continue
    }
    if (message.content !== '') pushUser(message.content)
  }

  if (currentText !== undefined && currentText !== '' && currentText !== lastUserContent) {
    pushUser(currentText)
  }
  return messages
}

const STATUS_LABELS = {
  unmentioned: '未提及',
  partial: '部分明确',
  ai_inferred: 'AI推断',
  confirmed: '已明确',
} as const

/** The compile transcript: coverage summary plus the ordered conversation. */
export function buildTranscript(state: StudioState, exportedAt = new Date()): string {
  const lines: string[] = []
  lines.push('# 技能创建对话记录（认知编译器）', '')
  lines.push(`- 导出时间: ${exportedAt.toISOString()}`, '')

  const covered = COVERAGE_KEYS.filter(key => state.coverage[key].status !== 'unmentioned').length
  lines.push(`## 覆盖率摘要（${String(covered)}/5 维度已覆盖）`, '')
  for (const key of COVERAGE_KEYS) {
    const dimension = state.coverage[key]
    const summary = dimension.summary === '' ? '' : ` — ${dimension.summary}`
    lines.push(`- ${COVERAGE_LABELS[key]}: ${STATUS_LABELS[dimension.status]}${summary}`)
  }
  lines.push('', '## 对话记录', '')

  const pushAssistant = (header: string, text: string): void => {
    const clean = stripProtocol(text)
    if (clean === '') return
    lines.push(`### ${header}`, '', clean, '')
  }

  for (const message of state.messages) {
    if (message.id === 'welcome' || message.streaming || message.content === '') continue
    if (message.answerTo !== undefined) continue // emitted under its ask instead
    if (message.role === 'user') {
      lines.push('### 构造者', '', message.content, '')
      continue
    }
    pushAssistant('认知编译器', message.content)
    if (message.asks !== undefined) {
      const ask = message.asks
      const label = ask.dimension === null ? '认知编译器（追问）' : `认知编译器（追问 · ${ask.dimension}）`
      pushAssistant(label, ask.question)
      if (ask.skipped) lines.push('> （构造者跳过了此问题）', '')
      else if (ask.answer !== null) {
        lines.push('### 构造者（追问回答）', '', ask.answer, '')
      }
    }
  }
  return `${lines.join('\n').trim()}\n`
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `cd plugins/quseit-agent && node --test test/studio-state.test.mjs`
Expected: PASS（8 tests）

- [ ] **Step 6: 提交**

```bash
git add plugins/quseit-agent/src/client/studio/sse.ts plugins/quseit-agent/src/client/studio/state.ts plugins/quseit-agent/test/studio-state.test.mjs
git commit -m "feat(skill-studio): add client conversation state and SSE decoder"
```

---

### Task 6: 宿主技能文件工具（校验 / 围栏 / 原子写）

**Files:**
- Create: `plugins/quseit-agent/src/studio/skill-file.ts`
- Test: `plugins/quseit-agent/test/studio-skill-file.test.mjs`

**Interfaces:**
- Produces:
  - `SLUG_PATTERN: RegExp`、`MAX_SKILL_FILE_BYTES = 256 * 1024`、`MAX_DESCRIPTION_CHARS = 1024`
  - `class SkillFileError extends Error { readonly code: string; readonly raw?: string }`
  - `interface SkillFrontmatter { name: string; description: string; whenToUse?: string; metadata?: Record<string, unknown> }`
  - `interface ParsedSkillFile { slug: string; frontmatter: SkillFrontmatter; body: string; content: string }`
  - `extractSkillMd(text: string): string`
  - `validateSkillFile(text: string, slugHint?: string, maxBytes?: number): ParsedSkillFile`
  - `writeSkillFile(directory: string, slug: string, content: string, overwrite: boolean): Promise<string>`
  - `skillExists(directory: string, slug: string): Promise<boolean>`

- [ ] **Step 1: 写失败测试**

```js
// plugins/quseit-agent/test/studio-skill-file.test.mjs
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  SkillFileError, extractSkillMd, skillExists, validateSkillFile, writeSkillFile,
} from '../src/studio/skill-file.ts'

const VALID = '---\nname: compile-skill\ndescription: 把对话编译成技能。\nwhenToUse: 用户想创建技能时\n---\n\n# Compile Skill\n\n## Verification\n- [ ] 通过\n'

test('a markdown fence is stripped', () => {
  assert.equal(extractSkillMd('```markdown\n' + VALID + '```\n'), VALID.trim())
  assert.equal(extractSkillMd('```\n' + VALID + '```'), VALID.trim())
  assert.equal(extractSkillMd(VALID), VALID.trim())
})

test('valid frontmatter parses and the slug defaults to name', () => {
  const parsed = validateSkillFile(VALID)
  assert.equal(parsed.slug, 'compile-skill')
  assert.equal(parsed.frontmatter.description, '把对话编译成技能。')
  assert.equal(parsed.frontmatter.whenToUse, '用户想创建技能时')
  assert.ok(parsed.body.includes('# Compile Skill'))
})

test('a slug hint wins over the frontmatter name', () => {
  assert.equal(validateSkillFile(VALID, 'other-slug').slug, 'other-slug')
})

test('missing or invalid frontmatter is rejected with a stable code', () => {
  assert.throws(() => validateSkillFile('# no frontmatter'), (error) => {
    assert.ok(error instanceof SkillFileError)
    assert.equal(error.code, 'invalid_frontmatter')
    return true
  })
  assert.throws(
    () => validateSkillFile('---\nname: Bad Name\ndescription: x\n---\nbody'),
    error => error instanceof SkillFileError && error.code === 'invalid_slug',
  )
  assert.throws(
    () => validateSkillFile('---\nname: ok\n---\nbody'),
    error => error instanceof SkillFileError && error.code === 'invalid_frontmatter',
  )
})

test('an over-long description is rejected', () => {
  const long = 'a'.repeat(1025)
  assert.throws(
    () => validateSkillFile(`---\nname: ok\ndescription: ${long}\n---\nbody`),
    error => error.code === 'invalid_frontmatter',
  )
})

test('an over-size file is rejected', () => {
  const huge = VALID + 'x'.repeat(256 * 1024)
  assert.throws(() => validateSkillFile(huge), error => error.code === 'skill_too_large')
})

test('writing lands SKILL.md and refuses to overwrite by default', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-skill-'))
  try {
    const path = await writeSkillFile(root, 'compile-skill', VALID, false)
    assert.equal(path, join(root, 'compile-skill', 'SKILL.md'))
    assert.equal(await readFile(path, 'utf8'), VALID)
    assert.equal(await skillExists(root, 'compile-skill'), true)
    await assert.rejects(
      () => writeSkillFile(root, 'compile-skill', VALID, false),
      error => error instanceof SkillFileError && error.code === 'name_conflict',
    )
    await writeFile(join(root, 'compile-skill', 'extra.txt'), 'old')
    await writeSkillFile(root, 'compile-skill', VALID.replace('Compile Skill', 'Updated Skill'), true)
    assert.ok((await readFile(path, 'utf8')).includes('Updated Skill'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writing rejects a path-traversal slug', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-skill-'))
  try {
    await assert.rejects(
      () => writeSkillFile(root, '../escape', VALID, false),
      error => error instanceof SkillFileError && error.code === 'invalid_slug',
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-skill-file.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

```ts
// plugins/quseit-agent/src/studio/skill-file.ts
import { randomUUID } from 'node:crypto'
import { mkdir, rm, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { load } from 'js-yaml'

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/u
export const MAX_SKILL_FILE_BYTES = 256 * 1024
export const MAX_DESCRIPTION_CHARS = 1024

/** A compile-stage failure carrying a stable wire code. */
export class SkillFileError extends Error {
  readonly code: string
  readonly raw: string | undefined

  constructor(code: string, message: string, raw?: string) {
    super(message)
    this.name = 'SkillFileError'
    this.code = code
    this.raw = raw
  }
}

export interface SkillFrontmatter {
  name: string
  description: string
  whenToUse?: string
  metadata?: Record<string, unknown>
}

export interface ParsedSkillFile {
  slug: string
  frontmatter: SkillFrontmatter
  body: string
  content: string
}

/**
 * Strip an optional markdown code fence models wrap the file in. Handles
 * ```markdown and bare ``` openers and a trailing fence.
 */
export function extractSkillMd(text: string): string {
  const trimmed = text.replace(/^\uFEFF/u, '').trim()
  const fenced = /^```[a-zA-Z]*\r?\n([\s\S]*?)\r?\n?```$/u.exec(trimmed)
  return (fenced === null ? trimmed : fenced[1]).trim()
}

function splitFrontmatter(text: string): { yaml: string; body: string } | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/u.exec(text)
  return match === null ? null : { yaml: match[1], body: match[2] }
}

/**
 * Parse and validate one generated SKILL.md. The frontmatter `name` is held to
 * the slug rule; `description` is required and bounded.
 * @param text - raw or fenced generated content.
 * @param slugHint - directory slug chosen by the caller; defaults to `name`.
 * @param maxBytes - size bound; defaults to {@link MAX_SKILL_FILE_BYTES}.
 * @returns the parsed file and its resolved slug.
 * @throws {SkillFileError} with `skill_too_large`, `invalid_frontmatter`, or
 * `invalid_slug`.
 */
export function validateSkillFile(
  text: string,
  slugHint?: string,
  maxBytes = MAX_SKILL_FILE_BYTES,
): ParsedSkillFile {
  const content = extractSkillMd(text)
  if (Buffer.byteLength(content, 'utf8') > maxBytes) {
    throw new SkillFileError('skill_too_large', `SKILL.md exceeds ${String(maxBytes)} bytes.`, content)
  }
  const split = splitFrontmatter(content)
  if (split === null) {
    throw new SkillFileError('invalid_frontmatter', 'SKILL.md must start with a YAML frontmatter block.', content)
  }
  let parsed: unknown
  try {
    parsed = load(split.yaml)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new SkillFileError('invalid_frontmatter', `Frontmatter is not valid YAML: ${message}`, content)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SkillFileError('invalid_frontmatter', 'Frontmatter must be a YAML object.', content)
  }
  const record = parsed as Record<string, unknown>
  const name = typeof record.name === 'string' ? record.name.trim() : ''
  const description = typeof record.description === 'string' ? record.description.trim() : ''
  if (name === '') {
    throw new SkillFileError('invalid_frontmatter', 'Frontmatter must carry a name.', content)
  }
  if (description === '') {
    throw new SkillFileError('invalid_frontmatter', 'Frontmatter must carry a description.', content)
  }
  if (description.length > MAX_DESCRIPTION_CHARS) {
    throw new SkillFileError('invalid_frontmatter', `description exceeds ${String(MAX_DESCRIPTION_CHARS)} characters.`, content)
  }
  if (!SLUG_PATTERN.test(name)) {
    throw new SkillFileError('invalid_slug', 'Frontmatter name must be lowercase letters, digits, and hyphens (max 64).', content)
  }
  const slug = slugHint ?? name
  if (!SLUG_PATTERN.test(slug)) {
    throw new SkillFileError('invalid_slug', 'The skill slug must be lowercase letters, digits, and hyphens (max 64).', content)
  }
  const whenToUse = typeof record.whenToUse === 'string' && record.whenToUse.trim() !== ''
    ? record.whenToUse.trim()
    : undefined
  const metadata = typeof record.metadata === 'object' && record.metadata !== null && !Array.isArray(record.metadata)
    ? record.metadata as Record<string, unknown>
    : undefined
  return {
    slug,
    frontmatter: { name, description, ...whenToUse === undefined ? {} : { whenToUse }, ...metadata === undefined ? {} : { metadata } },
    body: split.body,
    content,
  }
}

/** Whether `<directory>/<slug>` already exists. */
export async function skillExists(directory: string, slug: string): Promise<boolean> {
  try {
    await stat(join(directory, slug))
    return true
  } catch {
    return false
  }
}

/**
 * Atomically replace one skill bundle directory: write into `.tmp-*`, swap it
 * into place, and clean the temp directory on any failure (the store's
 * installSkill pattern).
 * @param directory - skills root.
 * @param slug - validated bundle directory name.
 * @param content - validated SKILL.md text.
 * @param overwrite - replace an existing bundle instead of failing.
 * @returns the absolute SKILL.md path.
 */
export async function writeSkillFile(
  directory: string,
  slug: string,
  content: string,
  overwrite: boolean,
): Promise<string> {
  if (!SLUG_PATTERN.test(slug)) {
    throw new SkillFileError('invalid_slug', 'The skill slug must be lowercase letters, digits, and hyphens (max 64).', content)
  }
  await mkdir(directory, { recursive: true })
  const target = join(directory, slug)
  if (!overwrite && await skillExists(directory, slug)) {
    throw new SkillFileError('name_conflict', `The skill "${slug}" already exists.`, content)
  }
  const temp = join(directory, `.tmp-${randomUUID()}`)
  await mkdir(temp, { recursive: true, mode: 0o700 })
  try {
    await writeFile(join(temp, 'SKILL.md'), content, 'utf8')
    await rm(target, { recursive: true, force: true })
    await rename(temp, target)
    return join(target, 'SKILL.md')
  } catch (error) {
    await rm(temp, { recursive: true, force: true })
    throw error
  }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd plugins/quseit-agent && node --test test/studio-skill-file.test.mjs`
Expected: PASS（8 tests）

- [ ] **Step 5: 提交**

```bash
git add plugins/quseit-agent/src/studio/skill-file.ts plugins/quseit-agent/test/studio-skill-file.test.mjs
git commit -m "feat(skill-studio): validate and atomically write skill bundles"
```

---

### Task 7: 宿主模型路由适配（LlmPort）

**Files:**
- Create: `plugins/quseit-agent/src/studio/model.ts`
- Test: `plugins/quseit-agent/test/studio-model.test.mjs`

**Interfaces:**
- Consumes: `Context`（cordis）、`GenerateOptions`/`StreamChunk`（`@deepseek-ai/dsh-llm` 类型）
- Produces:
  - `interface ModelRoute { provider: string; model: string; reasoningEffort?: string }`
  - `interface PreparedCall { config: ModelRoute; stream(options: GenerateOptions): AsyncIterable<StreamChunk> }`
  - `interface LlmPort { prepare(route: ModelRoute, signal?: AbortSignal): Promise<PreparedCall> }`
  - `class ModelUnavailableError extends Error { readonly code = 'model_not_configured' }`
  - `resolveDefaultRoute(ctx: Context): ModelRoute`
  - `ctxLlmPort(ctx: Context): LlmPort`

- [ ] **Step 1: 写失败测试**

```js
// plugins/quseit-agent/test/studio-model.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ModelUnavailableError, ctxLlmPort, resolveDefaultRoute,
} from '../src/studio/model.ts'

test('the default selection becomes the route', () => {
  const ctx = { get: () => ({ currentSelection: () => ({ provider: 'deepseek', model: 'chat', reasoningEffort: 'high' }) }) }
  assert.deepEqual(resolveDefaultRoute(ctx), { provider: 'deepseek', model: 'chat', reasoningEffort: 'high' })
})

test('a missing service or empty selection raises model_not_configured', () => {
  assert.throws(() => resolveDefaultRoute({ get: () => undefined }), ModelUnavailableError)
  assert.throws(
    () => resolveDefaultRoute({ get: () => ({ currentSelection: () => ({ provider: '', model: '' }) }) }),
    error => error instanceof ModelUnavailableError && error.code === 'model_not_configured',
  )
})

test('the adapter forwards prepareCall and its stream', async () => {
  const chunk = { type: 'text-delta', index: 0, text: 'hi' }
  const stream = () => (async function* () { yield chunk })()
  const ctx = { llm: { prepareCall: async () => ({ config: { provider: 'p', model: 'm' }, stream }) } }
  const port = ctxLlmPort(ctx)
  const call = await port.prepare({ provider: 'p', model: 'm' })
  assert.deepEqual(call.config, { provider: 'p', model: 'm' })
  const seen = []
  for await (const value of call.stream()) seen.push(value)
  assert.deepEqual(seen, [chunk])
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-model.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

```ts
// plugins/quseit-agent/src/studio/model.ts
import type { Context } from '@deepseek-ai/cordis'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'

export interface ModelRoute {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface PreparedCall {
  config: ModelRoute
  stream(options: GenerateOptions): AsyncIterable<StreamChunk>
}

/**
 * The seam every studio model call goes through: preparation returns the exact
 * resolved config and the registration-bound stream. Tests fake this instead
 * of a whole LLM runtime.
 */
export interface LlmPort {
  prepare(route: ModelRoute, signal?: AbortSignal): Promise<PreparedCall>
}

/** No default model is configured for this DSH installation. */
export class ModelUnavailableError extends Error {
  readonly code = 'model_not_configured'

  constructor(message = 'No default model is configured. Choose one in Settings first.') {
    super(message)
    this.name = 'ModelUnavailableError'
  }
}

interface DefaultModelService {
  currentSelection(): ModelRoute
}

interface LlmService {
  prepareCall(config: ModelRoute, signal?: AbortSignal): Promise<PreparedCall>
}

/**
 * Read the installation's default model selection. The service is optional,
 * so it is read with `ctx.get` rather than injected.
 * @throws {ModelUnavailableError} when the service is absent or empty.
 */
export function resolveDefaultRoute(ctx: Context): ModelRoute {
  const service = ctx.get('agentDefaultModel') as DefaultModelService | undefined
  const selection = service?.currentSelection()
  if (selection === undefined || selection.provider === '' || selection.model === '') {
    throw new ModelUnavailableError()
  }
  return selection
}

/** Wrap the live LLM runtime as the studio's port. */
export function ctxLlmPort(ctx: Context): LlmPort {
  const llm = ctx.llm as LlmService
  return {
    prepare: (route, signal) => llm.prepareCall(route, signal),
  }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd plugins/quseit-agent && node --test test/studio-model.test.mjs`
Expected: PASS（3 tests）

- [ ] **Step 5: 提交**

```bash
git add plugins/quseit-agent/src/studio/model.ts plugins/quseit-agent/test/studio-model.test.mjs
git commit -m "feat(skill-studio): add default-model and LLM port seam"
```

---

### Task 8: 宿主 HTTP 工具与 chat 路由

**Files:**
- Create: `plugins/quseit-agent/src/studio/http.ts`
- Create: `plugins/quseit-agent/src/studio/chat.ts`
- Test: `plugins/quseit-agent/test/studio-chat.test.mjs`

**Interfaces:**
- Consumes: `LlmPort`/`ModelRoute`/`ModelUnavailableError` from `./model.ts`
- Produces:
  - `class HttpError extends Error { readonly status: number; readonly code: string }`
  - `readJson(req: IncomingMessage, maxBytes: number): Promise<Record<string, unknown>>`
  - `sseStart(res: ServerResponse): void`、`sseData(res, payload): void`、`sseEvent(res, event, payload): void`、`sseDone(res): void`
  - `failResponse(res, error): void`
  - `interface ChatDeps { port: LlmPort; route(): ModelRoute; maxBodyBytes: number; timeoutMs: number; logger: { warn(message: string, error?: unknown): void } }`
  - `handleChat(req: IncomingMessage, res: ServerResponse, deps: ChatDeps): Promise<void>`

- [ ] **Step 1: 写失败测试**

```js
// plugins/quseit-agent/test/studio-chat.test.mjs
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { handleChat } from '../src/studio/chat.ts'
import { ModelUnavailableError } from '../src/studio/model.ts'

function request(body) {
  return Readable.from([Buffer.from(JSON.stringify(body))])
}

function response() {
  const state = { status: 0, headers: {}, chunks: [], ended: false }
  return {
    state,
    writeHead(status, headers) { state.status = status; state.headers = headers },
    write(chunk) { state.chunks.push(String(chunk)); return true },
    end(chunk) { if (chunk !== undefined) state.chunks.push(String(chunk)); state.ended = true },
    on() { return this },
    get headersSent() { return state.status !== 0 },
    text() { return state.chunks.join('') },
  }
}

function streamingPort(chunks) {
  return {
    async prepare() {
      return { config: { provider: 'p', model: 'm' }, stream: () => (async function* () { yield* chunks })() }
    },
  }
}

const BODY = { messages: [{ role: 'user', content: '你好' }] }

test('chat relays deltas and terminates with [DONE]', async () => {
  const res = response()
  const deps = {
    port: streamingPort([
      { type: 'text-delta', index: 0, text: '你' },
      { type: 'text-delta', index: 0, text: '好' },
    ]),
    route: () => ({ provider: 'p', model: 'm' }),
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  }
  await handleChat(request(BODY), res, deps)
  const text = res.text()
  assert.equal(res.state.status, 200)
  assert.ok(text.includes('"content":"你"'))
  assert.ok(text.includes('"content":"好"'))
  assert.ok(text.includes('data: [DONE]'))
  assert.equal(res.state.ended, true)
})

test('a missing model answers an SSE error frame', async () => {
  const res = response()
  await handleChat(request(BODY), res, {
    port: streamingPort([]),
    route: () => { throw new ModelUnavailableError() },
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  })
  assert.ok(res.text().includes('event: error'))
  assert.ok(res.text().includes('model_not_configured'))
})

test('an empty provider stream is reported instead of a blank reply', async () => {
  const res = response()
  await handleChat(request(BODY), res, {
    port: streamingPort([]),
    route: () => ({ provider: 'p', model: 'm' }),
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  })
  assert.ok(res.text().includes('empty_response'))
  assert.equal(res.text().includes('data: [DONE]'), false)
})

test('a provider failure becomes provider_error', async () => {
  const res = response()
  await handleChat(request(BODY), res, {
    port: { async prepare() { throw new Error('401 unauthorized') } },
    route: () => ({ provider: 'p', model: 'm' }),
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  })
  assert.ok(res.text().includes('provider_error'))
  assert.ok(res.text().includes('401 unauthorized'))
})

test('a malformed body is rejected before the stream starts', async () => {
  const res = response()
  await handleChat(request({ messages: [{ role: 'system', content: 'x' }] }), res, {
    port: streamingPort([]),
    route: () => ({ provider: 'p', model: 'm' }),
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  })
  assert.equal(res.state.status, 400)
  assert.ok(res.text().includes('bad_request'))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-chat.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 HTTP 工具**

```ts
// plugins/quseit-agent/src/studio/http.ts
import type { IncomingMessage, ServerResponse } from 'node:http'

/** A request-stage failure carrying an HTTP status and wire code. */
export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

/** Read and parse one bounded JSON object request body. */
export async function readJson(
  req: IncomingMessage,
  maxBytes: number,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    size += buffer.byteLength
    if (size > maxBytes) throw new HttpError(413, 'body_too_large', 'Request body is too large.')
    chunks.push(buffer)
  }
  if (chunks.length === 0) throw new HttpError(400, 'bad_request', 'A JSON body is required.')
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'bad_request', 'Request body is not valid JSON.')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, 'bad_request', 'Request body must be a JSON object.')
  }
  return parsed as Record<string, unknown>
}

/** Open one SSE response. */
export function sseStart(res: ServerResponse): void {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
  })
}

/** Write one unnamed SSE data frame. */
export function sseData(res: ServerResponse, payload: unknown): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
}

/** Write one named SSE event frame. */
export function sseEvent(res: ServerResponse, event: string, payload: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
}

/** Write the terminal `data: [DONE]` sentinel the client expects. */
export function sseDone(res: ServerResponse): void {
  res.write('data: [DONE]\n\n')
}

/**
 * Answer an error. Before the SSE stream opens this is a JSON response; after
 * it opens, an SSE error frame (the client already parses both).
 */
export function failResponse(res: ServerResponse, error: unknown): void {
  const code = typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : 'internal_error'
  const message = error instanceof Error && error.message !== '' ? error.message : 'The studio request failed.'
  if (res.headersSent) {
    sseEvent(res, 'error', { code, message })
    res.end()
    return
  }
  const status = error instanceof HttpError ? error.status : 500
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: code, message }))
}
```

- [ ] **Step 4: 实现 chat 路由**

```ts
// plugins/quseit-agent/src/studio/chat.ts
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, RequestMessage } from '@deepseek-ai/dsh-llm'
import { HttpError, failResponse, readJson, sseData, sseDone, sseEvent, sseStart } from './http.ts'
import { ModelUnavailableError, type LlmPort, type ModelRoute } from './model.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'dsh-skill-studio': { readonly kind: 'dsh-skill-studio' }
  }
}

export interface ChatDeps {
  port: LlmPort
  route(): ModelRoute
  maxBodyBytes: number
  timeoutMs: number
  logger: { warn(message: string, error?: unknown): void }
}

interface WireMessage {
  role: 'user' | 'assistant'
  content: string
}

function readMessages(body: Record<string, unknown>): WireMessage[] {
  const list = body.messages
  if (!Array.isArray(list) || list.length === 0) {
    throw new HttpError(400, 'bad_request', 'messages must be a non-empty array.')
  }
  const messages: WireMessage[] = []
  for (const entry of list) {
    if (typeof entry !== 'object' || entry === null) {
      throw new HttpError(400, 'bad_request', 'Every message must be an object.')
    }
    const record = entry as Record<string, unknown>
    if ((record.role !== 'user' && record.role !== 'assistant') || typeof record.content !== 'string') {
      throw new HttpError(400, 'bad_request', 'Every message needs role user|assistant and string content.')
    }
    messages.push({ role: record.role, content: record.content })
  }
  return messages
}

function toRequestMessages(
  messages: readonly WireMessage[],
  route: ModelRoute,
): RequestMessage[] {
  return messages.map(message => message.role === 'user'
    ? createUserMessage({
      content: [{ type: 'text', text: message.content }],
      source: { kind: 'dsh-skill-studio' },
    })
    : createAssistantMessage({
      content: [{ type: 'text', text: message.content }],
      source: { provider: route.provider, model: route.model },
    }))
}

/**
 * Stream one compiler turn: validate, resolve the default model, relay
 * `text-delta` chunks as OpenAI-style frames, and end with `[DONE]`. All
 * failures after the body is accepted arrive as SSE error frames.
 */
export async function handleChat(
  req: IncomingMessage,
  res: ServerResponse,
  deps: ChatDeps,
): Promise<void> {
  let messages: WireMessage[]
  try {
    messages = readMessages(await readJson(req, deps.maxBodyBytes))
  } catch (error) {
    failResponse(res, error)
    return
  }

  sseStart(res)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), deps.timeoutMs)
  let finished = false
  const finish = (): void => {
    if (finished) return
    finished = true
    clearTimeout(timer)
  }
  res.on('close', () => { controller.abort() })

  try {
    const route = deps.route()
    const call = await deps.port.prepare(route, controller.signal)
    const options: GenerateOptions = {
      ...call.config,
      messages: toRequestMessages(messages, route),
      signal: controller.signal,
    }
    let accumulated = ''
    for await (const chunk of call.stream(options)) {
      if (chunk.type === 'text-delta') {
        accumulated += chunk.text
        sseData(res, { choices: [{ delta: { content: chunk.text } }] })
      }
    }
    if (accumulated === '') {
      sseEvent(res, 'error', { code: 'empty_response', message: 'The model returned an empty reply.' })
    } else {
      sseDone(res)
    }
  } catch (error) {
    if (controller.signal.aborted && !(error instanceof ModelUnavailableError)) {
      deps.logger.warn('quseit-skill-studio: chat stream aborted', error)
    }
    failResponse(res, error)
  } finally {
    finish()
    res.end()
  }
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `cd plugins/quseit-agent && node --test test/studio-chat.test.mjs`
Expected: PASS（5 tests）

- [ ] **Step 6: 提交**

```bash
git add plugins/quseit-agent/src/studio/http.ts plugins/quseit-agent/src/studio/chat.ts plugins/quseit-agent/test/studio-chat.test.mjs
git commit -m "feat(skill-studio): add chat SSE proxy"
```

---

### Task 9: 宿主 compile 路由（生成 / 校验 / 落盘）

**Files:**
- Create: `plugins/quseit-agent/src/studio/compile.ts`
- Test: `plugins/quseit-agent/test/studio-compile.test.mjs`

**Interfaces:**
- Consumes: `LlmPort`/`ModelRoute`；`buildGenerationPrompt`/`GENERATION_SYSTEM_PROMPT`；`SkillFileError`/`validateSkillFile`/`writeSkillFile`/`skillExists`
- Produces:
  - `interface CompileDeps { port: LlmPort; route(): ModelRoute; skillsDir: string; maxBodyBytes: number; maxSkillFileBytes: number; timeoutMs: number; announce(reason: 'compile'): void; logger: { warn(message: string, error?: unknown): void } }`
  - `handleCompile(req: IncomingMessage, res: ServerResponse, deps: CompileDeps): Promise<void>`
  - 阶段帧：`event: phase` `{step:'generate'|'validate'|'write', status:'done'|'error'|'skipped', code?, message?, raw?}`；生成阶段同时转发 `data: {"choices":[...]}` token；成功后 `event: result` `{slug,path,content}` + `data: [DONE]`

- [ ] **Step 1: 写失败测试**

```js
// plugins/quseit-agent/test/studio-compile.test.mjs
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { handleCompile } from '../src/studio/compile.ts'

function request(body) {
  return Readable.from([Buffer.from(JSON.stringify(body))])
}

function response() {
  const state = { status: 0, chunks: [], ended: false }
  return {
    state,
    writeHead(status) { state.status = status },
    write(chunk) { state.chunks.push(String(chunk)); return true },
    end(chunk) { if (chunk !== undefined) state.chunks.push(String(chunk)); state.ended = true },
    on() { return this },
    get headersSent() { return state.status !== 0 },
    text() { return state.chunks.join('') },
  }
}

function portReturning(text) {
  return {
    async prepare() {
      return {
        config: { provider: 'p', model: 'm' },
        stream: () => (async function* () {
          yield { type: 'text-delta', index: 0, text }
        })(),
      }
    },
  }
}

const VALID = '---\nname: compiled-skill\ndescription: 编译出来的技能。\n---\n\n# Compiled\n'

function deps(root, overrides = {}) {
  return {
    port: portReturning(VALID),
    route: () => ({ provider: 'p', model: 'm' }),
    skillsDir: root,
    maxBodyBytes: 64 * 1024,
    maxSkillFileBytes: 256 * 1024,
    timeoutMs: 5_000,
    announce() {},
    logger: { warn() {} },
    ...overrides,
  }
}

test('compile generates, validates, writes, and announces', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  let announced = 0
  try {
    const res = response()
    await handleCompile(request({ transcript: '# chat' }), res, deps(root, { announce: () => { announced += 1 } }))
    const text = res.text()
    assert.ok(text.includes('"step":"generate","status":"done"'))
    assert.ok(text.includes('"step":"validate","status":"done"'))
    assert.ok(text.includes('"step":"write","status":"done"'))
    assert.ok(text.includes('event: result'))
    assert.ok(text.includes('"slug":"compiled-skill"'))
    assert.ok(text.includes('data: [DONE]'))
    assert.equal(announced, 1)
    assert.ok((await readFile(join(root, 'compiled-skill', 'SKILL.md'), 'utf8')).includes('# Compiled'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('content bypasses generation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  try {
    const res = response()
    await handleCompile(request({ content: VALID }), res, deps(root, {
      port: { async prepare() { throw new Error('must not be called') } },
    }))
    assert.ok(res.text().includes('"step":"generate","status":"skipped"'))
    assert.ok(res.text().includes('event: result'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('an existing slug is a name_conflict until overwrite is set', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  try {
    const first = response()
    await handleCompile(request({ content: VALID }), first, deps(root))
    assert.ok(first.text().includes('event: result'))
    const conflict = response()
    await handleCompile(request({ content: VALID }), conflict, deps(root))
    assert.ok(conflict.text().includes('"code":"name_conflict"'))
    const overwrite = response()
    await handleCompile(request({ content: VALID, overwrite: true }), overwrite, deps(root))
    assert.ok(overwrite.text().includes('event: result'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('invalid frontmatter triggers one repair retry', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  let calls = 0
  const port = {
    async prepare() {
      calls += 1
      const text = calls === 1 ? '# no frontmatter' : VALID
      return {
        config: { provider: 'p', model: 'm' },
        stream: () => (async function* () { yield { type: 'text-delta', index: 0, text } })(),
      }
    },
  }
  try {
    const res = response()
    await handleCompile(request({ transcript: '# chat' }), res, deps(root, { port }))
    assert.equal(calls, 2)
    assert.ok(res.text().includes('event: result'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a still-invalid product ends at the validate phase with the raw text', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  try {
    const res = response()
    await handleCompile(request({ transcript: '# chat' }), res, deps(root, {
      port: portReturning('# still invalid'),
    }))
    assert.ok(res.text().includes('"step":"validate","status":"error"'))
    assert.ok(res.text().includes('invalid_frontmatter'))
    assert.ok(res.text().includes('# still invalid'))
    assert.equal(res.text().includes('data: [DONE]'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a missing transcript and content is bad_request', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  try {
    const res = response()
    await handleCompile(request({}), res, deps(root))
    assert.equal(res.state.status, 400)
    assert.ok(res.text().includes('bad_request'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-compile.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

```ts
// plugins/quseit-agent/src/studio/compile.ts
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, RequestMessage } from '@deepseek-ai/dsh-llm'
import { GENERATION_SYSTEM_PROMPT, buildGenerationPrompt } from '../shared/prompts.ts'
import { HttpError, failResponse, readJson, sseData, sseDone, sseEvent, sseStart } from './http.ts'
import type { LlmPort, ModelRoute } from './model.ts'
import {
  SkillFileError, skillExists, validateSkillFile, writeSkillFile,
} from './skill-file.ts'

export interface CompileDeps {
  port: LlmPort
  route(): ModelRoute
  skillsDir: string
  maxBodyBytes: number
  maxSkillFileBytes: number
  timeoutMs: number
  announce(reason: 'compile'): void
  logger: { warn(message: string, error?: unknown): void }
}

interface CompileBody {
  transcript: string
  slug: string | undefined
  content: string | undefined
  overwrite: boolean
}

function readBody(body: Record<string, unknown>): CompileBody {
  const content = typeof body.content === 'string' && body.content.trim() !== ''
    ? body.content
    : undefined
  const transcript = typeof body.transcript === 'string' && body.transcript.trim() !== ''
    ? body.transcript
    : undefined
  if (content === undefined && transcript === undefined) {
    throw new HttpError(400, 'bad_request', 'Provide either transcript or content.')
  }
  return {
    transcript: transcript ?? '',
    slug: typeof body.slug === 'string' && body.slug !== '' ? body.slug : undefined,
    content,
    overwrite: body.overwrite === true,
  }
}

function userMessage(text: string): RequestMessage {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'dsh-skill-studio' },
  })
}

function phase(
  res: ServerResponse,
  step: 'generate' | 'validate' | 'write',
  status: 'done' | 'error' | 'skipped',
  extra: Record<string, unknown> = {},
): void {
  sseEvent(res, 'phase', { step, status, ...extra })
}

/** One model call, relaying text deltas while collecting the full reply. */
async function generate(
  res: ServerResponse,
  deps: CompileDeps,
  messages: RequestMessage[],
  signal: AbortSignal,
): Promise<string> {
  const route = deps.route()
  const call = await deps.port.prepare(route, signal)
  const options: GenerateOptions = {
    ...call.config,
    messages,
    system: GENERATION_SYSTEM_PROMPT,
    signal,
  }
  let text = ''
  for await (const chunk of call.stream(options)) {
    if (chunk.type === 'text-delta') {
      text += chunk.text
      sseData(res, { choices: [{ delta: { content: chunk.text } }] })
    }
  }
  return text
}

/**
 * Compile the transcript into `<skillsDir>/<slug>/SKILL.md`. Phase frames make
 * the execution visible; a frontmatter failure gets exactly one repair retry,
 * and `content` skips generation entirely so a hand-edited product can be
 * retried without a model call.
 */
export async function handleCompile(
  req: IncomingMessage,
  res: ServerResponse,
  deps: CompileDeps,
): Promise<void> {
  let body: CompileBody
  try {
    body = readBody(await readJson(req, deps.maxBodyBytes))
  } catch (error) {
    failResponse(res, error)
    return
  }

  sseStart(res)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), deps.timeoutMs)
  res.on('close', () => { controller.abort() })

  try {
    let raw = body.content ?? ''
    if (body.content === undefined) {
      raw = await generate(
        res,
        deps,
        [userMessage(buildGenerationPrompt(body.transcript))],
        controller.signal,
      )
      if (raw.trim() === '') {
        phase(res, 'generate', 'error', { code: 'empty_response', message: 'The model returned an empty SKILL.md.' })
        return
      }
      phase(res, 'generate', 'done')
    } else {
      phase(res, 'generate', 'skipped')
    }

    let parsed
    try {
      parsed = validateSkillFile(raw, body.slug, deps.maxSkillFileBytes)
    } catch (error) {
      if (!(error instanceof SkillFileError)) throw error
      if (body.content !== undefined) {
        phase(res, 'validate', 'error', { code: error.code, message: error.message, raw: error.raw ?? raw })
        return
      }
      // One repair retry, carrying the rejected product and the failure back
      // to the model.
      const repair: RequestMessage[] = [
        userMessage(buildGenerationPrompt(body.transcript)),
        userMessage(`上一次生成的 SKILL.md 未通过校验：${error.code} — ${error.message}\n\n<invalid>\n${error.raw ?? raw}\n</invalid>\n\n请修正后重新输出完整 SKILL.md。`),
      ]
      raw = await generate(res, deps, repair, controller.signal)
      try {
        parsed = validateSkillFile(raw, body.slug, deps.maxSkillFileBytes)
      } catch (retryError) {
        if (!(retryError instanceof SkillFileError)) throw retryError
        phase(res, 'validate', 'error', {
          code: retryError.code,
          message: retryError.message,
          raw: retryError.raw ?? raw,
        })
        return
      }
    }

    const slug = parsed.slug
    if (!body.overwrite && await skillExists(deps.skillsDir, slug)) {
      phase(res, 'validate', 'error', {
        code: 'name_conflict',
        message: `The skill "${slug}" already exists.`,
        raw,
      })
      return
    }
    phase(res, 'validate', 'done', { slug })

    const path = await writeSkillFile(deps.skillsDir, slug, parsed.content, body.overwrite)
    phase(res, 'write', 'done', { slug, path })
    deps.announce('compile')
    sseEvent(res, 'result', { slug, path, content: parsed.content })
    sseDone(res)
  } catch (error) {
    deps.logger.warn('quseit-skill-studio: compile failed', error)
    failResponse(res, error)
  } finally {
    clearTimeout(timer)
    res.end()
  }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd plugins/quseit-agent && node --test test/studio-compile.test.mjs`
Expected: PASS（6 tests）

- [ ] **Step 5: 提交**

```bash
git add plugins/quseit-agent/src/studio/compile.ts plugins/quseit-agent/test/studio-compile.test.mjs
git commit -m "feat(skill-studio): add compile route with repair retry and atomic write"
```

---

### Task 10: 组件路由注册

**Files:**
- Modify: `plugins/quseit-agent/src/studio/index.ts`
- Test: `plugins/quseit-agent/test/studio-registration.test.mjs`

**Interfaces:**
- Consumes: `handleChat`、`handleCompile`、`ctxLlmPort`、`resolveDefaultRoute`
- Produces: `apply(ctx, config)` 注册两条 exact 路由；`/api/skill-studio/chat` 与 `/api/skill-studio/compile`

- [ ] **Step 1: 写失败测试**

```js
// plugins/quseit-agent/test/studio-registration.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../src/studio/index.ts'

test('the component registers both exact routes through webServer', () => {
  const registered = []
  const ctx = {
    get: () => undefined,
    effect: (factory) => factory(),
    webServer: { register: options => { registered.push(options); return () => {} } },
    connection: { admit: () => ({}) },
    logger: { warn() {} },
    llm: {},
  }
  apply(ctx, {
    skillsDir: 'C:/tmp/skills',
    maxBodyBytes: 1024,
    timeoutMs: 1000,
    maxSkillFileBytes: 1024,
  })
  assert.deepEqual(registered.map(entry => entry.path).sort(), [
    '/api/skill-studio/chat',
    '/api/skill-studio/compile',
  ])
  assert.ok(registered.every(entry => entry.kind === 'exact'))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-registration.test.mjs`
Expected: FAIL（apply 不注册路由）

- [ ] **Step 3: 实现**

```ts
// plugins/quseit-agent/src/studio/index.ts
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type {} from '@deepseek-ai/dsh-host-webserver'
// Side-effect type import: declaration-merges `ctx.emit` for the catalog refresh.
import type {} from '@deepseek-ai/dsh-plugin-manager/types'
import z from '@deepseek-ai/schemastery'
import { handleChat } from './chat.ts'
import { handleCompile } from './compile.ts'
import { failResponse } from './http.ts'
import { ctxLlmPort, resolveDefaultRoute } from './model.ts'

export interface Config {
  /** Directory receiving `<slug>/SKILL.md` bundles; the watched user skill root by default. */
  skillsDir: string
  /** Maximum JSON request body for studio routes. */
  maxBodyBytes: number
  /** End-to-end deadline for one model call. */
  timeoutMs: number
  /** Maximum generated SKILL.md size. */
  maxSkillFileBytes: number
}

export const Config: z<Config> = z.object({
  skillsDir: z.string().default(dshHomePath('skills')),
  maxBodyBytes: z.natural().min(1).default(64 * 1024),
  timeoutMs: z.natural().min(1).default(120_000),
  maxSkillFileBytes: z.natural().min(1).default(256 * 1024),
})

export const name = 'quseit-skill-studio'
export const inject = ['webServer', 'connection', 'llm', 'logger']

const PREFIX = '/api/skill-studio'

/**
 * Mount the studio's two exact routes. The component row is the on/off switch:
 * while it is disabled these routes are not registered at all.
 */
export function apply(ctx: Context, config: Config): void {
  const port = ctxLlmPort(ctx)

  function route(
    path: '/chat' | '/compile',
    run: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  ): void {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${PREFIX}${path}`,
      handler: async (req, res) => {
        const admission = ctx.connection.admit(req)
        if ('rejection' in admission) {
          res.writeHead(admission.rejection, { 'cache-control': 'no-store' })
          res.end(admission.rejection === 401 ? 'unauthorized' : 'forbidden')
          return
        }
        if (req.method !== 'POST') {
          res.writeHead(405, { allow: 'POST, HEAD', 'cache-control': 'no-store' })
          res.end()
          return
        }
        try {
          await run(req, res)
        } catch (error) {
          failResponse(res, error)
        }
      },
    }), `quseit-skill-studio: POST ${PREFIX}${path}`)
  }

  route('/chat', (req, res) => handleChat(req, res, {
    port,
    route: () => resolveDefaultRoute(ctx),
    maxBodyBytes: config.maxBodyBytes,
    timeoutMs: config.timeoutMs,
    logger: ctx.logger,
  }))
  route('/compile', (req, res) => handleCompile(req, res, {
    port,
    route: () => resolveDefaultRoute(ctx),
    skillsDir: config.skillsDir,
    maxBodyBytes: config.maxBodyBytes,
    maxSkillFileBytes: config.maxSkillFileBytes,
    timeoutMs: config.timeoutMs,
    // The browser skill catalog refreshes on this event; its reason union is
    // closed ('plugin' | 'bundle' | 'install' | 'remove') and a compiled skill
    // is an install from the catalog's point of view.
    announce: () => { ctx.emit('plugin-manager/changed', { reason: 'install' }) },
    logger: ctx.logger,
  }))
}
```

- [ ] **Step 4: 跑注册测试与类型检查**

Run: `cd plugins/quseit-agent && node --test test/studio-registration.test.mjs && pnpm run check`
Expected: PASS（1 test，tsc 无错）

- [ ] **Step 5: 提交**

```bash
git add plugins/quseit-agent/src/studio/index.ts plugins/quseit-agent/test/studio-registration.test.mjs
git commit -m "feat(skill-studio): register the studio routes on the component row"
```

---

### Task 11: 客户端面板外壳与覆盖率/步骤组件

**Files:**
- Create: `plugins/quseit-agent/src/client/studio/locales.ts`
- Create: `plugins/quseit-agent/src/client/studio/index.ts`
- Create: `plugins/quseit-agent/src/client/studio/SkillStudioIcon.tsx`
- Create: `plugins/quseit-agent/src/client/studio/CoveragePanel.tsx`
- Create: `plugins/quseit-agent/src/client/studio/CompileSteps.tsx`
- Create: `plugins/quseit-agent/src/client/studio/SkillStudioPage.tsx`（本任务先渲染空壳）
- Create: `plugins/quseit-agent/src/client/studio/SkillStudioPage.module.css`
- Modify: `plugins/quseit-agent/src/client/index.ts`（组件表加入 studio）
- Modify: `plugins/quseit-agent/studio/locale/{en,zh}.json`
- Test: `plugins/quseit-agent/test/studio-locales.test.mjs`

**Interfaces:**
- Produces:
  - `inject = ['slots', 'locale']`、`apply(ctx)`：注册 `main`（key `skill-studio`）与 `sidebar.panellist`（id `skill-studio`, order 15）
  - `StudioInjected { strings }`；`locales.ts` 导出 `en`/`zh`/`StudioKey`

- [ ] **Step 1: 写失败测试（字典键对齐）**

```js
// plugins/quseit-agent/test/studio-locales.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { en, zh } from '../src/client/studio/locales.ts'

test('every studio string exists in both dictionaries', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
})

test('the studio dictionary carries the visible copy', () => {
  for (const key of ['panel', 'title', 'intro', 'placeholder', 'send', 'compile', 'coverage', 'skip', 'cancel']) {
    assert.equal(typeof en[key], 'string')
    assert.equal(typeof zh[key], 'string')
  }
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugins/quseit-agent && node --test test/studio-locales.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现字典与图标**

```ts
// plugins/quseit-agent/src/client/studio/locales.ts
export const en = {
  panel: 'Skill Studio',
  title: 'Skill Studio',
  intro: 'Describe the skill you want. The compiler asks a few questions, then writes SKILL.md into your skill library.',
  welcome: 'Tell me what you want the Agent to learn, and I will turn it into a skill.',
  placeholder: 'Describe the skill you want to build…',
  send: 'Send',
  sending: 'Thinking…',
  compile: 'Compile skill',
  compiling: 'Compiling…',
  coverage: 'Coverage',
  coverageProblem: 'Problem',
  coverageTriggers: 'Triggers',
  coverageWorkflow: 'Workflow',
  coverageEnvironment: 'Environment',
  coverageQuality: 'Quality',
  statusUnmentioned: 'Unmentioned',
  statusPartial: 'Partial',
  statusAiInferred: 'Inferred',
  statusConfirmed: 'Confirmed',
  followup: 'Follow-up',
  followupPlaceholder: 'Type your answer…',
  skip: 'Skip',
  answer: 'Answer',
  skipped: 'Skipped this question',
  generate: 'Generate SKILL.md',
  validate: 'Validate frontmatter',
  write: 'Write skill',
  stepPending: 'Pending',
  stepRunning: 'Running',
  stepDone: 'Done',
  stepError: 'Failed',
  stepSkipped: 'Skipped',
  compiled: 'Skill written',
  compiledHint: 'It is available immediately from the skill list.',
  compileFailed: 'Compilation failed',
  retryWithEdit: 'Edit the generated file and retry.',
  retry: 'Retry with edits',
  overwrite: 'Overwrite existing skill',
  overwritePrompt: 'A skill with this name already exists. Overwrite it?',
  noModel: 'No default model is configured. Choose one in Settings first.',
  emptyReply: 'The model returned an empty reply. Try again.',
  requestFailed: 'The studio request failed.',
  cancel: 'Cancel',
  copy: 'Copy',
  copied: 'Copied',
  close: 'Close',
} as const

export type StudioKey = keyof typeof en

export const zh: Record<StudioKey, string> = {
  panel: '技能工作室',
  title: '技能工作室',
  intro: '描述你想创建的技能。认知编译器会追问几个关键问题，然后把 SKILL.md 写进你的技能库。',
  welcome: '告诉我你想让 Agent 学会做什么，我会把它整理成技能。',
  placeholder: '描述你想创建的技能……',
  send: '发送',
  sending: '思考中……',
  compile: '编译技能',
  compiling: '编译中……',
  coverage: '覆盖率',
  coverageProblem: '问题定位',
  coverageTriggers: '触发场景',
  coverageWorkflow: '操作流程',
  coverageEnvironment: '运行环境',
  coverageQuality: '验收标准',
  statusUnmentioned: '未提及',
  statusPartial: '部分明确',
  statusAiInferred: 'AI推断',
  statusConfirmed: '已明确',
  followup: '追问',
  followupPlaceholder: '输入你的回答……',
  skip: '跳过',
  answer: '回答',
  skipped: '已跳过此问题',
  generate: '生成 SKILL.md',
  validate: '校验 frontmatter',
  write: '写入技能目录',
  stepPending: '等待',
  stepRunning: '进行中',
  stepDone: '完成',
  stepError: '失败',
  stepSkipped: '已跳过',
  compiled: '技能已写入',
  compiledHint: '它会立即出现在技能列表中。',
  compileFailed: '编译失败',
  retryWithEdit: '你可以修改生成的文件后重试。',
  retry: '用修改后的内容重试',
  overwrite: '覆盖同名技能',
  overwritePrompt: '同名技能已存在，要覆盖吗？',
  noModel: '尚未配置默认模型，请先在设置里选择模型。',
  emptyReply: '模型返回了空回复，请重试。',
  requestFailed: '工作室请求失败。',
  cancel: '取消',
  copy: '复制',
  copied: '已复制',
  close: '关闭',
}
```

```tsx
// plugins/quseit-agent/src/client/studio/SkillStudioIcon.tsx
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'

type IconProps = PropsRuntime<'sidebar.panellist'>

/**
 * Sidebar glyph for the studio panel: a small spark inside a document outline.
 */
export function SkillStudioIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 3.5h8l4 4v13H6z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M14 3.5v4h4" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M12 11v5M9.5 13.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
```

- [ ] **Step 4: 实现覆盖率与步骤组件**

```tsx
// plugins/quseit-agent/src/client/studio/CoveragePanel.tsx
import { COVERAGE_KEYS, type Coverage } from '../../shared/coverage.ts'
import type { StudioKey } from './locales.ts'
import css from './CoveragePanel.module.css'

export interface CoveragePanelInjected {
  coverage: Coverage
  strings: Record<StudioKey, string>
}

const LABEL_KEYS: Record<(typeof COVERAGE_KEYS)[number], StudioKey> = {
  problem: 'coverageProblem',
  triggers: 'coverageTriggers',
  workflow: 'coverageWorkflow',
  environment: 'coverageEnvironment',
  quality: 'coverageQuality',
}

const STATUS_KEYS = {
  unmentioned: 'statusUnmentioned',
  partial: 'statusPartial',
  ai_inferred: 'statusAiInferred',
  confirmed: 'statusConfirmed',
} as const

/** Five dimension cards with status colour and a progress bar. */
export function CoveragePanel({ coverage, strings }: CoveragePanelInjected) {
  const covered = COVERAGE_KEYS.filter(key => coverage[key].status !== 'unmentioned').length
  return (
    <aside className={css.panel} aria-label={strings.coverage}>
      <div className={css.head}>
        <span className={css.title}>{strings.coverage}</span>
        <span className={css.count}>{covered}/5</span>
      </div>
      <div className={css.bar}><span style={{ width: `${String((covered / 5) * 100)}%` }} /></div>
      <ul className={css.list}>
        {COVERAGE_KEYS.map((key) => {
          const dimension = coverage[key]
          return (
            <li key={key} className={`${css.row} ${css[dimension.status]}`}>
              <span className={css.dot} aria-hidden="true" />
              <span className={css.label}>{strings[LABEL_KEYS[key]]}</span>
              <span className={css.status}>{strings[STATUS_KEYS[dimension.status]]}</span>
              {dimension.summary === '' ? null : <p className={css.summary}>{dimension.summary}</p>}
            </li>
          )
        })}
      </ul>
    </aside>
  )
}
```

```tsx
// plugins/quseit-agent/src/client/studio/CompileSteps.tsx
import type { StudioKey } from './locales.ts'
import css from './CompileSteps.module.css'

export type CompileStep = 'generate' | 'validate' | 'write'
export type StepStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped'

export interface CompileStepsInjected {
  steps: Record<CompileStep, StepStatus>
  error?: string
  strings: Record<StudioKey, string>
}

const ORDER: readonly CompileStep[] = ['generate', 'validate', 'write']
const LABEL_KEYS: Record<CompileStep, StudioKey> = {
  generate: 'generate',
  validate: 'validate',
  write: 'write',
}
const STATUS_KEYS: Record<StepStatus, StudioKey> = {
  pending: 'stepPending',
  running: 'stepRunning',
  done: 'stepDone',
  error: 'stepError',
  skipped: 'stepSkipped',
}

/** The visible generate → validate → write trail shown inside the chat flow. */
export function CompileSteps({ steps, error, strings }: CompileStepsInjected) {
  return (
    <div className={css.steps} role="status">
      {ORDER.map((step) => {
        const status = steps[step]
        return (
          <div key={step} className={`${css.row} ${css[status]}`}>
            <span className={css.icon} aria-hidden="true" />
            <span className={css.label}>{strings[LABEL_KEYS[step]]}</span>
            <span className={css.status}>{strings[STATUS_KEYS[status]]}</span>
          </div>
        )
      })}
      {error === undefined ? null : <p className={css.error}>{error}</p>}
    </div>
  )
}
```

```css
/* plugins/quseit-agent/src/client/studio/CoveragePanel.module.css */
.panel { display: flex; flex-direction: column; gap: 12px; min-width: 220px; padding: 16px; border-left: 1px solid var(--dsh-border-subtle, #2a2a2a); }
.head { display: flex; align-items: baseline; justify-content: space-between; }
.title { font-size: 13px; font-weight: 600; }
.count { font-size: 12px; opacity: .6; }
.bar { height: 6px; border-radius: 999px; background: var(--dsh-surface-raised, #242424); overflow: hidden; }
.bar > span { display: block; height: 100%; background: var(--dsh-accent, #4f8cff); transition: width .3s ease; }
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.row { display: grid; grid-template-columns: 8px 1fr auto; gap: 8px; align-items: center; font-size: 12px; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: #6b7280; }
.confirmed .dot { background: #22c55e; }
.partial .dot { background: #f59e0b; }
.ai_inferred .dot { background: #60a5fa; }
.label { font-weight: 500; }
.status { opacity: .6; }
.summary { grid-column: 2 / -1; margin: 0; opacity: .6; line-height: 1.4; }
```

```css
/* plugins/quseit-agent/src/client/studio/CompileSteps.module.css */
.steps { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border-radius: 10px; background: var(--dsh-surface-raised, #1d1d1d); font-size: 12px; }
.row { display: grid; grid-template-columns: 14px 1fr auto; gap: 8px; align-items: center; opacity: .55; }
.running, .done { opacity: 1; }
.icon { width: 10px; height: 10px; border-radius: 50%; border: 2px solid currentColor; }
.running .icon { border-color: var(--dsh-accent, #4f8cff); border-right-color: transparent; animation: spin .8s linear infinite; }
.done .icon { background: #22c55e; border-color: #22c55e; }
.error .icon { background: #ef4444; border-color: #ef4444; }
.skipped .icon { border-style: dashed; }
.status { opacity: .65; }
.error { margin: 0; color: #ef4444; }
@keyframes spin { to { transform: rotate(360deg); } }
```

- [ ] **Step 5: 客户端子插件与页面外壳**

```ts
// plugins/quseit-agent/src/client/studio/index.ts
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { SkillStudioIcon } from './SkillStudioIcon.tsx'
import { SkillStudioPage, type StudioInjected } from './SkillStudioPage.tsx'
import { en, zh, type StudioKey } from './locales.ts'

export const inject = ['slots', 'locale']

const NS = 'dshx.skill-studio'
const PANEL_ID = 'skill-studio' as MainPanelId

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap { 'dshx.skill-studio': StudioKey }
}

/**
 * The studio's browser half. The enablement glue mounts this child plugin only
 * while the `quseit-skill-studio` row is enabled.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dshx-studio: dictionaries')
  const t = ctx.locale.bind(NS)
  const strings = Object.defineProperties({} as StudioInjected['strings'], Object.fromEntries(
    (Object.keys(en) as StudioKey[]).map(key => [key, { enumerable: true, get: () => t(key) }]),
  ))
  const injected: StudioInjected = { strings }

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
    inject: () => injected,
  }, SkillStudioPage))

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 15,
    locale: NS,
    label: () => t('panel'),
  }, SkillStudioIcon))
}
```

```tsx
// plugins/quseit-agent/src/client/studio/SkillStudioPage.tsx
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { createStudioState } from './state.ts'
import { CoveragePanel } from './CoveragePanel.tsx'
import type { StudioKey } from './locales.ts'
import css from './SkillStudioPage.module.css'

export interface StudioInjected {
  strings: Record<StudioKey, string>
}

type PageProps = PropsRuntime<'main'> & InjectFace<StudioInjected>

/**
 * Studio main panel. The chat column and compile flow are wired in the next
 * task; this shell fixes the geometry and mounts the coverage rail.
 */
export function SkillStudioPage({ strings }: PageProps) {
  const state = createStudioState(strings.welcome)
  return (
    <section className={css.page} aria-label={strings.title}>
      <header className={css.header}>
        <div>
          <h1 className={css.title}>{strings.title}</h1>
          <p className={css.intro}>{strings.intro}</p>
        </div>
      </header>
      <div className={css.body}>
        <div className={css.chat}>
          <p className={css.placeholder}>{strings.placeholder}</p>
        </div>
        <CoveragePanel coverage={state.coverage} strings={strings} />
      </div>
    </section>
  )
}
```

```css
/* plugins/quseit-agent/src/client/studio/SkillStudioPage.module.css */
.page { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.header { padding: 20px 24px 12px; }
.title { margin: 0 0 6px; font-size: 18px; }
.intro { margin: 0; font-size: 13px; opacity: .65; max-width: 720px; line-height: 1.5; }
.body { flex: 1; display: flex; min-height: 0; }
.chat { flex: 1; display: flex; flex-direction: column; min-width: 0; padding: 0 24px 20px; }
.placeholder { margin: auto; opacity: .5; font-size: 13px; }
```

- [ ] **Step 6: 注册进 bundle 组件表，更新行描述**

```ts
// plugins/quseit-agent/src/client/index.ts —— 两处修改
import * as studioClient from './studio/index.ts'
// ...
const COMPONENTS: Readonly<Record<string, object | undefined>> = { store: storeClient, studio: studioClient }
```

`plugins/quseit-agent/studio/locale/en.json`：

```json
{
  "meta": {
    "title": "Quseit Skill Studio",
    "description": "Compile skills from a guided conversation."
  }
}
```

`plugins/quseit-agent/studio/locale/zh.json`：

```json
{
  "meta": {
    "title": "Quseit 技能工作室",
    "description": "通过引导式对话编译技能。"
  }
}
```

- [ ] **Step 7: 跑测试、类型检查与构建**

Run: `cd plugins/quseit-agent && node --test test/studio-locales.test.mjs && pnpm run check && pnpm run bundle`
Expected: PASS；`lib/client.js` 与 `lib/studio.js` 均产出

- [ ] **Step 8: 提交**

```bash
git add plugins/quseit-agent/src/client/studio plugins/quseit-agent/src/client/index.ts plugins/quseit-agent/studio/locale plugins/quseit-agent/test/studio-locales.test.mjs
git commit -m "feat(skill-studio): register the studio panel and coverage rail"
```

---

### Task 12: 聊天 UI、追问卡与编译交互

**Files:**
- Create: `plugins/quseit-agent/src/client/studio/api.ts`
- Create: `plugins/quseit-agent/src/client/studio/useStudio.ts`
- Create: `plugins/quseit-agent/src/client/studio/ChatView.tsx`
- Create: `plugins/quseit-agent/src/client/studio/FollowupCard.tsx`
- Modify: `plugins/quseit-agent/src/client/studio/SkillStudioPage.tsx`
- Create: `plugins/quseit-agent/src/client/studio/ChatView.module.css`
- Create: `plugins/quseit-agent/src/client/studio/FollowupCard.module.css`

**Interfaces:**
- Consumes: `readSse`、state 函数、`SseEvent`
- Produces:
  - `postChat(messages, onEvent): Promise<void>`
  - `postCompile(body, onEvent): Promise<void>`
  - `useStudio(strings): { state, draft, setDraft, send, answer, skip, compile, steps, compileError, compiled, dismissCompiled, overwrite }`

- [ ] **Step 1: 实现请求层**

```ts
// plugins/quseit-agent/src/client/studio/api.ts
import { readSse, type SseEvent } from './sse.ts'

async function post(path: string, body: unknown, onEvent: (event: SseEvent) => void): Promise<void> {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    let code = 'request_failed'
    let message = text
    try {
      const parsed = JSON.parse(text) as { error?: unknown, message?: unknown }
      if (typeof parsed.error === 'string') code = parsed.error
      if (typeof parsed.message === 'string') message = parsed.message
    } catch { /* keep raw text */ }
    throw Object.assign(new Error(message === '' ? `HTTP ${String(response.status)}` : message), { code })
  }
  await readSse(response, onEvent)
}

/** Send one compiler turn to the host. */
export async function postChat(
  messages: Array<{ role: 'user' | 'assistant', content: string }>,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  await post('/api/skill-studio/chat', { messages }, onEvent)
}

export interface CompileRequest {
  transcript?: string
  slug?: string
  content?: string
  overwrite?: boolean
}

/** Run one compile pass on the host. */
export async function postCompile(
  body: CompileRequest,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  await post('/api/skill-studio/compile', body, onEvent)
}
```

- [ ] **Step 2: 实现状态机胶水**

```ts
// plugins/quseit-agent/src/client/studio/useStudio.ts
import { useCallback, useRef, useState } from 'react'
import { postChat, postCompile } from './api.ts'
import type { SseEvent } from './sse.ts'
import {
  acceptReply, answerFollowup, appendAssistantPlaceholder, appendToken, appendUser,
  buildMessages, buildTranscript, createStudioState, draftFollowup as draftFollowupState,
  finishAssistant, skipFollowup, type StudioState,
} from './state.ts'
import type { StudioKey } from './locales.ts'
import type { CompileStep, StepStatus } from './CompileSteps.tsx'

export interface CompiledResult {
  slug: string
  path: string
  content: string
}

interface StudioApi {
  state: StudioState
  draft: string
  setDraft(value: string): void
  send(text: string): Promise<void>
  answer(text: string): Promise<void>
  skip(): void
  draftFollowup(value: string): void
  compile(overwrite?: boolean, content?: string): Promise<void>
  steps: Record<CompileStep, StepStatus>
  compiling: boolean
  compileError: string | undefined
  conflict: boolean
  rawProduct: string | undefined
  compiled: CompiledResult | undefined
  dismissCompiled(): void
}

function errorMessage(event: SseEvent, strings: Record<StudioKey, string>): string {
  try {
    const payload = JSON.parse(event.data) as { code?: unknown, message?: unknown }
    if (payload.code === 'model_not_configured') return strings.noModel
    if (payload.code === 'empty_response') return strings.emptyReply
    if (typeof payload.message === 'string' && payload.message !== '') return payload.message
  } catch { /* fall through */ }
  return strings.requestFailed
}

const IDLE_STEPS: Record<CompileStep, StepStatus> = {
  generate: 'pending',
  validate: 'pending',
  write: 'pending',
}

/**
 * Owns the panel's conversation and compile lifecycle. All protocol parsing
 * lives in `state.ts`; this hook only sequences network events into it.
 */
export function useStudio(strings: Record<StudioKey, string>): StudioApi {
  const [state, setState] = useState<StudioState>(() => createStudioState(strings.welcome))
  const [draft, setDraft] = useState('')
  const [steps, setSteps] = useState(IDLE_STEPS)
  const [compiling, setCompiling] = useState(false)
  const [compileError, setCompileError] = useState<string | undefined>(undefined)
  const [conflict, setConflict] = useState(false)
  const [rawProduct, setRawProduct] = useState<string | undefined>(undefined)
  const [compiled, setCompiled] = useState<CompiledResult | undefined>(undefined)
  const busy = useRef(false)

  const send = useCallback(async (text: string): Promise<void> => {
    const trimmed = text.trim()
    if (trimmed === '' || busy.current) return
    busy.current = true
    setDraft('')
    let withUser = appendUser(state, trimmed)
    const messages = buildMessages(withUser, trimmed)
    const placeholderState = appendAssistantPlaceholder(withUser)
    const assistantId = placeholderState.messages.at(-1)!.id
    setState(placeholderState)
    let raw = ''
    let failed: string | undefined
    try {
      await postChat(messages, (event) => {
        if (event.event === 'error') { failed = errorMessage(event, strings); return }
        if (event.data === '[DONE]') return
        try {
          const payload = JSON.parse(event.data) as { choices?: Array<{ delta?: { content?: string } }> }
          const delta = payload.choices?.[0]?.delta?.content ?? ''
          if (delta !== '') {
            raw += delta
            setState(current => appendToken(current, assistantId, delta))
          }
        } catch { /* ignore non-JSON frames */ }
      })
    } catch (error) {
      failed = error instanceof Error ? error.message : strings.requestFailed
    }
    busy.current = false
    if (failed !== undefined) {
      setState(current => finishAssistant(current, assistantId, `❌ ${failed!}`))
      return
    }
    if (raw === '') {
      setState(current => finishAssistant(current, assistantId, `❌ ${strings.emptyReply}`))
      return
    }
    setState(current => acceptReply(
      finishAssistant(current, assistantId, raw),
      assistantId,
      raw,
    ))
  }, [state, strings])

  const answer = useCallback(async (text: string): Promise<void> => {
    const answered = answerFollowup(state, text)
    if (answered === state) return
    const messages = buildMessages(answered)
    const placeholderState = appendAssistantPlaceholder(answered)
    const assistantId = placeholderState.messages.at(-1)!.id
    setState(placeholderState)
    let raw = ''
    let failed: string | undefined
    try {
      await postChat(messages, (event) => {
        if (event.event === 'error') { failed = errorMessage(event, strings); return }
        if (event.data === '[DONE]') return
        try {
          const payload = JSON.parse(event.data) as { choices?: Array<{ delta?: { content?: string } }> }
          const delta = payload.choices?.[0]?.delta?.content ?? ''
          if (delta !== '') {
            raw += delta
            setState(current => appendToken(current, assistantId, delta))
          }
        } catch { /* ignore */ }
      })
    } catch (error) {
      failed = error instanceof Error ? error.message : strings.requestFailed
    }
    if (failed !== undefined) {
      setState(current => finishAssistant(current, assistantId, `❌ ${failed!}`))
      return
    }
    if (raw === '') {
      setState(current => finishAssistant(current, assistantId, `❌ ${strings.emptyReply}`))
      return
    }
    setState(current => acceptReply(
      finishAssistant(current, assistantId, raw),
      assistantId,
      raw,
    ))
  }, [state, strings])

  const skip = useCallback((): void => {
    setState(current => skipFollowup(current))
  }, [])

  const draftFollowup = useCallback((value: string): void => {
    setState(current => draftFollowupState(current, value))
  }, [])

  const compile = useCallback(async (overwrite = false, content?: string): Promise<void> => {
    if (busy.current) return
    busy.current = true
    setCompiling(true)
    setSteps({ ...IDLE_STEPS, generate: content === undefined ? 'running' : 'skipped' })
    setCompileError(undefined)
    setConflict(false)
    setRawProduct(undefined)
    setCompiled(undefined)
    const transcript = buildTranscript(state)
    let failure: string | undefined
    try {
      const request = content === undefined ? { transcript, overwrite } : { content, overwrite }
      await postCompile(request, (event) => {
        if (event.event === 'phase') {
          try {
            const payload = JSON.parse(event.data) as {
              step: CompileStep, status: StepStatus, code?: string, message?: string, raw?: string,
            }
            setSteps(current => ({ ...current, [payload.step]: payload.status }))
            if (payload.status === 'error') {
              failure = payload.message ?? strings.compileFailed
              setConflict(payload.code === 'name_conflict')
              if (typeof payload.raw === 'string') setRawProduct(payload.raw)
            }
          } catch { /* ignore */ }
          return
        }
        if (event.event === 'result') {
          try { setCompiled(JSON.parse(event.data) as CompiledResult) } catch { /* ignore */ }
          return
        }
        if (event.event === 'error') failure = errorMessage(event, strings)
      })
    } catch (error) {
      failure = error instanceof Error ? error.message : strings.compileFailed
    }
    busy.current = false
    setCompiling(false)
    if (failure !== undefined) setCompileError(failure)
  }, [state, strings])

  return {
    state,
    draft,
    setDraft,
    send,
    answer,
    skip,
    draftFollowup,
    compile,
    steps,
    compiling,
    compileError,
    conflict,
    rawProduct,
    compiled,
    dismissCompiled: () => setCompiled(undefined),
  }
}
```

- [ ] **Step 3: 实现聊天与追问卡组件**

```tsx
// plugins/quseit-agent/src/client/studio/ChatView.tsx
import { useEffect, useRef } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { CompileSteps, type CompileStep, type StepStatus } from './CompileSteps.tsx'
import { FollowupCard } from './FollowupCard.tsx'
import type { StudioKey } from './locales.ts'
import type { FollowupRequest, StudioState } from './state.ts'
import css from './ChatView.module.css'

export interface ChatViewInjected {
  state: StudioState
  draft: string
  setDraft(value: string): void
  active: FollowupRequest | null
  steps: Record<CompileStep, StepStatus> | null
  compileError?: string
  sending: boolean
  strings: Record<StudioKey, string>
  onDraftFollowup(value: string): void
  onSend(text: string): void
  onAnswer(text: string): void
  onSkip(): void
}

/** Bubble stream, optional compile trail, and the composer. */
export function ChatView(props: ChatViewInjected) {
  const { state, draft, setDraft, active, steps, compileError, sending, strings } = props
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [state.messages, active, steps])

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    props.onSend(draft)
  }
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      props.onSend(draft)
    }
  }

  return (
    <div className={css.chat}>
      <div className={css.stream}>
        {state.messages.map(message => (
          <div key={message.id} className={`${css.bubble} ${css[message.role]}${message.streaming ? ` ${css.streaming}` : ''}`}>
            {message.content === '' && message.streaming
              ? <span className={css.typing}>{strings.sending}</span>
              : message.content}
            {message.asks === undefined
              ? null
              : (
                <div className={css.settled}>
                  <span className={css.settledQuestion}>{message.asks.question}</span>
                  <span className={css.settledAnswer}>
                    {message.asks.skipped
                      ? strings.skipped
                      : message.asks.answer ?? ''}
                  </span>
                </div>
              )}
          </div>
        ))}
        {steps === null ? null : <CompileSteps steps={steps} error={compileError} strings={strings} />}
        <div ref={endRef} />
      </div>

      {active === null
        ? null
        : (
          <FollowupCard
            request={active}
            strings={strings}
            onChange={props.onDraftFollowup}
            onAnswer={props.onAnswer}
            onSkip={props.onSkip}
          />
        )}

      <form className={css.composer} onSubmit={submit}>
        <textarea
          className={css.input}
          rows={3}
          value={draft}
          disabled={sending || active !== null}
          placeholder={strings.placeholder}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={keyDown}
        />
        <button className={css.send} type="submit" disabled={sending || active !== null || draft.trim() === ''}>
          {sending ? strings.sending : strings.send}
        </button>
      </form>
    </div>
  )
}
```

```tsx
// plugins/quseit-agent/src/client/studio/FollowupCard.tsx
import { useEffect, useState } from 'react'
import type { FollowupRequest } from './state.ts'
import type { StudioKey } from './locales.ts'
import css from './FollowupCard.module.css'

export interface FollowupCardInjected {
  request: FollowupRequest
  strings: Record<StudioKey, string>
  onChange(value: string): void
  onAnswer(text: string): void
  onSkip(): void
}

/**
 * The followup popup seated above the composer, visually mirroring the native
 * question card: title row, question, answer box, answer/skip actions.
 */
export function FollowupCard(props: FollowupCardInjected) {
  const { request, strings } = props
  const [value, setValue] = useState(request.draft)

  useEffect(() => { setValue(request.draft) }, [request.cardId, request.draft])

  return (
    <div className={css.card} role="group" aria-label={strings.followup}>
      <div className={css.head}>
        <span className={css.badge}>{strings.followup}</span>
        <span className={css.dimension}>
          {request.dimension === null ? '' : strings[`coverage${capitalise(request.dimension)}` as StudioKey]}
        </span>
      </div>
      <p className={css.question}>{request.question}</p>
      <textarea
        className={css.input}
        rows={2}
        autoFocus
        value={value}
        placeholder={strings.followupPlaceholder}
        onChange={(event) => {
          setValue(event.target.value)
          props.onChange(event.target.value)
        }}
      />
      <div className={css.actions}>
        <button className={css.secondary} type="button" onClick={props.onSkip}>{strings.skip}</button>
        <button
          className={css.primary}
          type="button"
          disabled={value.trim() === ''}
          onClick={() => props.onAnswer(value)}
        >{strings.answer}</button>
      </div>
    </div>
  )
}

function capitalise(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1)
}
```

```css
/* plugins/quseit-agent/src/client/studio/ChatView.module.css */
.chat { display: flex; flex-direction: column; min-height: 0; flex: 1; gap: 12px; }
.stream { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding: 8px 2px 16px; }
.bubble { max-width: 82%; padding: 10px 14px; border-radius: 12px; font-size: 13px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.assistant { align-self: flex-start; background: var(--dsh-surface-raised, #1d1d1d); }
.user { align-self: flex-end; background: var(--dsh-accent-soft, #1f3a5f); }
.streaming { opacity: .9; }
.typing { opacity: .6; }
.settled { margin-top: 10px; padding-top: 8px; border-top: 1px dashed var(--dsh-border-subtle, #2a2a2a); display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.settledQuestion { opacity: .55; }
.settledAnswer { font-weight: 500; }
.composer { display: flex; gap: 10px; align-items: flex-end; }
.input { flex: 1; resize: vertical; min-height: 64px; max-height: 220px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--dsh-border-subtle, #2a2a2a); background: var(--dsh-surface, #151515); color: inherit; font: inherit; }
.send { padding: 9px 18px; border-radius: 9px; border: 0; background: var(--dsh-accent, #4f8cff); color: #fff; font: inherit; cursor: pointer; }
.send:disabled { opacity: .45; cursor: default; }
```

```css
/* plugins/quseit-agent/src/client/studio/FollowupCard.module.css */
.card { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: 12px; border: 1px solid var(--dsh-accent, #4f8cff); background: var(--dsh-surface-raised, #1d1d1d); box-shadow: 0 8px 24px rgb(0 0 0 / 25%); }
.head { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.badge { padding: 2px 8px; border-radius: 999px; background: var(--dsh-accent-soft, #1f3a5f); }
.dimension { opacity: .6; }
.question { margin: 0; font-size: 13px; line-height: 1.5; }
.input { resize: vertical; min-height: 56px; padding: 9px 11px; border-radius: 9px; border: 1px solid var(--dsh-border-subtle, #2a2a2a); background: var(--dsh-surface, #151515); color: inherit; font: inherit; }
.actions { display: flex; justify-content: flex-end; gap: 8px; }
.primary, .secondary { padding: 7px 14px; border-radius: 8px; font: inherit; cursor: pointer; }
.primary { border: 0; background: var(--dsh-accent, #4f8cff); color: #fff; }
.primary:disabled { opacity: .45; cursor: default; }
.secondary { border: 1px solid var(--dsh-border-subtle, #2a2a2a); background: transparent; color: inherit; }
```

- [ ] **Step 4: 接上主面板与编译入口**

```tsx
// plugins/quseit-agent/src/client/studio/SkillStudioPage.tsx —— 完整替换
import { useEffect, useState } from 'react'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { ChatView } from './ChatView.tsx'
import { CoveragePanel } from './CoveragePanel.tsx'
import { useStudio } from './useStudio.ts'
import type { StudioKey } from './locales.ts'
import css from './SkillStudioPage.module.css'

export interface StudioInjected {
  strings: Record<StudioKey, string>
}

type PageProps = PropsRuntime<'main'> & InjectFace<StudioInjected>

/**
 * Studio main panel: chat column, followup seat, coverage rail, and the
 * compile result dialog.
 */
export function SkillStudioPage({ strings }: PageProps) {
  const studio = useStudio(strings)
  // The trail appears as soon as compile starts and stays for the result dialog.
  const showSteps = studio.compiling || studio.compiled !== undefined || studio.compileError !== undefined
  // A rejected product is hand-editable; retrying submits it as `content`.
  const [edited, setEdited] = useState('')
  useEffect(() => { setEdited(studio.rawProduct ?? '') }, [studio.rawProduct])

  return (
    <section className={css.page} aria-label={strings.title}>
      <header className={css.header}>
        <div className={css.headingText}>
          <h1 className={css.title}>{strings.title}</h1>
          <p className={css.intro}>{strings.intro}</p>
        </div>
        <button
          className={css.compile}
          type="button"
          disabled={studio.state.sending || studio.state.messages.length < 2}
          onClick={() => { void studio.compile() }}
        >
          {studio.compiling ? strings.compiling : strings.compile}
        </button>
      </header>
      <div className={css.body}>
        <ChatView
          state={studio.state}
          draft={studio.draft}
          setDraft={studio.setDraft}
          active={studio.state.active}
          steps={showSteps ? studio.steps : null}
          compileError={studio.compileError}
          sending={studio.state.sending}
          strings={strings}
          onDraftFollowup={studio.draftFollowup}
          onSend={(text) => { void studio.send(text) }}
          onAnswer={(text) => { void studio.answer(text) }}
          onSkip={studio.skip}
        />
        <CoveragePanel coverage={studio.state.coverage} strings={strings} />
      </div>

      <Modal
        open={studio.compiled !== undefined || studio.compileError !== undefined}
        onClose={() => { studio.dismissCompiled() }}
        title={studio.compileError === undefined ? strings.compiled : strings.compileFailed}
        description={studio.compileError ?? strings.compiledHint}
        closeLabel={strings.close}
        footer={(
          <>
            {studio.rawProduct !== undefined
              ? (
                <button className={css.secondary} type="button"
                  onClick={() => { void studio.compile(false, edited) }}>{strings.retry}</button>
              )
              : null}
            {studio.conflict
              ? (
                <button className={css.secondary} type="button"
                  onClick={() => { void studio.compile(true) }}>{strings.overwrite}</button>
              )
              : null}
            <button className={css.secondary} type="button" onClick={() => { studio.dismissCompiled() }}>
              {strings.close}
            </button>
          </>
        )}
      >
        {studio.compiled === undefined ? null : (
          <div className={css.result}>
            <code className={css.path}>{studio.compiled.path}</code>
            <pre className={css.preview}>{studio.compiled.content}</pre>
          </div>
        )}
        {studio.rawProduct === undefined ? null : (
          <textarea
            className={css.editor}
            rows={14}
            value={edited}
            aria-label={strings.retryWithEdit}
            onChange={event => setEdited(event.target.value)}
          />
        )}
      </Modal>
    </section>
  )
}
```

`SkillStudioPage.module.css` 追加：

```css
.headingText { display: flex; flex-direction: column; }
.compile { padding: 9px 16px; border-radius: 9px; border: 0; background: var(--dsh-accent, #4f8cff); color: #fff; font: inherit; cursor: pointer; }
.compile:disabled { opacity: .45; cursor: default; }
.secondary { padding: 8px 14px; border-radius: 8px; border: 1px solid var(--dsh-border-subtle, #2a2a2a); background: transparent; color: inherit; font: inherit; cursor: pointer; }
.result { display: flex; flex-direction: column; gap: 10px; }
.path { font-size: 12px; opacity: .7; word-break: break-all; }
.preview { max-height: 320px; overflow: auto; margin: 0; padding: 12px; border-radius: 8px; background: var(--dsh-surface, #151515); font-size: 12px; line-height: 1.5; }
.editor { width: 100%; min-height: 240px; padding: 12px; border-radius: 8px; border: 1px solid var(--dsh-border-subtle, #2a2a2a); background: var(--dsh-surface, #151515); color: inherit; font: inherit; font-size: 12px; line-height: 1.5; resize: vertical; }
```

- [ ] **Step 5: 类型检查与构建**

Run: `cd plugins/quseit-agent && pnpm run check && pnpm run bundle && pnpm test`
Expected: PASS；`pnpm test` 全绿

- [ ] **Step 6: 提交**

```bash
git add plugins/quseit-agent/src/client/studio
git commit -m "feat(skill-studio): add chat UI, followup card, and compile dialog"
```

---

### Task 13: e2e、文档与打包

**Files:**
- Modify: `plugins/quseit-agent/e2e/run-e2e.mjs`
- Modify: `plugins/quseit-agent/README.md`
- Modify: `plugins/quseit-agent/package.json`（version → 0.2.0）

**Interfaces:**
- Consumes: 已注册的 `/api/skill-studio/*` 路由与 `$DSH_HOME/skills`
- Produces: e2e 断言、README 组件说明、`dsh-quseit-agent-0.2.0.tgz`

- [ ] **Step 1: 在 e2e 主流程末尾加 skill studio 段**

在 `section('sign-out and rate limit')` 之前插入：

```js
    section('skill studio')
    const studioNoModel = await rawCall('/api/skill-studio/chat', {
      method: 'POST',
      body: { messages: [{ role: 'user', content: '你好' }] },
    })
    check('chat answers an SSE error when no model can serve it',
      studioNoModel.status === 200
        && (studioNoModel.text.includes('model_not_configured') || studioNoModel.text.includes('provider_error')),
      `${String(studioNoModel.status)} ${studioNoModel.text.slice(0, 200)}`)

    const invalidStudio = await rawCall('/api/skill-studio/compile', {
      method: 'POST',
      body: { content: '# no frontmatter' },
    })
    check('compile rejects a product without frontmatter',
      invalidStudio.status === 200
        && invalidStudio.text.includes('"step":"validate","status":"error"')
        && invalidStudio.text.includes('invalid_frontmatter'),
      invalidStudio.text.slice(0, 300))

    const studioContent = [
      '---',
      'name: e2e-studio-skill',
      'description: A skill written by the skill studio e2e run.',
      'whenToUse: When the e2e harness wants a studio skill',
      '---',
      '',
      '# E2E Studio Skill',
      '',
      '## Verification',
      '- [ ] written by the compile route',
      '',
    ].join('\n')
    const compiled = await rawCall('/api/skill-studio/compile', {
      method: 'POST',
      body: { content: studioContent },
    })
    check('compile writes the skill bundle',
      compiled.status === 200
        && compiled.text.includes('event: result')
        && compiled.text.includes('"slug":"e2e-studio-skill"')
        && existsSync(join(home, 'skills', 'e2e-studio-skill', 'SKILL.md')),
      compiled.text.slice(0, 300))

    const conflict = await rawCall('/api/skill-studio/compile', {
      method: 'POST',
      body: { content: studioContent },
    })
    check('an existing slug is refused without overwrite',
      conflict.text.includes('name_conflict'), conflict.text.slice(0, 300))

    const overwritten = await rawCall('/api/skill-studio/compile', {
      method: 'POST',
      body: { content: studioContent.replace('E2E Studio Skill', 'E2E Studio Skill v2'), overwrite: true },
    })
    check('overwrite replaces the bundle',
      overwritten.text.includes('event: result')
        && readFileSync(join(home, 'skills', 'e2e-studio-skill', 'SKILL.md'), 'utf8').includes('v2'))
```

同时在该文件顶部 import 增加 `readFileSync`（现有导入行已含 `readFileSync`，核对即可），并在 `call` helper 旁加一个不受 Cookie 影响的原始调用：

```js
    // Studio routes are admitted by Connection, so they ride the same jar as
    // the store; `rawCall` keeps the SSE body as text instead of parsing JSON.
    const rawCall = async (path, { method = 'GET', body } = {}) => {
      const response = await fetch(base + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(jar.header() === '' ? {} : { cookie: jar.header() }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      jar.absorb(response)
      return { status: response.status, headers: response.headers, text: await response.text() }
    }
```

- [ ] **Step 2: 升版本**

`plugins/quseit-agent/package.json` 的 `version` 改为 `0.2.0`（桌面端插件管理器
会缓存同版本 tgz，必须换版本号）。

- [ ] **Step 3: 同步到 harness 副本后跑 e2e**

`e2e/run-e2e.mjs` 启动的 web profile 链接的是 deepseek-harness 检出里的副本
`custom/dsh-bundle-qbuilder`，不是本仓库；直接跑会验证旧代码。按根 README
「本地验证」同步后再跑：

```sh
cd plugins/quseit-agent && pnpm run bundle && pnpm pack
# <副本> = <deepseek-harness>/custom/dsh-bundle-qbuilder
mv <副本> <副本>.bak-$(date +%Y%m%d) && mkdir <副本>
tar -xzf /c/.../dsh-quseit-agent-0.2.0.tgz --strip-components=1 -C <副本>
mv <副本>.bak-*/node_modules <副本>/node_modules
node e2e/run-e2e.mjs
```

Expected: 新增 studio 断言 PASS（`chat answers an SSE error…`、`compile rejects…`、
`compile writes…`、`an existing slug…`、`overwrite…`）。

- [ ] **Step 4: 更新 README**

先把组件表里的 studio 行从占位改成实现：

```markdown
| `quseit-skill-studio` | `dsh-quseit-agent/studio` | 技能工作室：对话式认知编译器、二次调默认模型生成 SKILL.md、原子写入 `$DSH_HOME/skills` | 侧栏工作室面板（聊天 + 追问卡 + 覆盖率） |
```

再在组件表后补功能段落：

```markdown
## 技能工作室（quseit-skill-studio）

行 `quseit-skill-studio` 提供对话式技能创建：认知编译器在 5 个维度上追问并
跟踪覆盖率，点击「编译技能」后由宿主二次调用默认模型生成 `SKILL.md`，原子写入
`$DSH_HOME/skills/<slug>/`，`dsh-skill-filesystem` 的目录 watch 立即发现，无需
重启。

- 配置（插件管理页该行）：`skillsDir`（默认 `$DSH_HOME/skills`）、
  `maxBodyBytes`（默认 64 KiB）、`timeoutMs`（默认 120000）、
  `maxSkillFileBytes`（默认 256 KiB）。
- 关闭该行：宿主路由与工作室界面一起消失，商店组件不受影响。
- 模型：始终跟随「默认模型」设置；未配置时界面提示先到设置中选择模型。
- 请求：`POST /api/skill-studio/chat`（SSE 流式对话）、
  `POST /api/skill-studio/compile`（SSE 阶段事件 + 结果）。
```

- [ ] **Step 5: 全量检查与打包**

Run: `cd plugins/quseit-agent && pnpm run check && pnpm test && pnpm pack`
Expected: 全部 PASS，产出 `dsh-quseit-agent-0.2.0.tgz`

- [ ] **Step 6: 提交**

```bash
git add plugins/quseit-agent/e2e/run-e2e.mjs plugins/quseit-agent/README.md plugins/quseit-agent/package.json
git commit -m "test(skill-studio): cover compile routes end to end and document the component"
```

---

## 自检记录

- **Spec 覆盖**：范围（仅认知编译器）→ Tasks 3/4/5/8/9/12；宿主生成 → Task 9；组件归属 → Tasks 1/10/11；侧栏入口 → Task 11；聊天 UI/仿原生卡/可见执行 → Tasks 11/12；`prepareCall`/默认模型/技能根/SSE 四个探针 → 已在 spec 风险节记录并由 Tasks 7/8/9 落实；错误处理表 9 行 → Tasks 5/8/9/12 与 e2e（含手改产物带 `content` 重试 → Task 9 的 content 旁路 + Task 12 弹窗编辑器）；测试矩阵 → Tasks 2–12 + Task 13（e2e 需先同步 harness 副本）。
- **占位符扫描**：无 TBD/TODO；每个任务含可运行测试与实现代码。
- **类型一致性**：`Coverage`/`CoverageKey` 由 Task 2 定义并在 Tasks 3/4/5 复用；`LlmPort`/`ModelRoute` 由 Task 7 定义并在 Tasks 8/9/10 复用；`StudioState`/`FollowupAsk` 由 Task 5 定义并在 Task 12 复用；`CompileStep`/`StepStatus` 由 Task 11 定义并在 Task 12 复用；`rawProduct`/`conflict` 在 Task 12 的 `useStudio` 与页面弹窗之间同名流转。
