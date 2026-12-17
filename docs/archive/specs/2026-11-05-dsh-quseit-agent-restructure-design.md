# dsh-quseit-agent 单包多组件重组设计

> **历史设计记录（归档）**：记录 2026-11-05 单包多组件重组的决策与源码依据，核心结论仍是现行架构的基础；之后新增的图标、元数据与文档布局不在本文范围内。现状摘要见[架构文档](../../architecture.md)，归档索引见[归档说明](../README.md)。

日期:2026-11-05 · 状态:已与用户逐节确认(形态/命名/宿主/客户端胶水/迁移/测试)

## 背景与目标

仓库现状是一个插件一个包(`dsh-quseit-store` 消费侧、`dsh-skill-studio` 设计稿
又规划了独立新包),用户要安装多个 tarball。目标:重组为**单插件包
`dsh-quseit-agent`**,内含多个组件,一次安装一个 tarball,DSH 插件管理界面
(桌面端已见)按组件行启停:

| 组件 | 来源 | 行 id | 显示名(locale) |
| --- | --- | --- | --- |
| quseit-skill-store | 原 quseit-store 整体(brand/store/agentSpace 三节结构不变) | `quseit-skill-store` | Quseit 技能商店 |
| quseit-skill-studio | 开发中,按既有设计稿作为组件落入 | `quseit-skill-studio` | Quseit 技能工作室 |
| 承载行 | 仅携带唯一浏览器 bundle,宿主侧空实现 | `quseit-agent` | Quseit 界面 |

**不在范围内**:store 内部三节再拆行(已确认保持一个开关);studio 功能
设计(见其专属设计稿,仅归属被本设计取代);placeholder 模板(不动)。

## 可行性结论(已读 harness 运行时源码验证)

1. **行级启停是插件管理器原生能力**:管理页每 bundle 展开为行,每行独立开关
   (`ui-plugin-manager/src/client/manager-store.ts:844` `setRowEnabled` →
   `setPluginEnabled(entryId)`),按行 id 写 `disabled` 到 profile patch,
   即时生效。
2. **一个包的 patch 插多行是 stock 模式**:`packages/bundle/base/cordis.patch.yml`
   单包插几十行;同包根路径行与 subpath 行(`@deepseek-ai/dsh-plugin-manager`
   与 `…/tools`)可同时启用。
3. **客户端半边按"包"而非"行"承载**(`packages/client/modules/src/index.ts`):
   - `exactPackageSpecifier`(:929-933):只有精确命名包名的行贡献浏览器
     bundle,subpath 行永远是纯宿主行 → 组件行不会引发重复 client source;
   - sourceKey = `baseUrl\0loaderName`(:992)去重,同名同行合一,无
     "multiple active Loader sources"错误;
   - 一个包只有一个 `exports["./client"]` bundle,boot graph 按包名唯一。
4. **行显示名与行 id 无关**:管理界面按 `row.name`(模块 specifier)解析
   `<specifier>/locale/en.json` 的 `meta.title`/`meta.description`/icon;
   解析出的目录内**所有** `.json` 文件名必须是语言 id(`en`/`zh`),否则报
   "must use a language id as its filename"——故每个 specifier 需独占一个
   locale 目录(`app-boot/src/package-meta.ts:124-145`)
   (`app-boot/src/package-meta.ts:175-199`),subpath 粒度各自独立,缺失回退
   技术名。行 id 本身无前缀要求(stock 行叫 `llm`/`timer`),`dshx-` 只是
   本仓库旧约定。
5. **行不可声明只读**:`ReadOnlyReason` 仅 `'management-required' |
   'unaddressable'`(托管 profile/无法寻址),第三方 bundle 防误关只能靠
   显示名/描述文案。

推论结构:组件行(subpath,宿主半边,独立 fiber/开关/配置)+ 承载行(精确
包名,唯一浏览器 bundle)。组件关→宿主半边消失;承载行关→全部 UI 消失而
宿主功能仍在,文案标明其总开关性质。

## 已确认的决策

| 决策点 | 结论 | 备选与否决理由 |
| --- | --- | --- |
| 结构 | 组件行 + 承载行(多行 patch) | 单行+config 布尔:开关藏进配置表单,且客户端要自建状态 API,胶水更多 |
| 行 id | 干净新名,放弃 `dshx-` 前缀 | 沿用 `dshx-qbuilder` 可保旧 config,但牺牲长期可读性;代价 = 老配置重配一次(站点部署量小) |
| store 组件粒度 | 三节共用一个开关 | 拆细无独立使用场景,列表变长 |
| 包名 | `dsh-quseit-agent` | — |
| 显示名 | 各 subpath `locale/{en,zh}.json` | — |

## 包结构与 exports

```
plugins/quseit-agent/               # 唯一 workspace 包,唯一 tarball
├─ package.json                     # name: dsh-quseit-agent
│   exports: "." / "./store" / "./studio" / "./client"
│            "/locale/*.json" ×3 / "./cordis.patch.yml" / "./package.json"
├─ cordis.patch.yml                 # 三行 insert(下节)
├─ src/
│   ├─ index.ts                     # 承载行宿主入口:空 apply
│   ├─ store/…                      # 现 plugins/quseit-store/src 整体迁入
│   ├─ studio/…                     # studio 设计稿的 host 代码
│   ├─ client/
│   │   ├─ index.ts                 # 唯一 client bundle 入口:enablement 胶水
│   │   ├─ store/…                  # 现商店客户端 UI
│   │   └─ studio/…                 # 工作室客户端 UI
│   └─ shared/                      # 组件间共享,按需才建
```

- `plugins/quseit-store/` 删除;`plugins/placeholder/` 保留。
- 构建:tsdown 入口从 2 个变 4 个(宿主 `.`/`./store`/`./studio` + client),
  沿用 `tools/client-bundle` 预设;`dsh.client.inject` 取组件并集
  (`slots`、`locale` + studio 所需)。
- peerDependencies 取组件并集,版本纪律照旧(catalog 完全同版)。
- 版本从 `0.1.0` 起步(新包,避免与旧包同版本混淆——桌面端有 stale
  同版本 tgz 前科)。

## patch 与行

```yaml
- insert:
    - id: quseit-skill-store
      name: 'dsh-quseit-agent/store'
      config: { brand: {...}, store: {...}, agentSpace: {...} }   # 现 Config 原样
    - id: quseit-skill-studio
      name: 'dsh-quseit-agent/studio'
    - id: quseit-agent
      name: 'dsh-quseit-agent'      # 精确包名 → 唯一 client bundle 承载行
```

- 一行一 fiber:组件崩溃互不牵连;行 config 即组件设置表单(管理页原生)。
- patch 顶部注释照现有风格写明三行职责与承载行总开关性质。
- locale 声明(含行描述,写明承载行"关闭=浏览器界面全灭"):

```
locale/en.json          → { meta: { title: "Quseit UI", description: "浏览器界面总开关…" } }
store/locale/en.json    → { meta: { title: "Quseit Skill Store", … } }
studio/locale/en.json   → { meta: { title: "Quseit Skill Studio", … } }
(+ 各自 zh.json;exports 同路径透出,目录内不得有非语言名文件)
```

## 宿主半边

- `src/index.ts`(承载行):`apply` 为空,Config 为空对象 schema。不注册
  任何服务/路由——它存在的唯一意义是让包名精确寻址、贡献 client bundle。
- `src/store/index.ts`:现 `quseit-store/src/index.ts` 的三节 child-fiber
  挂载(`ctx.plugin(brand/store/agentSpace)`)原样迁入,Config schema 不变,
  `packSkill` 导出保留。
- `src/studio/index.ts`:按 studio 设计稿的宿主路由
  (`POST /api/skill-studio/chat|compile`)与落盘逻辑,`inject` 不变;
  其设计稿"新包 `plugins/skill-studio`"的归属决策由本设计取代,实现时
  同步修订该稿的工程脚手架节。

## 客户端半边(唯一要新写的机制)

单 bundle `src/client/index.ts` 注册所有组件 UI,但按行状态动态挂载:

1. 启动时调插件清单 remote(`plugin-inventory` 的 `list`,条目含行 id +
   `enabled`)得到启用组件集;
2. 订阅 `plugin-manager/changed`(管理器同款事件),变更后重读清单、增量
   reconcile;
3. 每组件一个 client 子插件(`ctx.plugin()` 挂、fiber dispose 卸):
   - store 子插件 = 现品牌占位 + 商店设置分区注册(现
     `src/client/{brand,store}/index.ts` 合并);
   - studio 子插件 = 设计稿的 slots 注册(`main` + `sidebar.panellist`);
4. 承载行关闭 → 整个 client bundle 不进 boot graph,UI 全灭,与宿主一致;
   重开经 boot graph 增量同步恢复。
5. 首次清单读取失败:保守全挂(与现状等价),日志告警,不阻塞启动。

约百行胶水,配单测(清单→启用集映射、变更 reconcile、失败兜底)。

## 迁移

1. 桌面端:卸载 `dsh-quseit-store` → 应用内导入 `dsh-quseit-agent` tarball;
   行 id 变更,旧 `dshx-qbuilder` 行 config 作废,重配一次(预计仅品牌/
   SaaS 端点级配置)。
2. web profile / harness 副本:tarball 同步链路
   (`custom/dsh-bundle-qbuilder`)随包名更新;e2e 脚本随迁移改路径。
3. 根 README:插件表删 quseit-store 行、加 quseit-agent 行,补迁移说明
   (对齐上次 qbuilder→quseit-store 迁移文档风格)。

## 测试

- **单测**(`node --test`):
  - 现有 store 单测随目录迁移,断言不变;
  - enablement 胶水:清单→启用集映射、changed 事件 reconcile、首次读取
    失败兜底;
  - patch 快照:三行 id/name/config 结构;
  - exports 完整性:四个入口产物存在、locale 文件可达。
- **e2e**(真实 `dsh web`):
  - 管理界面三行可见、行显示名正确;
  - 关 `quseit-skill-studio` 行:宿主路由 404、studio UI 消失,store 不受影响;
  - 关 `quseit-agent` 承载行:全部 UI 消失;重开恢复;
  - 商店安装/购买/发布主流程回归。

## 风险与实现首日探针

| 项 | 级别 | 探针 |
| --- | --- | --- |
| `plugin-inventory` remote 客户端调用面与 `plugin-manager/changed` 事件载荷 | 中 | 挂最小插件打印 `ctx.remote` 面(同 studio 稿 prepareCall 探针模式) |
| 客户端子 fiber 动态卸载后 slot 注销是否干净(无残留 DOM/样式) | 低 | 手动切换开关验证 |
| tsdown 四入口对 `tools/client-bundle` 预设的适配 | 低 | 首日构建验证 |

## 参考

- 行级启停:`deepseek-harness/packages/client/ui-plugin-manager/src/client/manager-store.ts:844`
- 行清单组装:`deepseek-harness/packages/boot/plugin-manager/src/index.ts:1072-1100`
- subpath 行不承载 client:`deepseek-harness/packages/client/modules/src/index.ts:889-933`
- sourceKey 去重:`deepseek-harness/packages/client/modules/src/index.ts:992-994`
- 行显示名解析:`deepseek-harness/packages/boot/app-boot/src/package-meta.ts:175-199`
- stock 多行先例:`deepseek-harness/packages/bundle/base/cordis.patch.yml`
- studio 组件设计:`docs/superpowers/specs/2026-11-05-dsh-skill-studio-design.md`(归属节实现时修订)
- 迁移先例:根 README"从单插件仓库迁移"节
