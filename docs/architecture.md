# 架构

本文描述仓库当前结构，依据是当前源码与包清单。设计决策的历史过程见 [归档的设计记录](archive/README.md)。

## 仓库布局

```
dsh-bundle-qbuilder/                 仓库目录名沿用历史；根包名 dsh-site-plugins（private）
├─ package.json                      pnpm 聚合脚本、包校验与 vendored 预设校验入口
├─ pnpm-workspace.yaml               packages: plugins/*；全部依赖版本收敛在 catalog
├─ pnpm-lock.yaml                    单一 lockfile
├─ plugins/
│  └─ quseit-agent/                  dsh-quseit-agent（单包多组件，仓库当前唯一插件包）
├─ tools/client-bundle/              从 deepseek-harness vendor 的客户端构建预设及其校验
├─ scripts/verify-packages.mjs       正式包基线校验
├─ docs/                             现行文档；archive/ 为历史归档
├─ .github/workflows/ci.yml          push / PR 的 check、test、bundle、verify
├─ LICENSE                           MIT（各插件目录各带一份以便随 tarball 分发）
└─ SECURITY.md
```

`lib/`、`*.tgz`、`node_modules/` 不入库；插件构建产物由 `pnpm run bundle` 或 `prepare`/`prepack` 生成。

## dsh-quseit-agent：单包多组件

一个 tarball 三条 patch 行（`cordis.patch.yml`）：

| 行 id | 行 `name` | 宿主入口 | 角色 |
| --- | --- | --- | --- |
| `quseit-skill-store` | `dsh-quseit-agent/store` | `src/store.ts` → `src/store/index.ts` | 组件行：品牌、技能商店、智空间 |
| `quseit-skill-studio` | `dsh-quseit-agent/studio` | `src/studio.ts` → `src/studio/index.ts` | 组件行：技能工作室 |
| `quseit-agent` | `dsh-quseit-agent` | `src/index.ts` | 承载行：唯一浏览器 bundle + 内置技能注册 |

patch 还保留一条 `ui-settings-account` 的 `disabled: false` 覆盖，沿用自早期 `dsh-quseit-store` 补丁。

### 宿主半边

- **品牌 / 商店 / 智空间**：`src/store/index.ts` 用 `ctx.plugin` 挂载 `brand`、`store`、`agentSpace` 三个子 fiber，所以单节故障留在自己的 fiber 内，而整行仍是一个启停开关。商店与智空间通过 `ctx.storageDomain` 持久化状态、`ctx.credentials` 保存凭据引用、`ctx.tools` 注册聊天工具和斜杠命令、`ctx.skills` 暴露技能；路由挂在 `ctx.webServer` 上并要求 `ctx.connection.admit(req)` 准入。
- **技能工作室**：`src/studio/index.ts` 注入 `webServer`、`connection`、`llm`，只在 `/api/skill-studio/chat`、`/api/skill-studio/compile` 两个精确路由提供 SSE；编译二次调用「默认模型」，不单独存模型配置。写入技能后发出 `plugin-manager/changed`（`reason: 'install'`）让技能目录刷新。
- **承载行**：`src/index.ts` 除注册内置 `yao-meta-skill` 到 `ctx.skills`（较低优先级，商店安装的同名技能优先）外没有其它宿主行为。承载行关闭时浏览器界面全部消失、内置技能注册停止，两个组件行的宿主路由继续运行。

### 浏览器半边

`src/client/index.ts` 是唯一客户端入口，构建为 `exports["./client"]` 的 `lib/client.js`。宿主 client-modules 只扫描精确包名行，因此只有承载行贡献浏览器 bundle；subpath 组件行永远是纯宿主行。

客户端注入 `slots`、`locale`、`remote`、`remote.pluginInventory`，用 `remote.pluginInventory.list()` 读取各组件行启用状态，并订阅 `plugin-manager/changed` 事件重新对齐：启用则挂载对应组件 fiber，禁用则销毁。清单读取失败时保守挂载全部组件，只记一次警告。组件 UI 代码在 `src/client/store/` 与 `src/client/studio/`。

### 构建与产物

`tsdown.config.ts` 调用 `tools/client-bundle/tsdown.client.ts` 的 `clientBundle()`，入口为 `src/index.ts`、`src/store.ts`、`src/studio.ts`，预设同时构建 `src/client/index.ts`。产物：

| 产物 | 来源 | 对外入口 |
| --- | --- | --- |
| `lib/index.js` | `src/index.ts` | 承载行 `exports["."]` |
| `lib/store.js` | `src/store.ts` | 组件行 `exports["./store"]` |
| `lib/studio.js` | `src/studio.ts` | 组件行 `exports["./studio"]` |
| `lib/client.js` | `src/client/index.ts` | 浏览器 bundle `exports["./client"]` |
| `lib/meta-skill-*.js` | 宿主入口间共享 chunk | 内部引用，不单独导出 |

构建配置另有两个小插件：图片内联为 data URI（兼容较早的桌面运行时，不依赖 `/plugins/<pkg>/assets/` 路由），以及重写 source map 区域注释中的构建机绝对路径。包内仍签发 `assets/icon.png` 作为插件管理器图标，它与客户端内联的 logo 是同一张图。

### 显示名、locale 与图标

- 每个可切换 specifier 独占 locale 目录：`locale/`、`store/locale/`、`studio/locale/`，内含 `en.json`、`zh.json`，结构为 `{ "meta": { "title", "description" } }`。宿主解析 `<specifier>/locale/en.json` 并同目录读取其它语言；目录内出现非语言 id 的 `.json` 会导致元数据报错。
- 图标：根清单 `"icon": "assets/icon.png"` 供精确包名行使用；组件行靠导出 `./store/icon`、`./studio/icon` 解析到同一文件；另导出 `./icon`。宿主接受 SVG、PNG、JPEG、WebP，单文件不超过 256 KiB。

### 代码与测试

```
plugins/quseit-agent/
├─ src/
│  ├─ index.ts            承载行入口
│  ├─ store.ts            组件行入口（薄 re-export）
│  ├─ studio.ts           组件行入口（薄 re-export）
│  ├─ store/              品牌、商店、智空间宿主实现（brand.ts、store/、agent-space/、skill-pack/）
│  ├─ studio/             工作室宿主实现（chat、compile、model、http、skill-file）
│  ├─ shared/             跨半边共享的覆盖率词表、提示词、内置技能加载
│  ├─ client/             唯一浏览器入口、enablement 胶水、store/studio UI 与 CSS Modules
│  └─ build/regions.ts    构建路径脱敏
├─ skills/yao-meta-skill/ 内置技能与 NOTICE
├─ locale/ store/locale/ studio/locale/
├─ assets/icon.png
├─ test/*.test.mjs        node:test 单测与路由/构建产物测试
├─ e2e/                   真实宿主与 HTTP 行为 e2e（需同步 harness 副本）
├─ brand.yml cordis.patch.yml package.json tsconfig.json tsdown.config.ts
└─ README.md CHANGELOG.md LICENSE
```

e2e 不直接测本仓库构建，详见 [开发指南](development.md#本地验证与-e2e)。

## 共享构建预设（vendored）

`tools/client-bundle/` 不是本仓库原创代码，而是 deepseek-harness 内部客户端构建预设的副本：`tsdown.client.ts` 及其依赖的 `modules/src/assets.ts`、`modules/src/client/manifest.ts`（仅保留所需函数）、`scripts/*`、`web/src/platform.ts`。上游没有把该预设作为公开包发布，所以这里按相对路径整体 vendor。`client-styles.ts` 是本仓库原创模块：它补上 DSH `0.2.2-rc.2` 的模块元信息契约（`meta().stylesheets`）与忽略 `meta` 的旧运行时兜底标签，预设只负责接线。真实基线、已记录的本地上游差异与校验方式见 [开发指南](development.md#vendored-client-构建预设)。

## 相关文档

- [配置参考](configuration.md) · [数据与安全](data-and-security.md) · [开发指南](development.md) · [发布指南](release.md)
- 历史：[单包多组件重组设计（归档）](archive/specs/2026-11-05-dsh-quseit-agent-restructure-design.md)
