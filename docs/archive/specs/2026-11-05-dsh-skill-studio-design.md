# DSH Skill Studio 插件设计（认知编译器）

> **历史设计记录（归档）**：记录 2026-11-05 技能工作室的设计；后续实现已迭代（如内置 `yao-meta-skill`、聊天内联进度、Windows 写入修复），细节以当前源码与[配置文档](../../configuration.md)为准。归档索引见[归档说明](../README.md)。

日期:2026-11-05 · 状态:已与用户逐节确认(范围/生成方式/插件归属/侧栏入口);
归属已按《dsh-quseit-agent 单包多组件重组设计》修订为组件落地

## 背景与目标

Quseit 站点的 DSH 定制目前只有技能**消费**侧(`dsh-quseit-agent` 的
`quseit-skill-store` 组件:商店、安装、发布)。技能**创建**侧是空白:用户
只能手写 `SKILL.md`。qagent-webui 的 Skill Studio 已经验证了一条 AI 引导
创建流程——"认知编译器":通过对话从构造者提取知识,按 5 个维度追踪覆盖率,
最终编译成技能文件。

目标:在 `dsh-quseit-agent` 包里落地 `quseit-skill-studio` 组件,把这条流程
移植到 DSH Web/Desktop:左侧边栏常驻入口 → 整页对话式工作室 → 编译生成
`SKILL.md` 直接落入用户技能目录并立即生效。组件行独立启停,与商店共用
一次安装的单个 tarball。

**不在范围内**:本地目录/zip 导入、从文档学习(`/learn`)两张卡片
(Studio 首页可后加);聊天 agent 交接模式;发布到 Quseit 商店的闭环
(复用现有 store 流程即可,不属于本组件)。

## 已确认的决策

| 决策点 | 结论 | 备选与否决理由 |
| --- | --- | --- |
| 范围 | 只做认知编译器主线 | 完整三入口后续可加;导入/学习非当前痛点 |
| SKILL.md 生成者 | **宿主插件直接二次调 LLM 生成** | 交接聊天 agent 需验证客户端程序化发消息能力且依赖 agent 循环行为,不可控 |
| 插件归属 | **`dsh-quseit-agent` 的 studio 组件**(行 `quseit-skill-studio`,宿主入口 `./studio`),不新开包 | 单包多组件重组已定形态;独立成包会让用户多装一个 tarball,并与商店重复依赖/构建链。校验仍由 studio 自带,不依赖 store 组件 |
| 入口位置 | **左侧边栏面板**(`sidebar.panellist` + `main` slot),不进设置 | 用户明确要求;已验证面板注册后默认固定显示在侧栏(panel-pins 初始为空=默认 pinned) |
| 对话 UI 形态 | **自建聊天界面 + 仿原生追问卡**:消息气泡流 + composer,追问时输入框上方弹卡(问题+文本框+跳过),编译过程渲染为聊天内步骤行 | 用户要求聊天形态并看清执行过程。否决"真会话+原生 `ask_user_question` 卡":原生问题卡绑定宿主 pending-question 通道(工具调用+waterfall),复用需跑真 DSH 会话——预设/agent 集成面未验证、studio 会话混入普通会话列表、流程可控性降低;`conversation.chat.flow` 为 session 单占位 slot,原生聊天界面不可嵌入自有面板(仅内容行级 Factory 可复用) |
| LLM 通道 | 进程内 `ctx.llm.prepareCall`(`dsh-llm`) | DSH 无独立 LLM 网关进程;`dsh-api-gateway` 是客户端↔宿主 RPC 传输层,与模型无关 |

> 2026-11-05 修订:归属决策已被 `2026-11-05-dsh-quseit-agent-restructure-design.md`
> 取代——studio 不再独立成包,作为 `dsh-quseit-agent` 的组件落在
> `src/studio/`(行 id `quseit-skill-studio`,宿主入口 `./studio`,client 注册进
> `src/client/index.ts` 的组件表)。下文"工程脚手架"节按此解读。

## 参考实现(qagent-webui panels.js)

`qagent-webui/static/panels.js` 约 5604–6478 行,要点:

- **Cell-Notebook UI**(参考形态,本组件**不照搬 UI 只移植机制**):用户输入
  是可编辑 Cell,AI 反馈是 Cell 下方可折叠块;追问以独立 Cell 呈现;右侧
  覆盖率面板。本组件改为聊天气泡界面 + composer 上方追问卡(见已确认决策),
  但**状态机与协议完全同构**:用户输入/追问回答 → assistant 回复 → 协议
  解析 → 覆盖率更新 → 追问卡弹出。
- **5 维度知识模型**:`problem / triggers / workflow / environment / quality`,
  各映射 SKILL.md 具体段落;覆盖率状态 `confirmed / partial / ai_inferred / unmentioned`。
- **输出协议**(LLM 回复内嵌,HTML 注释包裹 JSON):
  - `FOLLOWUP_CARD_JSON`:追问卡。每回复最多 1 张,每维度累计最多追问 2 次,
    `question` 必须与正文逐字一致。
  - `COVERAGE_JSON`:每次回复必附,5 维度状态+摘要。
- **容错解析**(核心资产,整体移植):花括号配对提取(字符串/转义感知)、
  HTML 实体解码(`&#x20;` `&quot;` 等)、反斜杠转义修复(`\_` `\<`)、
  错误闭合标记容忍(裸 JSON 起始也认)。解析失败保留原文可见,不静默吞。
- **兜底**:LLM 不发 COVERAGE_JSON 时,按关键词正则把 `unmentioned` 升 `partial`。
- **防御**:空 200 流(零 token)报错而非渲染空白;追问配额写进系统提示词
  并由前端强制(超配额的卡不渲染)。

## 总体架构

```
┌─ 浏览器(lib/client.js,包内唯一 bundle)───────┐   ┌─ 宿主(lib/studio.js)──────────────┐
│ studio 子插件(行 quseit-skill-studio 启用时) │   │ POST /api/skill-studio/chat        │
│  ├ main slot: Studio 主面板                   │──▶│  → ctx.llm.prepareCall 流式转发     │
│  │  聊天区:气泡流+composer                    │SSE│                                    │
│  │  追问卡(输入框上方弹出,仿原生卡样式)      │   │ POST /api/skill-studio/compile     │
│  │  编译步骤行(生成→校验→写入)               │◀▶│  → 组装生成提示词(阶段事件流)       │
│  └ 覆盖率面板(5维度卡片+进度条)               │   │  → frontmatter校验/slug查重        │
│ sidebar.panellist: 侧栏启动器                 │   │  → 原子写盘 → announce 刷新目录      │
└───────────────────────────────────────────────┘   └────────────────────────────────────┘
                                                         │
                                           $DSH_HOME/skills/<slug>/SKILL.md
                                           dsh-skill-filesystem 目录 watch 自动发现,
                                           无需重启,下一次 skills/list 即可见
```

职责边界:**客户端**是包内唯一的 browser bundle(承载行 `quseit-agent`
贡献),studio UI 作为子插件按 `pluginInventory` 的行状态挂载/卸载,持有
全部对话状态与协议解析(内存态,刷新即弃,与参考实现一致);**宿主**
(`./studio` 行的 fiber)是无状态 LLM 代理 + 一次有状态的编译落盘;**生效**
完全复用 DSH 原生 filesystem provider,本组件不注册 provider。

## 客户端设计(`plugins/quseit-agent/src/client/studio/`)

### 挂载与启停

- 不是独立 client bundle:`src/client/studio/index.ts` 作为一个子插件注册进
  `src/client/index.ts` 的组件表——`{ store: storeClient, studio:
  studioClient }`;
- restructure 已落地的 enablement 胶水读 `pluginInventory.list()`,只有
  `quseit-skill-studio` 行启用时才 `ctx.plugin(studioClient)`;行关掉 →
  slot 注销、UI 消失,宿主路由也随组件 fiber 消失(404),与"组件行=一个
  开关"的语义一致;
- 子插件自带 `inject = ['slots', 'locale']`,内部注册两个 slot(见下);
- 两套 locale 各司其职:行显示名来自包内 `studio/locale/{en,zh}.json`
  (package-meta 读取),运行时 UI 文案来自 `ctx.locale.register` 的字典
  命名空间 `dshx.skill-studio`。

### 面板注册

照抄 `dsh-client-ui-schedule` 模式(运行时
`dsh-client-ui-schedule/src/client/index.ts` 197–216 行):

```ts
ctx.slots.inject('main', () => ctx.slots.register({
  name: 'main', key: 'dshx-skill-studio', locale: NS,
  inject: () => ({ ...数据面 }),
}, SkillStudioPage))

ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
  name: 'sidebar.panellist', id: 'dshx-skill-studio', order: 15,
  locale: NS, label: () => t('panel'),
}, SkillStudioIcon))
```

已验证:`sidebar.panellist` 为 list slot,每个 `id` 寻址同名 `main` 面板;
`panel-pins` 初始 unpinned 列表为空 = 启动器**默认固定显示**在侧栏,用户
可自行收进 More 菜单。`order: 15` 排在 Schedule(10)之后;实现时按运行时
实际面板序微调(商店不在侧栏——它是设置分区,与本入口无关)。

### 组件结构

- `SkillStudioPage.tsx`:主面板。头部(标题/编译按钮)+ 左侧聊天区 +
  右侧覆盖率面板;编译结果用 `ui-primitives` 的 Modal 呈现(成功=路径+
  "立即可用"提示;失败=原始产物可复制)。
- `ChatView.tsx`:聊天区。消息气泡流(编译器=左侧 assistant 气泡,流式
  渲染;用户=右侧气泡)+ 底部 composer(多行输入+发送);追问卡激活时
  占据 composer 上方座位。
- `FollowupCard.tsx`:追问卡,视觉对齐原生 `ask_user_question` 卡(卡片
  主体+标题行"追问 · <维度>"+单行/多行文本框+发送/跳过)。仅完成态渲染
  (流式中途不弹卡);已答/已跳过的追问以气泡回显(问题浅色+答案主体,
  对齐原生"settled question"回显形态)。
- `CompileSteps.tsx`:编译过程步骤行(生成 SKILL.md → 校验 frontmatter →
  写入 `<slug>`,逐项 pending/done/error)——编译期间插入聊天流底部,
  执行过程可见。
- `CoveragePanel.tsx`:5 维度卡片 + 进度条 + 各状态图标。
- `locales.ts` + `ctx.locale.register(NS, { en, zh })`,声明合并进
  `LocaleNamespaceMap`。
- CSS Modules,不引全局样式;气泡/卡片间距字号对齐 DSH 视觉(复用主题
  CSS 变量)。

### 对话状态(内存)

```ts
interface ChatMessage {
  id: string
  role: 'assistant' | 'user'
  content: string          // 协议剥离后的干净正文
  streaming: boolean
}

interface FollowupRequest {           // 激活中的追问卡(至多一张)
  cardId: string
  question: string
  dimension: string
  status: 'inputting' | 'answered' | 'skipped'  // 离开 inputting 即转为回显气泡并清卡
  draft?: string                      // 面板重渲染前的未提交答案快照
}
```

- 消息组装(移植 `_buildSkillCreateMessages`):系统提示词以
  `<instructions>` 包裹注入首条 user 消息,`<user_input>` 包裹用户输入;
  消息序列 = 用户输入/追问回答 → assistant 回复交替;已回显的追问其
  问题与回答都进序列(问题作为 assistant 消息,回答作为 user 消息,
  跳过则标注"构造者跳过了此问题");去重末条重复。
- 面板切换/重渲染前把 composer 与追问卡的未提交文本快照进 draft。
- 流式:fetch reader 手动解析 SSE(参考实现 6210–6290 行整体移植),
  onToken 更新目标气泡 DOM,零 token 完成时报错。

### 协议解析(移植)

`_extractSkillCreateStructuredData` / `_skillCreateJsonBlockAt` /
`_normalizeSkillCreateProtocol` / `_skillCreateParseBlock` /
`_fallbackSkillCreateCoverageUpdate` 五个函数逐个移植为 TS,行为不变
(含"解析失败保留原文可见"),配移植性单测矩阵(见测试节)。

## 宿主设计(`plugins/quseit-agent/src/studio/`)

入口 `src/studio.ts` 薄 re-export(`export * from './studio/index.ts'`,tsdown
按 basename 产出 `lib/studio.js`),行 `quseit-skill-studio` 的 `name` 即
`dsh-quseit-agent/studio`;组件 `Config` 直接成为插件管理页该行的设置表单。

### 路由(`ctx.webServer.register` exact + `ctx.connection.admit`,同商店模式)

**`POST /api/skill-studio/chat`** — 流式代理。

- 入参 `{ messages: Array<{role, content}> }`,大小上限同商店(`maxBodyBytes`)。
- `ctx.llm.prepareCall` 以默认模型路由发起流式调用,token 以 SSE
  `data: {"choices":[{"delta":{"content":"…"}}]}` 帧转发,结束发 `data: [DONE]`。
- 错误映射:`model_not_configured`(未配置 provider/默认模型)与
  `provider_error`(prepareCall 抛出)以 SSE `event: error` 帧返回,客户端
  已有对应解析分支。
- 无会话状态;调用日志走 `ctx.logger`。

**`POST /api/skill-studio/compile`** — 编译落盘。

- 入参 `{ transcript?: string, slug?: string, content?: string }`:
  - 常规路径只带 `transcript`(slug 可选,未指定时取生成产物 frontmatter);
  - `content` 存在时**跳过 LLM 生成**,直接走校验+落盘——供产物回显后
    用户手改重试(见错误处理)。
- 流程与**阶段事件**:响应同为 SSE,每完成一阶段发
  `event: phase` `data: {"step":"generate|validate|write","status":"done|error",…}`
  (客户端据此驱动 CompileSteps 步骤行;`generate` 阶段同时转发 token,
  生成过程实时可见)→ 全部完成发 `data: [DONE]` 并带最终
  `{ slug, path, content }`。流程 = 组装生成提示词(transcript + 映射规则)
  → `prepareCall` 收集(转发 token)→ 提取 SKILL.md(容错剥离
  ```markdown 围栏)→ 校验 → 原子写盘。
- 校验失败(见错误处理)发 `event: phase` error 帧(含错误码与原始产物)
  后结束连接,便于用户手改重试。
- 落盘成功后 `ctx.emit('plugin-manager/changed', { reason: ... })`,让
  客户端技能目录缓存刷新(商店 install 同款 announce)。

> 2026-11-06 修订:生成阶段内置 yao-meta-skill v1.1.0(MIT)的撰写规范。
> 技能正文与 35 篇 references 随包发布在 `skills/yao-meta-skill/`
> (`NOTICE.md` 记来源与版本);承载行 `ctx.skills.register` 注册该技能供
> agent 调用,studio 行直接读取包内副本,把 6 篇方法论文档
> (skill-engineering-method / authoring-discipline / skill-ir-method /
> skill-archetypes / non-skill-decision-tree / output-quality-risk)内联进
> 生成 system prompt。内联而非调用:编译是裸补全,没有工具面,读不到
> references;内联段显式把多文件输出契约与脚本步骤重解释为正文内容,
> 且硬性格式要求优先。注册走 rank 600(`BUNDLED_SKILL_RANK`)的 provider:
> 低于商店 provider 300 的优先级,商店已安装同名技能时以用户版本为准,
> 未安装时内置副本兜底;注册只是内存目录项,不触碰用户文件。

### 模型路由(探针已解)

- 默认模型:`ctx.get('agentDefaultModel')?.currentSelection()` →
  `{ provider, model, reasoningEffort? }`(可选服务,用 `ctx.get` 而不是
  inject;服务缺失或未配置时返回 `model_not_configured`)。
- 调用:`ctx.llm.prepareCall({ provider, model, maxTokens }, signal, configure?)`
  → `{ config, stream(options) }`;`options` 必须 `{ ...call.config, messages,
  system, signal }`(`dsh-session-title-llm/src/index.ts:252-266` 同款用法)。
  `purpose` 是封闭联合(`'compaction' | 'session-title'`),studio 调用**省略**。
- 消息用 `createUserMessage({ content: [{ type: 'text', text }], source:
  { kind: 'dsh-skill-studio' } })` 构造(来源 kind 由本组件声明合并进
  `MessageSourceMap`)。
- 解析失败 → `model_not_configured`,UI 提示"先在设置里配置模型"。
- 不做模型选择 UI,始终用默认模型(与参考实现"跟随会话模型"对齐的
  最简等价物;后续可加配置项)。

### 落盘(`$DSH_HOME/skills/<slug>/SKILL.md`)

- 路径:`dshHomePath('skills')`(已对照 `dsh-skill-filesystem` 的 Config:
  用户根 `join(dshHome, 'skills')`,source `user-dsh`,`watch: true` 默认开;
  本机 `~/.dsh/skills/` 已有技能共存)。
- 目录格式:目录 bundle(`<slug>/SKILL.md`),顶层才被扫描——插件只写
  这一层,不嵌套。
- 原子性:临时目录 + `rename`(商店 `installSkill` 同款);失败清理 `.tmp-*`。
- slug 规则:`/^[a-z0-9][a-z0-9-]{0,63}$/`(白名单字符集防路径穿越);
  与目标目录现存条目查重,冲突返回 `name_conflict`(UI 询问后可带
  `overwrite: true` 重发)。
- 内容上限:单文件 ≤ 256 KiB(对齐 skill-pack `DEFAULT_LIMITS` 量级)。

### 安全

- 编译产物是纯指令文本(Markdown),不自动执行;写入仅限
  `$DSH_HOME/skills/` 下的白名单路径。
- 系统提示词与生成提示词均为插件内常量,不拼用户不可见内容;transcript
  由客户端对话记录组装,内容用户全程可见。
- 路由过 `connection.admit`,与商店同一准入面。

## 提示词与协议(宿主 `src/studio/prompts.ts` / 客户端 `src/client/studio/protocol.ts`)

- **编译器系统提示词**:整体移植参考实现(人设、5 维度定义、对话规则、
  追问卡格式、COVERAGE_JSON 硬性要求、覆盖率注入段、追问配额段),两处适配:
  1. `environment` 维度的落点描述改为 DSH frontmatter 字段集
     (`name / description / whenToUse / metadata`,无 `prerequisites/platforms`);
  2. 中文文案保持,英文 UI 下对话语言跟随用户首条输入(参考实现即如此)。
- **生成提示词**(新增,宿主 compile 用):输入 = 覆盖率摘要 + 对话记录
  markdown;输出 = 完整 SKILL.md,要求 frontmatter 必含 `name`(=slug 规则)、
  `description`(≤1024 字符)、可选 `whenToUse`,正文按 workflow/quality
  维度组织 Verification 清单与 Red Flags;一次性输出,不解释。
- 两份提示词导出为常量并配快照单测(锁定关键协议行,防无意漂移)。

## 错误处理

| 场景 | 行为 |
| --- | --- |
| 模型未配置 | SSE `model_not_configured`;UI:"请先在设置中配置模型" |
| provider 调用失败(401/超时/限流) | SSE `provider_error` + message;UI 显示原文 |
| 空流(零 token 完成) | 客户端报错,不渲染空白回复(参考实现同款防御) |
| LLM 不发 COVERAGE_JSON | 关键词正则兜底升 `partial` |
| 协议块解析失败 | 保留原文渲染,不静默吞;追问卡缺卡身则不渲染卡片 |
| 生成产物 frontmatter 非法 | 宿主一次修复重试(附错误重发);仍败则 422 + 原始产物回显,用户手改后可带 `content` 直接重试落盘 |
| slug 重名 | `name_conflict`;UI 确认后 `overwrite: true` 重发 |
| 写盘失败(权限/磁盘) | 500 + 清理临时目录;handoff 无重试副作用(幂等写) |
| 面板切换 | draft 快照恢复;刷新丢会话(内存态,与参考一致) |
| 组件行 `quseit-skill-studio` 关闭 | 宿主路由不注册(404)、studio UI 不挂载;插件管理器重开后即时恢复,store 组件不受影响 |

## 测试

- **单测**(`node --test`,无需 DSH,`.ts` 直跑,文件放
  `plugins/quseit-agent/test/`):
  - `studio-protocol.test.mjs`:协议解析容错矩阵:实体编码、`\_` 转义、
    错配闭合、裸 JSON、合法原文不被改写、解析失败保留原文;
  - `studio-state.test.mjs`:messages 组装(首条注入/去重)、transcript
    组装(跳过追问的标注)、追问配额;
  - `studio-skill-file.test.mjs`:frontmatter 校验、slug 规则、大小上限;
  - `studio-routes.test.mjs`:mock `ctx.llm` + 临时 `$DSH_HOME`,覆盖成功/
    重名/非法产物/写盘失败,以及阶段事件序列(generate→validate→write
    各 done/error);
  - `studio-prompts.test.mjs`:提示词快照,协议关键行存在性;
  - 既有 `entries.test.mjs` / `patch.test.mjs`:补断言 `./studio` 入口
    产物与 studio 行结构不变。
- **e2e**(扩展现有 `e2e/run-e2e.mjs`,真实 `dsh web`):
  - `sidebar.panellist`/`main` 注册存在(slot snapshot 或 DOM 探针);
  - `/api/skill-studio/chat` 与 `/compile` SSE 可达(mock provider 或
    跳过真实模型);
  - compile 后 `$DSH_HOME/skills/<slug>/SKILL.md` 存在且出现在
    skills 目录枚举;
  - 关 `quseit-skill-studio` 行:两个路由 404、studio UI 消失、store 不受
    影响(restructure 设计已列入 e2e 清单,本组件实现后补断言)。

## 工程脚手架

组件骨架已在重组中就位,本设计只填充实现:

- 宿主:`src/studio/index.ts` 从占位换成真实组件,`Config` =
  `{ skillsDir, maxBodyBytes, timeoutMs, maxSkillFileBytes }`
  (`skillsDir` 默认取 `dshHomePath('skills')`);`inject = ['webServer',
  'connection', 'llm', 'logger']`(`agentDefaultModel` 是可选服务,走
  `ctx.get`);
- 客户端:`src/client/studio/` 新增子插件(含 `index.ts` / 组件 / CSS
  Modules / `locales.ts`),注册进 `src/client/index.ts` 的 `COMPONENTS`
  表;`inject = ['slots', 'locale']`;
- 依赖:把 `@deepseek-ai/dsh-llm`、`@deepseek-ai/dsh-agent-default-model`
  加进根 catalog(与运行时 `0.2.2-alpha.3` 完全同版)并入 `quseit-agent`
  的 `devDependencies`/`peerDependencies`;`@deepseek-ai/dsh-client-ui-layout`
  (main slot 的提供者)进 catalog 与 `devDependencies`;
- `dsh.client.inject` 补 `@deepseek-ai/dsh-client-ui-layout`(侧栏
  `dsh-client-ui-sidebar` 已由商店品牌半边经同一 bundle 带入,仍显式列出);
- `studio/locale/{en,zh}.json` 的 `meta.description` 去掉 "Placeholder
  until the studio lands";
- 版本纪律照旧:catalog 与目标运行时完全同版;随 `dsh-quseit-agent` 单个
  tarball 发布。

## 风险与未决事项

四个实现期探针已在计划研究阶段解掉,结论记录如下(计划直接采用):

1. `prepareCall`:`ctx.llm.prepareCall({provider, model, maxTokens}, signal,
   configure?)` → `{config, stream(options)}`,`options` 必须
   `{...call.config, messages, system, signal}`——由运行时
   `dsh-session-title-llm/src/index.ts:252-266` 的实际用法确认;
   `purpose` 为封闭联合,studio 调用省略。
2. 默认模型:`ctx.get('agentDefaultModel')?.currentSelection()` →
   `{provider, model, reasoningEffort?}`(可选服务,`ctx.get` 读取)。
3. 技能根:`dsh-skill-filesystem` 用户根 = `dshHomePath('skills')`
   (source `user-dsh`,watch 默认开)。
4. SSE over webServer:exact 路由拿到 Node `ServerResponse`,直接
   `writeHead` + `res.write` 帧 + `res.end`,无需额外传输适配。

残余风险:多轮对话的 token 预算(客户端截断策略)与编译产物大小上限,
按 `maxBodyBytes` / `maxSkillFileBytes` 兜底即可。

## 参考

- 参考实现:`qagent-webui/static/panels.js` 5604–6478(认知编译器)、
  5230–5353(技能表单/删除,本组件不需要)
- 面板注册范例:运行时 `dsh-client-ui-schedule/src/client/index.ts` 197–216
- LLM 消费范例:运行时 `dsh-session-title-llm/src/index.ts`
- 技能目录发现:运行时 `dsh-skill-filesystem`(README:目录 bundle 格式、
  frontmatter 字段、watch 语义)
- 侧栏面板契约:运行时 `dsh-client-ui-sidebar/src/client/contract/slots.ts`
  (`sidebar.panellist` list slot、More 菜单、pin 行为)
- 本仓库先例:`plugins/quseit-agent/src/store/`(exact 路由 + admit、原子
  写盘、announce)、`plugins/quseit-agent/src/client/index.ts`(行启停胶水)、
  根 README(单包多组件布局)
- 归属依据:`docs/superpowers/specs/2026-11-05-dsh-quseit-agent-restructure-design.md`
