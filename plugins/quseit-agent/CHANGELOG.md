# Changelog

本文件记录 `dsh-quseit-agent` 的版本变更，版本号与 `plugins/quseit-agent/package.json` 一致。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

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
