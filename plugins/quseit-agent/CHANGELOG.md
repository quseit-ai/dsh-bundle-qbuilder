# Changelog

本文件记录 `dsh-quseit-agent` 的版本变更，版本号与 `plugins/quseit-agent/package.json` 一致。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [0.2.24] - 2026-12-29

### Fixed

- 修复官方托管技能商店标题栏的「智空间」按钮文字折行：按钮不再被压缩，文案保持单行显示。

## [0.2.23] - 2026-12-29

### Fixed

- 修复切换到「私有部署」后技能/插件安装按钮置灰不可用的问题：SkillHub 列表返回数字 `id`，客户端只接受字符串导致 `id` 为空；现在数字与字符串 id 均转成文本，私有部署行也不再强制要求 `version`（SkillHub 仅按 id 下载），宿主安装路由同样允许私有部署省略版本。
- 修复私有部署（SkillHub）归档安装失败：解压时跳过显式目录条目（如 `agents/`）而不是写成文件（否则后续 `mkdir` 报 `EEXIST`）；技能与插件归档若带单个顶层目录（如 `<slug>/SKILL.md`）会自动定位其根目录（`resolveSkillRoot` / `findPackageRoot`）；新增 `test/archive-extract.test.mjs` 覆盖嵌套归档与目录条目。

## [0.2.22] - 2026-12-29

### Added

- 技能/插件的安装与卸载增加 Loading 动画：操作中的行按钮与列表顶部「处理中…」提示显示旋转加载图标，并遵循 `prefers-reduced-motion`。

## [0.2.21] - 2026-12-29

### Fixed

- 修复技能商店安装技能失败时没有可见反馈的问题：安装/卸载的进行中、成功与失败提示移到列表顶部（操作中显示「处理中…」），不会再落在长列表底部而看不到；宿主未知错误现在返回具体原因（`The skill store failed: …`）。
- 修复官方托管大体积技能下载失败的问题：归档下载/上传超时不再受 `store.timeoutMs`（默认 15 秒）限制，至少使用 5 分钟；传输失败信息附带底层原因（如超时、连接/DNS/TLS 错误码）；私有部署（SkillHub）的下载与上传同样应用该超时下限。

## [0.2.20] - 2026-12-28

### Added

- 侧栏导航在「技能工作室」下方新增「技能商店」入口（主面板 key 为 `skill-store`，面板顺序 20）；点击后以主面板方式打开技能商店页面（与设置页共用同一商店界面与注入操作），设置页的「技能商店」分区继续保留。

### Changed

- 英文界面商店导航标签由 `Q Hub` 改为 `Skill Store`。
- 中文界面「Q智空间」入口名称改为「智空间」（按钮文案与提示同步改为「智空间」「在浏览器中打开智空间。」）。

## [0.2.19] - 2026-12-28

### Changed

- 插件不再替换 DeepSeek Harness 侧栏左上角的 Logo 与标题：移除客户端 `sidebar.brand.mark` / `sidebar.brand.name` 槽位占用（删除 `src/client/store/brand/` 与未使用的 `src/client/assets/logo-qbuilder.png`），并停止向页面注入 `__DSHX_BRAND__`；`brand.yml` 的 `product.name` / `product.replace_logo` 仅为兼容保留、不再影响界面，品牌快照继续通过 `dshxBrand` 服务提供 `auth` / AgentSpace 配置。同步更新配置文档与 e2e 检查。

## [0.2.18] - 2026-12-28

### Changed

- 插件管理器展示名称与描述更新：承载行名称由「Quseit Agent」改为「QUSEIT 技能中心」，描述改为「QUSEIT 技能中心插件是一套完整的技能套件，由 QUSEIT 技能商店与技能工作室组成，帮助你便捷地构建和发布自己的技能与插件，支持发布至官方托管或私有部署的技能商店。技能工作室用法及技能商店使用方法，请访问 https://www.quseit.cn 查看。」；组件标题与描述中的 `Quseit` 统一为大写 `QUSEIT`（英文界面为 `QUSEIT Skill Center` / `QUSEIT Skill Store` / `QUSEIT Skill Studio`）。
- 设置→技能商店页面的标题由「QUSEIT 技能中心」改为「QUSEIT 技能商店」（英文界面为 `QUSEIT Skill Store`）；页面说明文案改为「浏览组织技能/插件库，可在列表中直接安装或卸载技能/插件。如需官方托管或私有部署，请访问 https://www.quseit.cn。」。
- 技能工作室内容区标题由「技能工作室」改为「QUSEIT 技能工作室」（英文界面为 `QUSEIT Skill Studio`），侧栏导航名称保持「技能工作室」；说明文案改为「描述你想创建的技能，认知编译器会追问几个关键问题，随后将 SKILL.md 写入你的技能库。使用详情请访问 https://www.quseit.cn。」。
- 隐藏插件 Tab 下的「发布本地插件」组件（`localPluginPublish` 能力关闭）；本地插件改由对话中的 `/quseit-plugin-publish-to-hub` 命令或 `publish_plugin_to_store` 工具触发发布（既有能力，路由保留）。
- 商店设置页中文导航标签由「Q智汇」改为「技能商店」。
- 商店后端展示名称调整：`quseit` 显示为「官方托管」，`skillhub` 显示为「私有部署」（英文界面为 `Official hosted` / `Private deployment`）。
- 选择「私有部署」时弹出私有部署地址输入框，提示文案为「请填写私有部署的 QUSEIT 技能商店 API 地址（需以 http:// 或 https:// 开头）。你可使用管理员账号登录私有部署的技能商店，在系统设置中查看该地址。」，必须填写以 `http://` 或 `https://` 开头的地址，非空且校验通过后才切换后端并保存；私有部署模式下设置页展示当前地址并提供「修改地址」。
- `POST /api/skills/backend` 支持可选 `apiBaseUrl`（非空且为 http(s) URL 才接受），并在响应中返回当前生效地址、默认地址、是否覆盖以及两个后端的地址快照，供设置页回显；新增 `test/backend-address.test.mjs` 覆盖私有部署地址校验。

## [0.2.17] - 2026-12-28

### Changed

- 兼容 DSH `0.4.0-rc.1`：`engines.dsh` 与全部 `@deepseek-ai/dsh-*` peer 区间放宽为 `>=0.2.1-rc.1 <0.5.0-0`；开发 catalog 对齐目标运行时（`@deepseek-ai/dsh-*` `^0.4.0-rc.1`、`@deepseek-ai/cordis` `4.3.0`、`@deepseek-ai/schemastery` `3.21.0`、`zod` `4.6.6`、`react`/`react-dom` `^19.3.1`、`@types/react` `~19.3.4`）。
- 按 DSH `0.4.0` 升级指南迁移：客户端 `inject` 关联服务键由 `remote.pluginInventory` 改为 `remote:pluginInventory`（`src/client/index.ts`）；`MessageSourceMap` 类型增强由 `@deepseek-ai/dsh-llm` 迁至 `@deepseek-ai/dsh-llm/types`（`src/studio/chat.ts`）。0.3 的 `peer` 路由准入、0.4 的 `EventOptions`/`std:timer` 规则与客户端 `meta().stylesheets` 样式契约均逐项核对，本插件未使用 `timer`、`agentLoop`、workspace 等迁移点。
- 核对 DSH `0.4.0-rc.1` 源码与类型：`dsh-package-manifest`、`dsh-client-ui-slots`、存储域等 0.4 类型下 `pnpm run check` 与 212 项测试通过；客户端产物保持 `meta().stylesheets`（7 个描述符）与自更新兜底样式标签。

## [0.2.16] - 2026-12-27

### Fixed

- 修复在 DSH `0.3.0-rc.4` 桌面端安装或更新插件后客户端样式丢失的问题。根因：DSH `0.2.2-rc.2`（`client-module-metadata`）把样式安装从模块 factory 移交给 renderer，Modules 不再删除旧预设注入的 `<style data-plugin>`；本包的注入器按 `data-plugin-css` 幂等且从不更新已有标签，热替换后页面保留上一版 CSS 文本，一旦两次构建的 CSS Modules 类名哈希不同（哈希取自构建机上的绝对路径）或 CSS 有增删，新类名与新规则即失配。客户端 bundle 现在按 DSH 契约通过 `meta().stylesheets` 发布样式（renderer 负责安装、更新与移除，并支持 `__unstable_enable_client_isolation: style`），同时保留会自我更新的兜底标签供忽略 `meta` 的旧运行时使用，`meta()` 被调用时兜底标签即退场。`engines.dsh` 区间不变（`>=0.2.1-rc.1 <0.4.0-0`）。新增 `test/client-styles.test.mjs` 覆盖样式描述符、兜底标签更新与清理。

## [0.2.15] - 2026-12-27

### Added

- 商店支持 Quseit 与 SkillHub 双后端（默认 `quseit`，可在设置页运行时切换）。新增独立 `store.skillHubBaseUrl`、SkillHub Cookie 会话、后端能力标记（免费/无 AgentSpace/无独立提审）及对应网络设置。
- 插件商店：新增 DSH (`dsh.bundle` / `plugin.json`) 与 QBUILDER (`extension.json` / 扩展形态 `manifest.json`) 的识别、确定性打包、密钥扫描与安全解压；支持从当前后端安装/卸载插件，DSH 经 `pluginManager`、QBUILDER 经可选 `qbuilderExtensionInstaller` 适配器；新增 `store.pluginDir` 缓存目录、`plugins` 存储表与 v2（兼容 v1）存储域。
- 本地插件发布：新增 `/api/skills/plugin-preview`、`plugin-publish`、`plugins`、`plugin-install`、`plugin-uninstall` 路由，设置页插件 Tab 的预览/发布区，对话工具 `plugin_market`、`publish_plugin_to_store`，以及 `/quseit-plugin-publish-to-hub <dir> [--category=<key>] [--yes]` 命令。
- 新增插件打包/安装、SkillHub 后端、插件工具与命令的单元测试。

### Changed

- 技能商店设置页支持后端选择、技能/插件 Tab、插件类型显示与插件安装状态；SkillHub 模式下隐藏购买、AgentSpace、记住密码等不适用能力，注册链接按后端生成。
- Quseit 上传客户端支持在 upload commit 中携带 `plugin_type`。
- 商店网络设置、注册链接、数据与安全文档同步双后端、插件缓存与 SkillHub 会话说明。

## [0.2.14] - 2026-12-17

### Fixed

- 修复在 DSH `0.3.0-rc.2` 桌面端打开技能商店设置时显示 `The store request failed (400).` 的问题。根因：0.3 的 WebServer 已对 exact 路由完成鉴权并把已准入的 `peer` 作为第三个参数传给处理器，插件路由若再调用旧版 `ctx.connection.admit(req)` 会抛 `cannot get property "connection.authentication" without inject`，被 0.3 WebServer 捕获为空响应 HTTP 400。新增 `src/shared/route-admission.ts`：收到宿主传入的 `peer` 时直接处理请求，仅在 0.2.x 未提供 `peer` 时沿用旧 `admit(req)` 路径；应用于技能商店、AgentSpace 与技能工作室的全部 exact 路由。两代行为的回归测试见 `test/route-admission.test.mjs`。
- `engines.dsh` 与全部 `@deepseek-ai/dsh-*` peer 区间调整为 `>=0.2.1-rc.1 <0.4.0-0`，显式纳入 DSH `0.3.0-rc.2`，并排除下一主版本预发布。

## [0.2.13] - 2026-12-17

### Added

- 包清单补齐正式包元数据：`engines.dsh`、`engines.node`、`repository` / `homepage` / `bugs`、`author`、`keywords`。
- `icon` 与 `./icon`、`./store/icon`、`./studio/icon` 导出，三行在插件管理器里都有站点图标。
- 包内 `LICENSE`、`CHANGELOG.md`，并在发布文件列表中显式包含。
- 第三方许可合规：新增包级 `THIRD_PARTY_NOTICES.md` 与 `licenses/`（`fflate`、`js-yaml`、`zod` 随包许可副本）；内置 `yao-meta-skill` 随附上游 MIT `LICENSE` 并更新 `NOTICE.md`。这些文件随 tarball 分发。
- 新增英文插件 [README.en.md](README.en.md) 与仓库英文入口。
- 仓库级文档分层（配置、数据与安全、开发、发布），历史设计稿迁入 `docs/archive/`；新增包清单校验、vendored 预设校验与 CI、Tag 触发的 Release 工作流及贡献/行为准则/安全/Issue 模板等社区健康文件。

### Changed

- 包描述改为覆盖品牌、技能商店、智空间与技能工作室；运行时行为与导出入口不变。
- 同步 catalog 的补丁/小版本更新：`fflate` 0.8.4、`js-yaml` 4.3.3（运行时依赖），`@types/node` 22.20.8、`tsdown` 0.23.10（开发工具）；第三方声明同步到实际解析版本。

## [0.2.12] - 2026-12-04

### Added

- 技能商店网络设置：登录弹窗的设置入口可查看生效的平台地址并保存运行时 `apiBaseUrl` 覆盖；AgentSpace 在有商店行时复用同一平台客户端。
- 可选的「记住账号和密码」：登录成功后保存，下次打开预填；取消勾选、清除或切换平台地址时清除。密码保存在宿主凭据库。

### Changed

- 切换平台地址时清除上一地址的账号会话与已记住凭据，避免把令牌带给另一个平台。
- 注册链接改由生效的平台地址加 `?redirect=register` 生成，不再使用 `brand.yml` 的 `skills_store_home_url`。

### Fixed

- 同一路径的多种 HTTP 方法只注册一次商店路由，避免 Web 服务器因重复 `(kind, path)` 拒绝整行挂载。

## [0.2.8] - 2026-11-09

### Changed

- 技能商店界面文案更名为 QUSEIT Skill Center。

## [0.2.7] - 2026-11-06

### Added

- 内置 vendored `yao-meta-skill` v1.1.0（MIT，见 `skills/yao-meta-skill/NOTICE.md`）：承载行以较低优先级注册到宿主技能表，商店安装同名技能时以用户版本为准。
- 编译提示词内联该方法论的 6 篇撰写指导文档。

## [0.2.5] - 2026-11-05

### Fixed

- `brand.yml` 改为从构建后的 `lib` 入口向上解析包根，修复安装形态下品牌默认值静默回落的问题。

## [0.2.4] - 2026-11-05

### Fixed

- `SKILL.md` 以文件级写入，避免 Windows 上整目录重命名被占用时失败。

## [0.2.3] - 2026-11-05

### Changed

- 承载行显示名改为 Quseit Agent。

## [0.2.2] - 2026-11-05

### Changed

- 编译进度与结果在聊天内联展示。

## [0.2.1] - 2026-11-05

### Fixed

- 工作室面板改用宿主主题 token 适配明暗主题。

## [0.2.0] - 2026-11-05

### Added

- 技能工作室组件完整落地：对话式认知编译器、覆盖率跟踪、默认模型二次编译生成 `SKILL.md`、SSE 阶段事件与结果、原子写入及端到端测试。
- 继续完善对话状态清空、空回复与写入失败提示等交互细节。

## [0.1.1] - 2026-11-05

### Fixed

- 每个可切换 specifier 独占 locale 目录，目录内只使用语言 id 文件名，修复插件管理器的行显示名解析。

## [0.1.0] - 2026-11-05

### Added

- 首个 `dsh-quseit-agent`：单包多组件形态，一条 patch 三行（`quseit-skill-store`、`quseit-skill-studio` 组件行 + `quseit-agent` 承载行），四个构建入口（三个宿主入口 + 一个浏览器 bundle）；浏览器半边按插件管理器行状态挂载。

---

更早的 `dsh-bundle-qbuilder` / `dsh-quseit-store` 到当前包名的迁移说明见仓库 `docs/migrations.md`。仓库 git 历史未保留 `0.2.6` 与 `0.2.9`–`0.2.11` 的独立版本提交，本文件不单列这些版本。
