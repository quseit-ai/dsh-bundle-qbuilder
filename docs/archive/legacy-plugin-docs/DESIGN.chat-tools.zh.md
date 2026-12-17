# 技能商店聊天工具 · 设计方案（chat 版 publish + market）

> **历史设计稿（已过时，归档）**：本文属于早期 `dshx-*` 多包阶段，文中 `dshx-plugin-skill-store`、`dshx-plugin-agent-space`、`dshx-skill-pack`、`src/tools.ts`、`src/market.ts` 等包名与路径已不存在，现状已并入 `dsh-quseit-agent` 的 `src/store/`。仅作历史追溯，请勿据此开发或部署。现状见[架构文档](../../architecture.md)与[归档说明](../README.md)。

把 qagent-webui 已实测的两个聊天内部工具（`api/skills_publish_tool.py` 的
`publish_skill_to_store`、`api/skills_market_tool.py` 的 `skill_market`）移植进
dshx：用户在对话里说「发布这个技能到技能商店」「搜一下市场」「装/卸这个技能」，
由 host 侧工具执行，改动机器的动作一律经真人确认卡放行。

设计基线 2026-10-30。范围决定：**P1 同时落地两个工具**（publish + market）；
AgentSpace 聊天推送、自定义 Web 卡片、审核状态机细化文案留 P2+。

**实现状态（2026-10-30）**：P1a/P1b/P1c 已落地——`src/tools.ts`（两个工具）、
`src/market.ts`（纯函数：归一化 / 关键词打分 / 目标定位）、`index.ts` 内部函数提取、
`dshx-skill-pack` 的 `PackOverrides` + `AbortSignal` 穿透、`test/` 单测。
与本文的偏差见 §六、§八。

**实现状态（2026-11-02）**：P2 的 AgentSpace 聊天推送已落地。两个发布面共用
`dshx-skill-pack` 的 `resolveLocalSkill()`（分作用域发现 + 同一套候选规则），
`dshx-plugin-agent-space` 新增 `src/push.ts`（路由与工具共用的 preview / push
管线）和 `src/tools.ts`（`publish_skill_to_agentspace`，`preview | push`，push
走同款 approval 门禁），`test/` 11 条单测。自定义 Web 卡片与审核状态机文案
仍在 P2 之后。

**实现状态（2026-11-04）**：两个工具各自多了一条人工命令面
`/quseit-skill-publish-to-hub`、`/quseit-skill-publish-to-space`（输入框 `/`
可调），与工具共用 `src/store/actions.ts`、`src/agent-space/actions.ts`
的发布管线；命令用 `--yes` 作同意手势（命令在 turn 之外执行，拿不到
approval 卡）。见 §十一。

## 一、可行性核心判断

qagent 那套工具依赖三个自建机制，dsh 原生全部覆盖，且更强：

| qagent 自建 | dsh 原生对应 | 收益 |
| --- | --- | --- |
| hermes `ToolRegistry.register()` | `ctx.tools.register(defineTool(...))` | 工具本就跑在 host 进程，与 store 插件同进程，直接复用 `SaasClient`、installations 表、`packSkill` |
| clarify 确认卡（per-turn 闭包绑定表，精确匹配 choice） | `ctx.approval.request()`（`dsh-user-approval`） | fail-closed 内建于 seam：无应答者 → `unavailable` → 拒绝；`approval/asked` + `approval/decided` 审计对持久化进 session log；Web 端 `dsh-client-ui-approval` ApprovalCard 已在 stock web bundle |
| chat-session → auth-session 绑定表 | 不需要 | dshx 部署是进程级单账户（storage `global.account`），工具直接用；qagent 的三张会话绑定表全部消失 |

`{ kind: 'ask' }` 经 `dsh-tools` pipeline 的 `serviceAsk` 接 approval 服务，
`'allowed-once'` 是唯一放行——与 qagent「精确匹配 choice、其余全拒」语义逐字对应。
`'never'` 策略（`DSH_PERMISSION_MODE=danger-full-access` 时 base 默认）自动拒绝
一切 ask，对「必须真人手势」的动作是正确的 fail-closed。

## 二、落点与结构

不新建插件，扩展 `dshx-plugin-skill-store`——工具就是商店的聊天面，同一所有权域：

- 新文件 `src/tools.ts`：两个工具的定义与 handler。
- `index.ts` 重构：把 `install` / `uninstall` / `publish` 三个 route handler 的
  内部逻辑提取成 `installSkill()` / `uninstallSkill()` / `publishSkill()`，
  路由与工具共用同一条管线（下载/解压/落盘、hash 比对、`invalidate()` +
  `announce()`），HTTP 行为零变化。
- `inject` 增加 `'tools'`；approval 照 pipeline `serviceAsk` 的做法用
  `ctx.get('approval')` 惰性解析，不硬依赖——服务缺失或 `exec.agent` 缺失时
  走「请在技能商店面板操作」兜底（qagent 同款）。

## 三、工具面：三个工具（沿用 qagent 实测拆分）

1. **`publish_skill_to_store`** — `action: preview | publish | submit_review`
2. **`skill_market`** — `action: search | list_installed | install | uninstall`
3. **`publish_skill_to_agentspace`**（P2，2026-11-02）— `action: preview | push`。
   目标是用户自己的智空间私有技能库，不走机构审核。定位、打包、确认卡与商店
   发布同源（`resolveLocalSkill()` + `packSkill()`），push 直接复用 HTTP 路由
   提取出的 `pushLocalSkill()`：同一 preview hash 比对（内容变了拒绝）与同一
   幂等键 502 重试。工具只在 `enabled: true` 时注册——禁用 AgentSpace 的部署
   不向模型暴露一个永远失败的入口。三个工具的描述互相指路：机构商店 ↔
   私有智空间，目的地不明时先问用户。

拆分理由（qagent 设计记录 #61 / #21）：发布（作者面）与消费（使用面）意图域
不同，两边 description 都很长且实测打磨过（时态规则、零命中防循环重搜、
目的地路由），合一会得到一个巨型工具。描述文本移植 qagent 英文 schema，
删掉 AgentSpace 路由段（v1 无聊天版 push-to-space，保留「去 AgentSpace 页面」
指引），install 成功后的 reload 提示按 dsh 实际行为改写（不是
`/reload_skills`，见 §六开放问题 3）。

## 四、确认门禁（publish / install / uninstall 共用）

```ts
const outcome = await approval.request({
  agent: exec.agent,          // 缺失 → 结果带 error：请在技能商店面板操作
  toolName: 'publish_skill_to_store',
  callId: exec.callId,        // 卡片挂到已流式呈现的工具调用上
  reason: summary,            // 审计用纯文本
  displayReason: { en, zh },  // 卡片正文，移植 qagent _confirm_question：
  signal: exec.signal,        //   name→slug·version、目标组织、文件数/KB、
})                            //   secrets 警告、未打包隐藏文件
// 'allowed-once' → 继续；rejected / cancelled / unavailable
//   → 结果 cancelled:true + 「什么都没发生」+ policy=never 时指向面板
```

配套不变量：

- **不声明 `timeoutMs`**——用户可能几分钟才点卡片（qagent 同款考量）。
- 工具执行在 turn 内，天然满足 `approval.request()` 的 turn-open 前置。
- 卡片内容按动作各自成卡：publish 卡带 preview 摘要与 ⚠ secrets 警告；
  install 卡带名称/版本/来源/说明；uninstall 卡带将删除的文件数；
  submit_review 卡带 DRAFT→IN_REVIEW（或待审版本）转移与上次审核意见。

## 五、流程

### publish（与现有 HTTP 路由同管线）

1. **定位**：模型给 `skill_name` → `ctx.skills.list({ cwd, scope })` 按
   全名→slug→子串唯一性匹配（移植 qagent `_pick`：多义返回候选让模型问用户，
   绝不猜）；**排除 `provider === 'dshx-skill-store'`**（市场安装的不可重发布，
   对应 qagent 拒绝 `skills/hub/`）。发现必须带调用 agent 的 scope 和
   `workingDirectory.ensure(agent)` 的 cwd——注册表是分层的，根层没有任何
   用户/工作区技能，裸 `list()` 在本机只能得到空目录，把可发布的技能误判成
   “没有本地技能”。
2. **preview**：`packSkill(dir)` + `scanSecrets()` → 摘要
   （slug / version / 文件数 / 大小 / warnings / 隐藏文件）。
3. **publish**：approval 卡（摘要即卡面）→ 放行后**重新 pack 并比对 sha256**
   （复用现有路由的 TOCTOU 防护，409 `content_changed`）→ `upload` →
   find-or-create（`/skills/mine`）→ `versions` → `submit_review` →
   `{ skillId, slug, version, state: 'IN_REVIEW', sha256 }`。
4. **slug**：非 ASCII name 时模型传 `slug` 参数 → `packSkill` 增加
   `overrides` 入参（自有包 `dshx-skill-pack`，小改）。
5. **submit_review** 独立 action + 独立确认卡（qagent #34 的重入口：送审失败
   的重试、被打回后的再提交）。v1 与现有路由一致无条件送审；
   PUBLISHED + pending_version 状态机细化文案留 P2。

### market

- **search**：`client.request('GET', '/api/v1/skills/library')` → 本机打分排序
  （移植 `_query_terms` / `_score_entry`：字段权重 name > triggers/tags >
  category > description，纯 CJK 长词展开低权二元组）→ `installed` 标记复用
  `installedSkill()`（installations 表 + 盘上存在）→ 零命中 note 原样移植
  （防弱模型换同义词循环重搜：明确「换词救不回来」，带 total_available）。
- **list_installed**：installations 表全集（id/slug/version/skillId/installedAt），
  注明本地自建技能不在此列、不可经此卸载。
- **install**：定位 → 付费未购（`pricing_tier === 'PRO_INDIVIDUAL'` 且未
  `purchased`）→ `purchase_required` 回执（带 `price_pts`、指向面板购买，
  **工具绝不代扣**）；下载 402 `skill_not_purchased` 同样转人话 →
  approval 卡 → 复用 `installSkill()` → 成功回执按 dsh 实际 reload 语义写。
- **uninstall**：只接受 installations 表内 slug（模型永远给不出一个路径）→
  approval 卡 → 复用 `uninstallSkill()`。

## 六、结果编码与安全不变量

- `execute` 返回 canonical JSON value，`output.schema` 校验
  （`ok / skillId / slug / version / state / cancelled / purchase_required /
  results[] / note` …），`render` 出模型可读 prose；措辞规则移植 qagent：
  确认卡在结果之前已经过去（过去时）、不贴原始字段名、目的地路由问清再动。
- token 永不进模型上下文：工具结果只带结果字段；异常兜底沿用 `failure()`
  模式（`ctx.logger.warn` + 通用错误文本，原始异常可能带路径/请求头）。
- 花钱动作不代做：purchase 只在面板，工具只报价格。
- 删除只删自己目录：uninstall 目标只能来自 installations 表。
- secrets 扫描**硬阻断**（实现偏差，刻意保留）：`packSkill()` 命中
  `BLOCKING_SECRETS` 直接抛错，聊天工具把它转成错误文本，不会弹卡、
  也不存在「确认后仍可上传」。这与现有 HTTP 发布路由的安全姿态一致；
  qagent「卡上提示、确认后放行」的语义需要 `packSkill` 新增一个显式
  override 参数，留待有实际需求再开。
- v1 用 generic 卡片（`presentCall` / `presentResult` 给 title/kind 即可），
  自定义 Web 卡（client 端 `tool.call.toolview` keyed slot）留 P2。

## 七、账号与身份

进程级单账户假设：工具直接用 store 的 `global.account`；未登录 →
「请先在设置 → 技能商店登录后重试」。将来若按会话分账户，需加
agent-session → account 绑定（对应 qagent 的 binding 表），v1 不建。

## 八、测试与验收

- 插件包单测（`node --test`，Node 原生 TS 直跑源码，`pnpm test`）：
  - `test/market.test.mjs`（21 条）：归一化（信封/裸数组、无 id 丢弃、
    免费=已拥有、价格逐字）、CJK 双字扩展与权重、零命中、`pickTarget`
    的 id → slug → name → 唯一子串优先级与多义不猜。
  - `test/tools.test.mjs`（23 条）：用结构化假 context + 假 answerer 驱动
    handler，覆盖 allowed-once / rejected / 无 approval 服务 / 无 agent
    四路门禁、拒绝路径零上传零下载、未购拒绝（含 402 转 purchase_required）、
    已装短路、多义定位回候选、未登录错误、market 零命中 note、
    submit_review 需先有上传、卸载只认 installations 表。
  - 未在单测层覆盖：hash 漂移 409（`publishSkill` 内部重打包比对）仍由
    `custom/e2e` 的 HTTP 用例守住。
  - `dshx-plugin-agent-space/test/tools.test.mjs`（11 条）：共享发现的
    scope/cwd、商店/内置技能过滤、preview 不触网、push 的四路门禁、
    `ContentChangedError` 转人话、401 不泄漏原始信息。
  - `test/commands.test.mjs`（14 条）：两条人工命令的注册/释放、裸命令只列
    清单不打包、无 `--yes` 只预演、`--yes` 才上传/推送、`--slug/--version`
    落到打包覆盖项、`--submit-review` 缺 `--yes` 零请求、未定位/上传失败/
    内容漂移都转成命令错误文本。
- **e2e 偏差**：计划里的「`custom/e2e` 一条 fail-closed 用例」没有落地——
  驱动一次真实 agent turn 才能碰到工具面，现有 e2e 只走 HTTP 层；
  fail-closed 语义改由上面的单测覆盖（无 answerer → 不可用错误且无上传）。
  等有真实 turn 驱动手段时再补。
- 手工验收：聊天「把 XX 发布到技能商店」→ 卡片 → 确认 → 面板 library /
  我的提交可见；聊天安装 → 设置页商店出现已装行。

## 九、交付切分

| 阶段 | 内容 |
| --- | --- |
| P1a | `index.ts` 内部函数提取（路由行为不变）+ `dshx-skill-pack` 两个小增强：`packSkill(dir, { overrides })`、`SaasClient` 请求接受 `AbortSignal` |
| P1b | `src/tools.ts`：两个工具 + approval 门禁 + 全部 action |
| P1c | 单测 + e2e fail-closed 用例 + 手工验收 |
| P2 | 自定义 Web 卡片；PUBLISHED/pending_version 状态机文案；~~AgentSpace 聊天推送~~（已落地 2026-11-02：复用 `pushLocalSkill()` + 同款 approval） |

## 十、开放问题（实现期验证）

1. **policy=never 部署**（full-access 模式）：聊天发布/安装/卸载全拒——
   fail-closed 正确，但结果文案必须引导面板，description 里也要写明，
   防模型反复重试。
2. **`exec.signal` 穿透**：大包上传中用户取消 turn 应中断；`SaasClient`
   现在只有 `timeoutMs`，P1a 一并加 fetch AbortSignal。
3. **运行中会话对新装技能的可见时机**（已定口径）：技能发现是 per-model-request
   的，工具回执统一写「下一次 model 请求即生效，含本会话的下一轮与新会话」，
   不照抄 qagent 的 `/reload_skills` 手动刷新。

## 十一、人工命令面：`/quseit-skill-publish-to-hub` 与 `/quseit-skill-publish-to-space`

聊天工具只能由模型调用；用户在输入框打 `/` 时列出的是宿主命令
（`ctx.commands`）与技能，工具不在其中。2026-11-04 补了人工命令面，与工具
共用同一条发布管线。

### 为什么命令不能复用 approval 卡

`ApprovalService.request()` 要求当前 agent 有打开的 turn（没有就 fail
closed）。命令直接在 agent 上执行，不经过 model turn，因此拿不到 approval
卡。命令的同意方式是**人自己敲的那行字**：

- 裸命令（`/quseit-skill-publish-to-hub`）→ 列出本机可发布技能，不打包；
- 带技能名（`… pdf-report`）→ 只预演（打包、报 slug/version/文件数/sha256），不触网；
- 同一行加 `--yes` → 才真正上传/推送；
- `--submit-review` 是线上状态变更，缺 `--yes` 直接报错、零请求。

工具路径保持原有的 approval 门禁——模型可能误解用户意图，而命令行是用户
自己的动作。两条路径因此共用 `src/store/actions.ts` /
`src/agent-space/actions.ts`，差异只在 `confirm`：工具传一个弹卡回调，
命令不传（或由 `--yes` 决定 action）。

### 命令语法

```
/quseit-skill-publish-to-hub   [<skill>] [--slug=<slug>] [--version=<version>] [--submit-review] [--yes]
/quseit-skill-publish-to-space [<skill>] [--slug=<slug>] [--version=<version>] [--yes]
```

- 参数按空白切分；技能名是 kebab-case（`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`），
  不会与 `--flag` 冲突；一次只接受一个技能名，未知 `--选项` 报错并附提示。
- 命令名符合宿主 `^[a-z][a-z0-9_-]*$` 语法；`input.hint` 供输入框占位提示。
- 命令结果直接渲染成聊天里的命令节点（`command/run` + `command/done`），
  **不进模型上下文**，也不消耗 token。

### 接线

- `ctx.inject(['commands'], commandCtx => …)`：命令服务是可选的，没有组合
  时不注册、插件照常加载；注册用 `commandCtx.effect(...)` 拥有生命周期。
- AgentSpace 命令与工具同在 `deploymentEnabled()` 分支内：部署未开通时两个
  界面都不出现。
- 技能清单复用 `skill-pack/discovery.ts` 新拆出的 `listLocalSkills()`，过滤
  规则（排除商店安装与 bundled、必须 `SKILL.md`）与工具完全一致。

### 实现注意

- `submit_review` 取 slug/version 时用 `previewSkill()`（走 `packSkill`），
  不用裸读 `SKILL.md`，这样 `--slug=`/`--version=` 覆盖项与真正上传的档案一致。
- 结果类型 `PublishResult` / `PushResult` 用 type alias 而非 interface：
  `defineTool` 的输出 schema 要求 `Record<string, JsonValue>`，只有 type alias
  能吃到隐式索引签名。
