# dsh Web 界面改造可行方案（参照 qagent-webui）

> **历史设计稿（已过时，归档）**：本文是 2026-10-20 的早期改造方案，其中的自建登录墙、多客户端包、`dshx-*` 命名与部分方案后来已被移除或取代（文末保留了部分历史说明）。仅作历史追溯，请勿据此开发或部署。现状见[架构文档](../../architecture.md)与[归档说明](../README.md)。

> 状态：**2026-10-20 修订（首阶段重排）**。首阶段只做三件事：① 用自建 Cordis 用户系统替换 DeepSeek 登录/账号面；② 接入 qagent 的技能商店 SaaS 发布；③ 接入智空间（AgentSpace）的 SSO 入口与技能推送。首阶段不含 passkey。
> 架构红线：所有新增能力以「自有 bundle + 独立插件包 + profile/home patch」集成，**不修改上游源码**；上游更新可无痛合并。
> 参照物：`C:\WORK\Q-PGPT\qagent\qagent-webui`（Hermes Web UI 的 MIT 协议 fork，下称 QAgent WebUI）。
> 上游仓库：`https://github.com/deepseek-ai/deepseek-harness`，当前开发分支 `qagent`。

---

## 1. 首阶段结论

| 子系统 | 结论 | 新增宿主服务 | 新增客户端包 | 上游源码改动 |
|---|---|---|---|---|
| 用户系统（登录/账号） | 可行；qagent 实际是**单实例全局密码**，不是多用户系统 | `auth` | `ui-auth` | 0（可能仅 1 个签名 cookie helper 导出） |
| 技能商店 SaaS 发布 | 可行；沿用 qagent 的 upload/version/review 契约 | `skillStore` | `ui-skill-store` | 0 |
| 智空间（AgentSpace） | 可行但契约很窄；v1 做 SSO 入口 + 技能推送 | `agentSpace` | `ui-agent-space` | 0 |

三条关键事实：

1. **DeepSeek 登录在 dsh 里本来就是可选的。** 默认模型走 `deepseek-official` + `DEEPSEEK_API_KEY`；未登录时只是 `deepseek-account` 路由不显示模型。移掉 DS 登录不影响聊天、工具、模型选择。
2. **qagent 的“用户系统”没有多用户归属。** `api/users.py` 是死代码；认证是全局密码 + 服务端会话 + passkey + SaaS 代理，所有登录者共享同一份会话/设置/技能。真正的多用户隔离（C 档）qagent 也没有实现。
3. **dsh 的扩展机制足以做到零上游改动。** 组合层支持按 `id` 禁用/覆盖/插入，客户端插件在运行时被扫描加载；自定义 bundle 通过 profile patch 挂载即可。

首阶段按 **B 档**落地：单密码 + 服务端会话 + 访客壳 + SaaS 登录代理；不做 passkey；登录后仍映射为 `owner` principal，**不做按用户的数据隔离**。

---

## 2. 范围、假设与非目标

### 2.1 本期范围

- 自建登录/登出/改密/找回入口，支持本地密码、访客模式、SaaS 账号代理（不做 passkey）。
- 下线 DeepSeek 登录/账号 UI（保留后端包，避免硬依赖断裂）。
- 技能商店：本地技能打包 → 预览 → 上传 → 创建/追加版本 → 提交审核 → 读回状态；组织库浏览/安装/购买。
- 智空间：SSO 入口（60 秒一次性 ticket）+ 将本地技能推送到用户私有库。
- 三者全部以 Cordis 服务 + 类型化 Remote + 独立客户端包实现。

### 2.2 假设

- SaaS 后端确定沿用 `https://api.quseit.cn`，默认组织码 `QUSEIT66`；基地址、组织码、开关由 `brand.yml` 运行时配置驱动，字段对齐 qagent 的 `auth.api_base_url` / `auth.org_code` / `auth.aas_platform` / `skills_store_home_url`。
- 技能商店后端沿用 qagent 已实现的契约（见 §5.1）；若目标后端不同，只需替换 `skillStore` 服务内的适配层。
- 部署形态：**始终要求登录**（含本机与桌面）；启动令牌不再免登录，只作为打开应用的 URL；首次登录后会话持久化，后续启动自动恢复。

### 2.3 非目标（本期明确不做）

- 本地多用户账号、角色/邀请、按用户的数据归属隔离（C 档，XL 规模）。
- 移植 qagent 的模型配置后端（`config.py`/`providers.py` 约 13k 行）；dsh 的 `llm-pi-ai` + `ui-settings-models` 已覆盖等价能力。
- Kanban、消息渠道、工作流设计器、Git 面板。
- 会话管理增强（标签/分组/置顶/归档/未读/血统）。

---

## 3. 总体架构：Cordis 插件化集成（零上游改动）

### 3.1 组合机制

补丁按以下顺序生效，后者按 `id` 覆盖前者（last write wins）：

```
bundle 的 dsh.bundle.patch
  → $DSH_HOME/profiles/<name>/cordis.patch.yml
  → $DSH_HOME/cordis.patch.yml
  → 启动参数 --patch（可重复）
```

语义要点：

- 补丁按 `id` 定位；`insert` 可新增行；后续补丁可再覆盖前面插入的行。
- `disabled: true` 可停用内置插件；`name` 只是断言，不能改名；`config` 是**整体替换**，不是深合并。
- 替换实现的标准姿势：停用原行 + 以新 `id` 插入自己的行。
- 客户端 UI 用 slot `priority` 遮蔽内置组件，不改原组件。

### 3.2 自定义包布局

`packages/custom/`（`packages/*/*` 已被 pnpm workspace 覆盖，不需要改 `pnpm-workspace.yaml`）：

```
packages/custom/
  dsh-bundle-custom/            # 只含 dsh.bundle.patch + 依赖清单
  dsh-plugin-auth/              # 宿主：会话、密码、登录路由
  dsh-client-ui-auth/           # 浏览器：登录页、账号菜单、访客提示
  dsh-plugin-skill-store/       # 宿主：打包、上传、版本、审核、安装
  dsh-client-ui-skill-store/    # 浏览器：商店面板、发布对话框
  dsh-plugin-agent-space/       # 宿主：SSO ticket、push-local
  dsh-client-ui-agent-space/    # 浏览器：智空间入口
  dsh-plugin-brand/             # brand.yml 读取 + index 首帧注入
```

客户端包要求：声明 `dsh.client`（`platform: 'web'`）、`exports["./client"]`、预编译 `lib/client.js`。宿主包按需声明 `exports["./typert"]` / `./remote`。

### 3.3 注册方式（关键：不改上游文件）

- 自有 bundle 声明 `dsh.bundle.patch`，在其中 `insert` 上述宿主行和客户端行。
- 通过 `dsh plugin --profile <p> add ./packages/custom/dsh-bundle-custom` 或插件管理器安装；客户端插件由 `ClientModuleRegistry` 运行时扫描，**不需要改 `tsconfig.client.json`、`web-app/cordis.patch.yml`、`web-app/package.json`**，也不需要重建 Vite shell。
- `packages/custom/*` 虽在 workspace 内，但不注册进根 tsconfig 聚合；每个包自带 `tsconfig.json` + `tsdown.config.ts` 独立构建，避免修改 `tsconfig.host.json` / `tsconfig.client.json`。
- 注意：共享 tsdown 预设未发布，自定义客户端包需自带一份等价的 `tsdown.config.ts`。

### 3.4 需要触碰上游的例外（尽量为零）

- 登录态复用现有 `dsh-auth-*` 签名 cookie。`packages/client/connection/src/browser-auth.ts` 只增加导出：`issueSessionCookie`（登录成功时签发同款 authority cookie）与 `authorizeIndex`（把带 `?token=` 的根请求交回 Connection 处理，供桌面壳做启动交换），**不改 `admit` 逻辑**。
- 始终要求登录需要一个“启动令牌不再免登录”的开关：`tokenLogin`（缺省 `true`）。Web profile 的 `connection` 行设 `false`；桌面 overlay 保留缺省，因为壳必须先用启动令牌拿到 authority cookie 才能转发请求，登录由墙页面承担。
- 桌面适配触碰了 shell 本体（`apps/desktop/src/main.ts`、`web-document.ts`）：`dsh-app:` 方案没有 Chromium cookie jar，只有壳自持 `HostCookies` 才能让墙签发的 cookie 跨请求存活；相对 `rpc-host.ts` 这类热点，这两个文件改动面小、语义内聚，是可控的第二类例外（§4.6）。
- 不新增 `PrincipalMap` 类型、不改 `rpc-host.ts`、不改 `gateway`：v1 登录后仍映射为 `owner`。
- 若后续需要服务端逐会话吊销，再评估在 `admit` 前增加一个鉴权钩子；本期不做。

### 3.5 上游冲突控制

上游极其活跃（2026 年至今 22,395 次提交，最近 90 天 18,853 次），热点文件改动次数：

| 文件 | 2026 年提交数 |
|---|---:|
| `packages/bundle/web-app/cordis.patch.yml` | 234 |
| `packages/bundle/base/cordis.patch.yml` | 103 |
| `packages/client/connection/src/index.ts` | 59 |
| `packages/client/ui-settings-account/src/client/index.ts` | 45 |
| `packages/client/connection/src/rpc-host.ts` | 23 |
| `packages/typert/protocol/src/types.ts` | 19 |

规则：

1. **不删包、不改组合文件、不重命名上游行。** 停用一律写在自己的 patch 里。
2. 所有定制集中在 `packages/custom/`；上游文件只在 §3.4 的例外处改动，并单独成一个提交。
3. 同步节奏：至少每周 `git rebase upstream/master`；以 release tag 为基线；CI 每天跑一次 rebase 预检。
4. 只依赖公开缝（`ctx.*` 服务、slot、Remote 协议），不深层 import 上游内部模块，避免“无文本冲突但语义破坏”。
5. 升级后跑上游门禁：i18n、快照、product isolation、`verify-product-use`。

### 3.6 DeepSeek 登录/账号的下线方式

- 保留 `deepseek-account` / `deepseek-account-platform` / `llm-deepseek-account` 挂载（未登录时无副作用）。
- 自有 patch 中 `disabled: true` 停用 `ui-settings-account` 客户端行；用 `ui-auth` 的账号菜单占据相同 slot。
- **不要移除** `account-controller` 和 `product-analytics` 对 `deepseekAccount` 的硬注入：`product-analytics` 是 `static inject`，服务缺失会导致插件无法激活。
- 模型引导改走 `ui-settings-models` 的 API-key 路径（`credentialOnboarding` 已存在）。
- 失去：余额/充值/账单、Platform 资料页、桌面内嵌 Platform 页、账号令牌版的 DeepSeek Search/Fetch 免 key 路径（配置 `DEEPSEEK_API_KEY` 后仍可用）。

---

## 4. 用户系统（登录/账号）

### 4.1 dsh 现状

- 启动令牌 → `303` → HMAC 签名、authority 绑定的 `dsh-auth-<sha256(authority)>` cookie（`HttpOnly`、`SameSite=Strict`、默认 30 天）。
- `/api` 与 `/api/remote.mux` 统一经 `connection.admit`；有效 cookie → `{kind:'owner'}`。
- 没有服务端会话表、没有登出、没有 CSRF token、没有 Authorization header。
- 上游已在 `remote-access` 引入 RBAC 与非 owner principal 策略（提交 `d7bd68ee7a`），未来可自然扩展。

### 4.2 qagent 语义取舍

| qagent 能力 | 决策 | 说明 |
|---|---|---|
| 全局密码（PBKDF2-HMAC-SHA256，600k 迭代） | ✅ 移植（兜底） | 单实例单密码；仅在未启用平台登录时作为唯一身份 |
| 平台账号邮箱 + 密码（`/api/v1/auth/login`） | ✅ 移植（主路径） | 墙表单直接调平台；同一次登录既建墙会话又写入商店账号（§12） |
| 服务端会话表（默认 30 天，绝对过期） | ✅ 移植 | 用 `storage` domain 持久化 |
| HMAC 签名会话 cookie | ✅ 适配 | 复用 dsh 现有 cookie，减少 `admit` 改动 |
| CSRF token | ✅ 移植 | 用于新登录/改密等表单 POST |
| IP 限流（5 次/60 秒） | ✅ 移植 | 持久化失败计数 |
| passkey / WebAuthn | ❌ 本期不做 | 首阶段只做密码 + SaaS 登录；passkey 顺延 |
| 访客壳（公开 shell + 登录遮罩） | ✅ 改为宿主渲染 | exact `/` 未认证由宿主直接输出登录页，已认证才返回 SPA |
| SaaS 邮箱密码代理 + membership | ✅ 适配 | 通过 `brand.yml auth.*` 配置 |
| `api/users.py` 本地多用户 | ❌ 不移植 | 死代码，无路由引用 |
| 明文 remembered-login | ❌ 不移植 | 服务端/localStorage 存密码，不可接受 |
| 安装级共享 passkey | ❌ 不照搬 | 后续需绑定账号 |
| `/api/admin/reload` 无管理员校验 | ❌ 不照搬 | 新服务不做无鉴权管理端点 |

### 4.3 宿主服务与路由

`custom/dshx-plugin-auth`。路线 B 之后不再使用 Typert Remote，一律 `ctx.webServer.register` 显式路由（exact 路由优先于 `/api` 前缀）：

- `GET /`：未认证 → 宿主直接渲染登录页（平台模式：邮箱 + 密码；兜底模式：单密码或首次设置）；已认证 → `readResource('/index.html', peer)` 返回 SPA（含品牌注入）。
- `GET /api/auth/status`：`{authenticated, email, needsSetup, csrf, third_party_auth_enabled, password_auth_enabled}`。
- `POST /api/auth/setup|login|logout|password|sessions/revoke`、`GET /api/auth/sessions`：写操作均校验会话绑定 CSRF。
- 平台模式判定：`brand.yml` 的 `auth.enabled: true` **且**宿主存在 `dshxSaasAccount` 服务；否则回落本地单密码（防止配置失误把人锁在门外）。平台模式下 `setup`/`password` 返回 409 `platform_auth`。
- 登录成功：`connection.issueSessionCookie` 签发 `dsh-auth-*` 权威 cookie，本插件另发 `dshx-session`；平台模式同时调用 `dshxSaasAccount.login()` 写入商店账号（同一次登录覆盖墙与商店），登录被拒则不建任何会话。
- `status` 每次调用 `dshxSaasAccount.verify()`：平台令牌已无法续期时吊销墙会话并回报未登录，浏览器回到登录页。
- 登出：吊销会话 + 清 cookie + `dshxSaasAccount.logout()`（清平台账号）。v1 不保证已被窃取 cookie 的服务端吊销（除非后续加 `admit` 钩子）。
- 数据（`ctx.storageDomain`，domain `auth` v1）：
  - `sessions`：token hash、创建/过期时间、UA/IP 摘要、吊销标记
  - `attempts`：IP → 失败时间戳
  - 不存明文密码；密码以 PBKDF2 哈希 + 安装级 salt 存储
- 安全：CSRF token 绑定会话；错误信息净化；登录/找回分别限流；所有 secret 只进 `ctx.credentials`。

### 4.4 登录页与访客壳（始终要求登录）

`frontend-static` 占用唯一 fallback 席位，并在渲染 index 前调用 `connection.authorizeIndex`。零上游改动的做法：

1. 自有插件注册 **exact `/`** 路由——exact 表优先于 fallback。未认证请求由宿主直接输出登录页（en/zh 跟随 `Accept-Language`），不加载 SPA、不暴露插件 roster。
2. 已认证时经 `readResource('/index.html', peer)` 返回 SPA，`webserver/index-inject` 照常注入品牌快照。
3. `/api/*` 仍由 `connection.admit` 拦截；未登录只有登录页本身可用，拿不到任何数据。
4. **始终登录**需要同时关闭“启动令牌换 cookie”的免登录路径（§3.4 的 `tokenLogin: false`），否则带 `?token=` 的启动 URL 会绕过登录。桌面 overlay 例外地保留该开关——壳必须先用启动令牌取到 authority cookie 才能转发请求，登录随后由墙页面完成。
5. 若未来 SPA 使用深链接路由，需为对应路径补 exact 路由或改为替换 `frontend-static`。

与 qagent 的形态一致：公开面只有登录页本身，数据面全部要求登录。

### 4.5 Principal 与后续多用户

- v1：认证成功 = `owner`；单实例内所有登录者共享数据。这是 B 档的明确语义。
- v2（若要做真实多用户）：声明合并 `PrincipalMap` 增加 `{kind:'user', userId}`；在 `HostConnectionService.admit` 解析会话 → principal；用 `remoteAccess.registerPolicy` 过滤 `session`/`workspace`/`global` 资源。届时才需要改 `rpc-host.ts`，且与上游 RBAC 方向一致，可优先上游化。
- 即使做多用户，模型凭据、技能目录、设置也必须按用户隔离，不能复制 qagent “按 profile 而非按用户”的缺陷。

### 4.6 桌面端

- 桌面复用同一 Host 构建与同一 bundle，登录墙保持挂载（bundle 的 `connection` 行按 profile 根目录识别桌面端并保留启动令牌交换，见 2026-11-02 小节）：`brand.yml auth.enabled: true` 时是平台邮箱 + 密码，否则是本地单密码；桌面端在没有 `brand.yml` 时也默认平台账号。
- 启动链保留启动令牌交换：`dsh-app:` 没有 Chromium cookie jar，壳必须先用 launch URL 换到 authority cookie 才能向 Host 转发任何请求；用户可见的登录由墙页面承担。
- 壳自持 cookie jar（`HostCookies`，`apps/desktop/src/web-document.ts`）：`set-cookie` 仍不交给渲染进程，但壳吸收后随每个请求转发，并按用户 profile 持久化——平台的 refresh cookie 与 `dshx-session` 都能续上，重启无需重新登录。
- 过期后 `probeHostAuthentication` 判定未认证：`/` 交回 Host 渲染登录页，壳也不弹自带的欢迎窗口，登录页是唯一入口。
- Platform 账号相关代码保留但不展示；`platform-session` 发布器形同空转。

### 4.7 验收与规模

- 未登录：只得到宿主渲染的登录页，`/api` 返回 401；登录后自动恢复。
- 平台模式（`auth.enabled: true`）：登录页要邮箱 + 密码，`status` 带 `email`；一次登录后商店同样可用；平台令牌失效时自动回到登录页。
- 本机与桌面同样要求登录；启动 URL 中的 token 不再免登录。
- 密码错误 5 次/60 秒被限流；登出后 cookie 失效。
- 改密后旧会话按策略失效。
- 所有文案进 en+zh 类型化字典；无字面文案；快照更新。
- **规模：M–L**（宿主 ~1,200–1,600 行 TS + 客户端 ~900–1,200 行 TSX + 测试）。

---

## 5. 技能商店 SaaS 发布

### 5.1 qagent 契约（移植基准）

发布链路：

1. `POST /api/v1/uploads/init` → `{upload_id, presigned_put_url}`（请求含 `filename/size/sha256`）
2. `PUT` 预签名地址上传 zip
3. `POST /api/v1/uploads/{upload_id}/commit`
4. 首次发布：`POST /api/v1/skills`（`name`、`slug`、`description`、可选 `triggers`/`forked_from`）
5. 已有技能：`POST /api/v1/skills/{id}/versions`（`version`、`upload_id`）
6. `POST /api/v1/skills/{id}/submit_review`
7. 读回：`GET /api/v1/skills/{id}`、`GET /api/v1/skills/mine`、`GET /api/v1/skills/{id}/versions`
8. 组织库：`GET /api/v1/skills/library`；下载 `GET /api/v1/downloads/skill/{id}/{version}`（302）
9. 付费：`GET .../purchase_quote` → `POST .../purchase`

其他约束：

- 所有写请求带 `Idempotency-Key`。
- 状态机：`DRAFT → IN_REVIEW → PUBLISHED → DEPRECATED`；`IN_REVIEW` 阻塞再次上传。
- 包格式：根目录 `SKILL.md`；确定性 zip（固定时间戳/顺序）；上限 50 MB zip / 500 MB 解压 / 20,000 文件；高置信度密钥扫描为硬阻断。
- 版本：默认 `0.1.0`；本地版本不高于平台版本时自动 bump。
- 定价字段 `pricing_tier`（`FREE`/`PRO_ORG`/`PRO_INDIVIDUAL`）、`price_pts`、`purchased`；402 `skill_not_purchased` 要提示“去购买”，而不是安装失败。

### 5.2 dsh 集成架构

新增 `dsh-plugin-skill-store`（宿主）+ `dsh-client-ui-skill-store`（客户端）：

- `SkillStoreService extends TypertRemoteService`，namespace `skillStore`。
- 方法：`preview`、`publish`、`submitReview`、`library`、`skillDetail`、`quote`、`purchase`、`install`、`uninstall`、`publishStatus`。
- 打包器：定位本地技能 → 校验 frontmatter/slug/version/category → 收集文件 → 密钥扫描 → 确定性 zip → SHA-256 → 预览（文件列表、警告、zip hash）。
- 发布：服务端完成 upload 三段式与 create/attach/submit；浏览器只拿元数据，**SaaS token 永不下发**。
- 安装：
  - v1 写入独立商店目录 `$DSH_HOME/store-skills/<name>/`，通过 `customSkillDirs` 注册（rank 300）；与手写技能隔离，依赖 `skill-filesystem` 的 watcher 自动刷新。
  - 项目级技能 rank 100–200 仍可能同名遮蔽商店技能，UI 需标注来源与遮蔽状态。
  - 安装记录/锁文件写入 `storage` domain `skill-store`（`installations`、`publishes`、`settings`），版本、来源、校验和由插件自己维护。
  - 卸载只处理商店目录内、且有安装记录的技能，避免误删手写技能。
- 目录：可选注册一个 `SkillProvider`（`ctx.skills.registerProvider`）提供远端目录缓存；不扩展 `ctx.remote.skills`，避免改上游。
- UI：插件页 `plugins.tab` 或独立 `main` 面板，含“我的发布 / 组织库 / 发布”三个视图；发布走“预览 → 确认 → 执行”两段式，与 qagent 一致。
- 安全：每路由限流、请求体上限、超时、SSRF 允许列表、`RemoteError` 净化；token 只存 `ctx.credentials`。

### 5.3 与现有插件市场的关系

- dsh 现有 `plugin-market` 的 format-1 索引只描述 **bundle 包**，不能表达技能归档。技能商店是**独立服务**，不复用该索引。
- 若某个技能以 npm bundle 形式分发（`skill-badge`/`skill-office` 模式），可继续走现有插件市场；两条通道并存。
- 商店安装的技能与插件市场安装的 bundle 在 UI 上分开展示，避免语义混淆。

### 5.4 验收与规模

- 预览不产生任何网络写；内容变化后确认会拒绝（`content_changed`）。
- 重复发布相同内容为幂等成功；`already_exists` 不算失败。
- 审核中/已发布版本的再次上传被正确阻塞。
- 未购买的付费技能不扣款、不下载；扣款与安装结果分开报告。
- 所有文案 en+zh；快照与覆盖率门禁通过。
- **规模：L**（宿主 ~2,000–2,500 行 TS + 客户端 ~1,200 行 TSX + 测试）。

---

## 6. 智空间（AgentSpace）

### 6.1 定义与现有契约

- 中文「智空间」，其他语言 `AgentSpace`；内部代码用 `AAS`/`aas_*`，用户可见文案禁止出现 `ASS`。
- 定位：Quseit SaaS 内**按用户的私有技能库**，与组织技能商店、公开 hub 三者不同。
- qagent-webui 实际只实现两个上游调用：
  1. `POST {api_base}/api/v1/aas/sso-ticket` → `{url}`；ticket 60 秒、一次性；URL 等同 bearer 凭据，禁止日志/缓存/持久化。
  2. `POST {api_base}/api/v1/aas/skills/push-local`，body `{upload_id, slug, name, version, description?}`；复用上传三段式；网络失败用同一 `Idempotency-Key` 重试一次。
- 权限：`brand.yaml auth.aas_platform: true` + 第三方登录 + `org_aas_enabled` 三者同时满足。
- 错误语义：`aas_not_enabled`、`aas_account_unlinked`、`org_suspended`、`sha256_mismatch`、`aas_invalid_skill`、`aas_unconfigured`、`aas_upstream_error`。

### 6.2 dsh 集成架构

新增 `dsh-plugin-agent-space` + `dsh-client-ui-agent-space`：

- `AgentSpaceService extends TypertRemoteService`，namespace `agentSpace`。
- 方法：`status`、`getSsoTicket`、`pushSkill`、`previewPush`。
- 凭据：`credentialKey('agent-space','default')` 存 grant；复用 `ctx.authorization.registerFlow`（浏览器 PKCE，固定回调路径，参照 `deepseek-account-platform`）或接收来自 `auth` 服务的 SaaS token（服务端注入，不下发浏览器）。
- SSO：返回 URL 前校验 `http(s)`；不记录、不缓存、不落盘。
- 推送：复用 `skillStore` 的打包器与上传三段式；确认卡文案与 qagent 对齐（`确认发布到智空间 / Confirm publish to AgentSpace`）；确认后重新打包并比对内容，变化则中止。
- 数据：`storage` domain `agent-space`（`receipts`、`links`、`cursors`），不存 token。
- UI：侧栏/移动端入口按钮（按账号活动组织的 `aas_enabled` 显隐，见 §6.4），点击走系统浏览器；发布入口出现在技能卡片/商店面板。

### 6.3 契约缺口（必须在立项时确认）

qagent-webui 只实现了上面两个端点；其 `docs/architecture/skill-hub-contract.md` 也没有完整的 AgentSpace 对象模型。若“智空间体系”还包括空间、成员、资源、Agent 列表等，需要 qagent-manager 的 `docs/api-contract.md`（不在当前 checkout 中）。v1 范围应锁定为：

- ✅ SSO 入口
- ✅ 本地技能推送到私有库
- ❌ 空间/成员/资源管理（等待上游契约）

### 6.4 验收与规模

- 未开通智空间时入口隐藏，工具返回 `aas_not_enabled` 而非报错。判断与 qagent-webui 同源：`POST /api/v1/aas/sso-ticket` 之外只看 `GET /api/v1/auth/me`，取 `active_tenant_id` 对应 membership 的 `aas_enabled === true`；旧平台无该字段、活动租户不在列表、令牌失效或网络失败一律视为未开通。
- SSO ticket 不出现在日志/持久化中；重复点击每次新 `Idempotency-Key`。
- 推送内容不变 → `already_exists`；内容变化 → 新版本。
- **规模：M**（仅入口 + 推送）；若做完整对象模型则 L–XL。

---

## 7. 与原有主题/面板方案的关系

首阶段只做上面三件事；以下内容保留在原路线中，顺延到后续阶段：

| 阶段 | 内容 | 规模 |
|---|---|---|
| P2 主题与聊天 | 6 款皮肤（Graphite/Codex/Terracotta/Slate/Catppuccin/Nous）、token 映射、安静控制台样式、Mermaid、用量环、提示词库 | M |
| P3 面板 | Dashboard、Todos/Memory/Insights/Logs、docx/xlsx 预览、设置搜索 | M |
| P4 高阶 | agent-team 转正、群聊、工作流设计器、完整多用户隔离 | L–XL |

`brand.yml` 运行时配置层是首阶段的前置能力：`ui-auth`、`skillStore`、`agentSpace` 都依赖它读取 SaaS 地址、组织码、功能开关。实现方式：

- 新宿主插件读取部署处 `brand.yml`（schema 与 qagent 兼容）；
- 通过 `webserver/index-inject` 在首帧前注入 `global`/`script`/`style` 行；
- 需要运行时重取时提供 `/api/product-config`；
- 品牌 slot 由自有包以更高 priority 占据，不改 `ui-brand-official`；
- 注意：QUSEIT/QAgent/QBuilder 的 logo 与商标不搬运；MIT 只覆盖代码与设计。

---

## 8. 分期路线图

| 阶段 | 内容 | 交付判定 |
|---|---|---|
| **P0 脚手架** | `packages/custom/` 包骨架、自有 bundle + profile patch、`brand.yml` 读取、上游同步 CI、插件构建脚本 | 装上自定义 bundle 后，上游零改动可启动；rebase 预检绿 |
| **P1 首阶段（本期）** | 用户系统（密码/会话/CSRF/限流/访客壳/SaaS 代理）；DS 账号 UI 下线；技能商店 SaaS 发布；智空间 SSO + 推送 | 三套服务可独立启停；登录墙生效；发布/推送全链路通过；i18n/快照门禁通过 |
| **P2 主题与聊天** | 皮肤体系、token 映射、安静控制台、Mermaid、用量环、提示词库 | 皮肤即时预览；视觉验收 |
| **P3 面板补齐** | Dashboard、Todos/Memory/Insights/Logs、docx/xlsx、设置搜索 | 新面板均为独立客户端包 |
| **P4 高阶** | agent-team、群聊、工作流设计器、完整多用户隔离 | 独立立项 |

同步策略：P1 期间上游至少每周 rebase 一次；每个阶段结束跑桌面端回归（Electron 启动、`window.dshDesktopBoot`、主题镜像、自动更新）。

---

## 9. 约束与风险

1. **上游合并**：本方案的红线是零上游源码修改。热点文件（`web-app/cordis.patch.yml` 234 次/年、`base` 103 次/年）一律不碰；停用走自有 patch。允许的例外只有三处，均为小面积新增：`browser-auth.ts` 的 `issueSessionCookie` 导出、`tokenLogin` 开关（经 `index.ts`/`rpc.ts` 透传），以及桌面壳 `apps/desktop/src/{main,web-document}.ts` 的 `HostCookies` cookie jar 与登录墙委派（§3.4、§4.6）。
2. **语义兼容**：零文本冲突不代表零维护成本。只依赖公开缝；上游破坏性重构（如 `refactor(tools)!`）后要跑集成测试；用插件清单的兼容范围约束宿主版本。
3. **安全**（沿用 `docs/defensive-patterns/remote-and-api.md`）：新服务各自负责 CSRF、限流、请求体上限、超时、SSRF 允许列表、错误净化；token 只进 `ctx.credentials`；不移植明文 remembered-login、全局共享 passkey、无鉴权管理端点。
4. **契约缺口**：qagent 的 AgentSpace 只有 SSO ticket 与 push-local 两个端点；完整“智空间体系”需外部 API contract。技能商店契约以 qagent `skill-hub-contract.md` + `skills_publish.py` 为准，建议在 dsh 侧补一份精简契约文档与契约测试。
5. **数据归属**：v1 登录后仍是 `owner`，所有登录者共享数据。若产品语义要求“每个用户独立”，必须升级到 C 档并重新评估规模（XL）。
6. **许可证**：Hermes Web UI 为 MIT；可移植代码/设计，需保留版权声明；Quseit 品牌资产与 SaaS 地址、组织配置不可搬运。
7. **门禁**：`verify-client-ui-i18n`（禁字面文案）、快照、`test:coverage`、product-isolation。新包文案必须进 en+zh 字典。
8. **桌面端**：始终要求登录（墙保持挂载）；启动令牌只用于壳换取 authority cookie，不再替用户免登录；会话由壳的 cookie jar 持久化；每阶段做 Electron 回归。
9. **模型配置**：不移植 qagent 模型后端；`llm-deepseek-api-key` + `llm-pi-ai` + `ui-settings-models` 已足够。DS 登录下线后，引导走 API-key 配置。

---

## 10. 决策记录

### 2026-10-19 评审

1. 皮肤范围：首批 6 款（Graphite、Codex、Terracotta、Slate、Catppuccin、Nous）。
2. 功能优先级：P1→P4，无提前项。
3. 后端修改允许，红线是不涉及 agent 框架；登录注册与技能商店发布纳入本期。
4. 部署形态：桌面端同步跟随。
5. 品牌配置沿用 QAgent 的 `brand.yml` 格式，品牌资产自制。
6. 会话管理本期不改动。

### 2026-10-20 修订

1. **首阶段重排**：P1 = 用户系统 + 技能商店 SaaS 发布 + 智空间；主题/面板顺延。
2. **Cordis 插件化**：所有新能力以自有 bundle + 独立插件包 + profile/home patch 集成，零上游源码修改；禁止删包/改组合文件。
3. **DeepSeek 登录下线**：停用 UI，保留后端包；模型配置走 API-key；不移植 qagent 模型后端。
4. **用户系统 v1 = B 档**：单密码 + 服务端会话 + 访客壳 + SaaS 代理；不做 passkey，不做按用户数据隔离。
5. **技能商店/智空间独立服务**：不改 `ctx.remote.skills`；各自使用独立 namespace 与 `storage` domain。
6. **上游同步**：每周至少 rebase 一次；以 release tag 为基线；CI 做 rebase 预检。
7. **SaaS 后端确定**：沿用 `https://api.quseit.cn`，默认组织码 `QUSEIT66`。
8. **智空间 v1 范围确定**：SSO 入口 + 技能推送（push-local）；空间/成员/资源管理等待 manager API contract。
9. **首阶段不做 passkey**：只做密码 + SaaS 账号登录。
10. **登录墙**：始终要求登录（含本机与桌面）；启动令牌不再免登录，首次登录后持久化会话。
11. **技能安装根**：独立商店目录 `$DSH_HOME/store-skills`，通过 `customSkillDirs` 注册（rank 300），与手写技能隔离。
12. **定制代码位置**：初定 `packages/custom/`，实施时因门禁不成立改为仓库顶层 `custom/`（`pnpm-workspace.yaml` 增一行 `custom/*`，见 §12 路线 B），不注册进根 tsconfig 聚合。
13. **智空间完整对象模型**：本期不做；后续拿到 qagent-manager 的 `docs/api-contract.md` 再评估。

### 2026-10-30 对齐 qagent-webui

1. **主身份换成平台账号**：墙的表单是邮箱 + 密码，直调 `/api/v1/auth/login`；同一次登录建墙会话并写入商店账号（`dshxSaasAccount`）。2026-10-20 第 4 条的单密码退为兜底（`brand.yml` 未开启 `auth.enabled` 或无平台服务时），与 qagent-webui 一致。
2. **`/api/auth/status` 增补** `email`、`third_party_auth_enabled`、`password_auth_enabled`；平台令牌无法续期即吊销墙会话（回登录页）。
3. **登出清平台账号**；平台模式下 `setup`/`password` 返回 409 `platform_auth`。
4. **桌面保留启动令牌交换**（第 10 条的例外）：壳必须先用 launch URL 换到 authority cookie 才能转发请求；用户可见的登录仍由墙页面承担，壳自持 cookie jar 持久化会话。

---

## 11. 待确认清单

2026-10-20 已全部确认，暂无待定项。后续若引入智空间空间/成员/资源模型，需先补充 manager API contract。

---

## 12. 2026-10-29 实施修订（路线 B：完全隔离）

实施时用仓库门禁事实复核了 §3.2–§3.4 的“零上游改动 + 不注册聚合”假设，结论是原假设不成立：

- `check-workspace-constraints` / `verify-product-use` / README、locale、publint、覆盖率等门禁无差别扫描 `packages/*/*`；非 experimental 的新包需要 `scripts/product-package-policy.ts` 条目；
- `verify-client-packages` 要求声明了 `dsh.client` 的包必须被 `tsconfig.client.json` 聚合加载源码，否则直接抛错；
- Typert 生成器只从根聚合发现包，未注册包不会生成 `lib/typert.host.js`，且客户端 `api/remotes` 按包名硬编码挂载，新 namespace 无法零改动接入。

因此改为 **路线 B**：定制包放在仓库顶层 `custom/`（`pnpm-workspace.yaml` 增加一行 `custom/*`），完全脱离 `packages/**` 门禁与根 tsconfig 聚合；自定义宿主服务走 `webServer` 显式 HTTP 路由，不使用 Typert Remote。代价：无 typecheck/coverage 门禁覆盖（各包自带 `tsconfig.json` 与 `bundle`/`check` 脚本），客户端构建预设以上游相对路径复用（上游改动会以构建失败显式暴露）。

已落地（**历史记录**：2026-11-03 起登录墙、账号页与智空间客户端包已移除，现状见文末
「2026-11-03 去掉登录墙，技能商店自持登录」小节）：

| 项 | 位置 | 说明 |
|---|---|---|
| 自有 bundle | `custom/dsh-bundle-qbuilder/` | patch 插入 brand/auth 宿主与客户端行，停用 `ui-settings-account`，`connection.tokenLogin: false` |
| 品牌配置 | `custom/dshx-plugin-brand/` + `custom/dshx-client-ui-brand/` | 读取 `$DSH_HOME/brand.yml`，`webserver/index-inject` 注入 `__DSHX_BRAND__`；客户端以 priority -10 占据侧栏品牌槽 |
| 登录墙 | `custom/dshx-plugin-auth/` | 平台邮箱+密码（经 `dshxSaasAccount`）或兜底 PBKDF2(600k) 单密码、服务端会话(storage domain `auth`)、CSRF、5 次/60 秒限流、访客壳(exact `/` 未认证渲染登录页，已认证经 `readResource('/index.html', peer)` 返回 SPA)、`/api/auth/*` 契约 |
| 账号页 | `custom/dshx-client-ui-auth/` | `settings.section`(id `account`)：改密、会话列表/吊销、登出 |
| 技能商店 | `custom/dshx-skill-pack/` + `custom/dshx-plugin-skill-store/` + `custom/dshx-client-ui-skill-store/` | 确定性 zip(固定时间戳、排序、store 压缩)、BOM 容错 frontmatter、密钥扫描硬阻断、`/api/skills/{status,preview,publish,mine,library,detail,quote,purchase,install,uninstall,installed}`；上传三段式 + 同 idempotency-key 重试；安装到 `$DSH_HOME/store-skills`,经 `ctx.skills.registerProvider`(rank 300) 暴露；402 `skill_not_purchased` 单独返回；客户端 `settings.section`(id `archived-sessions`：设置导航栏按 id 映射图标，未知 id 落到「通用设置」的齿轮；借用唯一没有股票分区占用的映射 id，拿到归档盒图标)：发布/我的发布/组织库/已安装 |
| 智空间 | `custom/dshx-plugin-agent-space/` + `custom/dshx-client-ui-agent-space/` | `/api/agent-space/{status,sso,push,receipts}`；ticket URL 校验 http(s) 且不落日志；push 复用打包器 + 同 key 重试一次；`enabled=false` 返回 `aas_not_enabled`；`status` 在部署开关之外再要求账号活动组织的 `aas_enabled`（`GET /api/v1/auth/me`）；客户端仅在 `enabled=true` 时注册 `settings.section`(id `agent-space`)，未开通不注册=面板隐藏；入口点击在系统浏览器打开 SSO 地址，随后是预览/推送 |
| en+zh 文案 | 三个客户端包 `src/client/locales.ts` + `dshx-plugin-auth/src/login-page.ts` | 客户端文案进 `ctx.locale` 字典(en/zh，按渲染时读取)；访客壳按 `Accept-Language` 输出中文或英文 |
| 准入 | 两个 `/api/*` 自有前缀 | exact 路由位于 `/api` 前缀之前，故显式调用 `ctx.connection.admit`,未登录 401 |
| 上游例外 1 | `packages/client/connection/src/browser-auth.ts` | 导出 `issueSessionCookie`（登录流程签发同款 `dsh-auth-*` cookie）与 `authorizeIndex`（带令牌的根请求交回 Connection，桌面壳启动交换用） |
| 上游例外 2 | 同上 + `src/index.ts` + `src/rpc.ts` | `tokenLogin` 开关（Web 关闭启动令牌免登录；桌面保留缺省），服务透传 `issueSessionCookie` |
| 上游例外 3 | `apps/desktop/src/main.ts`、`apps/desktop/src/web-document.ts` | 壳自持 `HostCookies` cookie jar、`probeHostAuthentication` 后把 `/` 委派给墙页面、`dshx-session` 与 authority cookie 一并转发；`set-cookie` 仍不交给渲染进程 |
| 测试 | `tests/browser-auth.host.spec.ts`、`tests/node-half.host.spec.ts` | 新增 4 项：tokenLogin 关闭、登录 cookie 签发、服务透传 |

验收状态：访客壳 200 登录页（en/zh 跟随 `Accept-Language`）；`POST /api/auth/setup|login` 签发双 cookie；已认证 `/` 返回 SPA（含 `__DSHX_BRAND__`）；无 cookie 访问 `/api` 与自有 `/api/skills|agent-space` 均 401；CSRF 缺失 403；5 次失败后 429；`preview` 返回确定性 sha256、重复打包哈希一致；`publish` 过期哈希 409 `content_changed`；未链接 SaaS token 时 install 401 `saas_account_unlinked`；AgentSpace 未开通 409 `aas_not_enabled`；四个客户端包的 `/plugins/<pkg>/client.js` 闭包工厂均 200 且在启动 roster 中；`verify-md-wrap`、`git diff --check` 通过。剩余：真实 SaaS 账号下的发布/推送联调（现已改为运行期登录，不再需要静态 token）、桌面端 Electron 回归。

### 2026-10-30 验收补强

- 修复：`dshx-plugin-skill-store`、`dshx-plugin-agent-space` 缺少 `@deepseek-ai/dsh-client-connection` devDependency，`pnpm -C <pkg> run check` 直接失败；补齐后 9 个自定义包的 `check`/`bundle` 全绿。
- 修复：`dshx-plugin-brand` 用字面量键 `'product.name'` 读取产品名，导致**一旦部署 `brand.yml` 品牌插件即启动失败**（此前无 `brand.yml` 时走默认快照，问题未暴露）。现按 `name` 读取，报错文案仍保留 `product.name` 标签。
- 新增 `custom/e2e/`：`saas-mock.mjs` 实现上传三段式、版本状态机（审核中阻断重传）、402 购买门槛、AAS SSO/push-local、幂等键与组织码校验；`run-e2e.mjs` 通过目录 junction 复用已安装 profile 的 `node_modules`，在临时 `$DSH_HOME` 启动真实 `dsh web`，以 HTTP 驱动 61 项断言。不改动已安装 profile 的会话/凭据。
- 验收（2026-10-30 `node custom/e2e/run-e2e.mjs`）：**61/61 通过**。覆盖访客壳 en/zh、登录墙 401、跨域 403、弱密码 400、setup 双 cookie、SPA 首帧 `__DSHX_BRAND__`、平台登录（见下节）、preview 确定性、过期哈希 409、publish → `IN_REVIEW`、审核中重传 409、mine/library/detail/quote、402 `skill_not_purchased`、购买后安装到 `$DSH_HOME/store-skills`、卸载、SSO URL、push 与 `already_exists`、receipts、令牌过期自动续期、改密、会话列表、登出后数据面重回 401、5 次失败后 429。
- 上游门禁：`packages/client/connection` 两个改动测试 **43/43 通过**。

剩余（需外部条件/人工）：

- 真实 `https://api.quseit.cn` 账号下的发布/推送联调：凭据获取已与 qagent-webui 对齐（运行期邮箱 + 密码登录，`qagent_console_rt` 续期），无需静态 token；仍需一个可用平台账号人工跑一次真实链路。契约层已由 mock 全链路覆盖。

### 2026-10-30 平台登录流（对齐 qagent-webui）

- 事实（读 `qagent-webui/api/auth.py`、`api/routes.py` 得）：真实凭据不是静态 token，而是
  `POST {api_base_url}/api/v1/auth/login {email,password}` → `{access_token, expires_in}` +
  `Set-Cookie: qagent_console_rt=…`；过期后 `POST /api/v1/auth/refresh`（携带该 cookie）换新
  access token 并轮换 refresh cookie。错误为扁平 `{code, message, detail}` 信封。
- 宿主：`dshx-skill-pack` 的 `SaasClient` 增加 `login`/`renewSession`、`getSetCookie()` 解析，
  以及在 401 时**只续期一次**再重发（第二次 401 原样上抛）。`dshx-plugin-skill-store` 新增
  `/api/skills/account`、`/account/login`、`/account/logout`：邮箱/密码只转发一次、不落盘；
  access/refresh token 与到期时间写入 storage domain `skill_store` 的 global `account`，并镜像到
  `credentialRef(tokenRef)` 供智空间行复用；续期后持久化轮换值；登出删除 account 记录并尝试
  unset 凭据（环境注入的凭据删不掉，此时仅 account 记录失效）。
- 客户端：技能商店设置区新增账号块——未链接显示邮箱/密码表单，已链接显示邮箱与登出；en+zh 文案。
- mock：`saas-mock.mjs` 复刻 login/refresh（refresh cookie 一次性轮换）、`GET /api/v1/auth/me`、
  `POST /__expire_tokens`，并在 `/__state` 记录 `logins`/`refreshes`。
- 验收（2026-10-30 `node custom/e2e/run-e2e.mjs`）：**61/61 通过**。新增 7 项断言：登录前
  `configured:false`、错密码 401、登录成功、`/account` 回报邮箱、`status` 反映已链接、
  过期令牌自动续期并重试成功、mock 恰好收到 1 次 refresh。harness 不再注入 `QUSEIT_SAAS_TOKEN`
  （并主动从子进程环境剔除，避免环境变量掩盖登录路径）。

### 2026-10-30 桌面端回归

结论：桌面端在 **未装** 本站 bundle 时正常；装了 web 同一 bundle 后**必然启动失败**，最终以「覆盖层保留启动交换 + 壳自持 cookie jar + 墙继续挂载」修复并实测通过。

- 阻塞修复：`node_modules/.pnpm/node_modules/@deepseek-ai/` 下 25 个悬空/无 `package.json` 的 hoist 软链（均指向本分支已删除包的构建残留，如 `packages/terminal/tool-terminal`、`native/landlock-run`）会让 `prepareDevelopmentProject` 的 `realpathSync` 抛 ENOENT；清理后开发启动器可通过工程准备阶段。
- Electron 版本：`node-addon-require-builtin` 只认精确指纹，**44.7.2 的 V8 指纹不被接受**（`unsupported Electron runtime fingerprint: Node 24.21.0, V8 15.2.124.37-electron.0`）。必须用仓库锁定的 **44.7.0**（`^44.7.0` 仅指包版本，二进制指纹更严）。
- 回归冲突（实测）：bundle 的 `connection.tokenLogin: false` 关掉了启动令牌交换，而桌面壳 `apps/desktop/src/main.ts` 的 `authenticateWebHost(ready.url)` 要求 303 + `set-cookie`，`web-document.ts` 又对渲染进程屏蔽 `set-cookie` 并复用壳持有的 `hostCookie`；因此登录墙在桌面端既无法完成也不可绕开，表现为 `DesktopHostFatalError: Desktop Host authentication failed`。访客壳只认 `dshx-session`，连接层 cookie 不被其接受。
- 第一版修复（已被取代）：新增 `custom/desktop.cordis.patch.yml` 覆盖层，重述 `connection` 行（去掉 `tokenLogin: false`）并 `disabled` 掉 `dshx-plugin-auth` / `dshx-client-ui-auth`。桌面确实能启动，但等于桌面端完全不设防，与「桌面同样是本机属主、也需要登录」的目标相悖。
- 最终修复：覆盖层只重述 `connection` 行（保留启动令牌交换），墙继续挂载（后续已并入 bundle，见 2026-11-02 小节）。壳改为自持 `HostCookies` cookie jar（`apps/desktop/src/web-document.ts`）：`set-cookie` 仍不交给渲染进程，但壳吸收并按用户 profile 持久化、随每个请求转发，因此 `dshx-session` 与平台的 `qagent_console_rt` 都能存活过重启。`probeHostAuthentication` 判定未认证时，把 `/` 委派给 Host（`authorizeIndex`）渲染登录页，并跳过壳自带的欢迎窗口。
- 验收（2026-10-30，Electron 44.7.0 + 已安装应用的 primary-runtime）：
  - 未装 bundle 的隔离 profile：窗口渲染欢迎页（`欢迎使用 DeepSeek Harness`），`dsh web:` URL 正常。
  - 装 bundle + 覆盖层，`auth.enabled: false`：首帧即登录页（`Set a password`），`--sign-in <password>` 提交后渲染 SPA；Host 面 `tokenExchange: 303`、`cookieIssued: true`。
  - 装 bundle + 覆盖层，`auth.enabled: true`（mock 平台）：登录页为邮箱 + 密码；提交后渲染器内 `/api/auth/status` 回报 `{authenticated: true, email: "qa@quseit.cn", thirdParty: true, password: false}`，`/api/skills/status` 同邮箱已链接——一次登录同时覆盖墙与商店，mock 收到 1 次 `logins`。
  - 仅凭启动令牌换到的新 cookie 访问 `/` 仍得到登录页：墙不会因壳的 authority cookie 而放行。
  - 装 bundle 且无覆盖层：`Desktop Host authentication failed`（上述冲突复现）。
- 新增工具：`custom/e2e/prepare-desktop-home.mjs`（隔离桌面 `$DSH_HOME`，复用已安装 profile 的 `node_modules`，写入覆盖层与 `brand.yml`）、`custom/e2e/check-desktop.mjs`（直连 Electron/渲染器 inspector 读取首帧，`--sign-in`/`--email` 驱动登录表单，并回报渲染器内的 `/api/auth/status` 与 `/api/skills/status`）。
- 技能商店在桌面端可用（2026-10-30 单次探针）：桌面 Host 的 `/api/skills/status` 返回 200（行已挂载、准入通过），启动 roster 含 `dshx-client-ui-brand`、`dshx-client-ui-auth`、`dshx-client-ui-skill-store`、`dshx-client-ui-agent-space`，且 skill-store 的合成 URL 返回 200——即设置页的技能商店分区可渲染；登录平台账号后可列组织库并安装（安装落 `$DSH_HOME/store-skills`，以 rank 300 provider 暴露给 agent）。未登录时 `/api/skills/library` 返回 401 `saas_account_unlinked`。

### 2026-10-30 登录流对齐（“改”：墙直接使用平台账号）

按 qagent-webui 的语义把墙的身份换成平台账号，本地单密码退为兜底：

- 共享服务：`dshx-plugin-skill-store` 以 `ctx.provide('dshxSaasAccount', …)` 暴露 `SaasAccountService`（`current`/`token`/`verify`/`login`/`logout`/`client`），契约常量和类型由 `dshx-skill-pack` 导出。墙用 `ctx.get` 可选消费，**不写进 `inject`**，未装商店时墙照常工作。
- 墙登录：`brand.yml auth.enabled: true` 且服务存在时，`POST /api/auth/login {email, password}` 直接调平台 `/api/v1/auth/login`；成功即建墙会话，并由同一次调用写入商店账号。凭据拒绝（401）计入限流；网络/平台错误返回 502 且不计次。该模式下 `setup`/`password` 返回 409 `platform_auth`。
- `GET /api/auth/status` 增补 `email`、`third_party_auth_enabled`、`password_auth_enabled`；每次 `verify()`，平台令牌已无法续期时吊销墙会话并回报未登录（浏览器回登录页）。
- 登出同时 `dshxSaasAccount.logout()` 清平台账号，避免“墙退了、商店还连着”。
- 续期分离：`SaasClient.renew` 始终用 refresh cookie 换新 token（不再回落到仍有效的旧 token），`verify()` 只在到期前 60 s 才续期——修掉了“401 后拿同一坏 token 重试”的回归。
- 文案与账号页：登录页按模式出 en/zh 两套(`Sign in with your site account to continue.` / `请使用站点账号登录后继续。`)；账号设置区显示“Signed in as / 已登录为 <email>”，且只在本地密码模式渲染改密表单。
- 组合顺序：bundle 中技能商店行前移到墙之前（墙要消费它提供的服务）。
- 验收（2026-10-30 `node custom/e2e/run-e2e.mjs`）：**65/65 通过**。覆盖平台登录页 en+zh、`status` 三开关、跨域 403、setup 409 `platform_auth`、错密码 401 且不建会话、登录成功签发双 cookie、一次登录覆盖商店与 AgentSpace（含 CSRF 校验）、令牌续期、平台会话失效后自动登出再重登、登出后重登会再打一次平台、5 次 401 后 429。

### 2026-11-02 智空间入口按账号开通状态显隐

对齐 qagent-webui：智空间入口不是按部署开关单独显示，而是看**当前账号活动组织**是否开通。

- 服务端 `GET /api/agent-space/status`：`enabled` 现在是两项的与——部署开关（`brand.yml`
  的 `auth.aas_platform`，由 `dshx-plugin-brand` 的 `dshxBrand` 服务提供；插件配置
  `enabled: true` 仍可作为显式覆盖），以及 `GET /api/v1/auth/me` 中 `active_tenant_id`
  对应 membership 的 `aas_enabled === true`。优先用技能商店提供的 `dshxSaasAccount.client()`（自带 401 续期），
  商店未挂载时回落到智空间自己的 `SaasClient`。旧平台无字段、活动租户缺失、令牌失效、
  无账号或网络失败均返回 `enabled:false`，不把错误抛给页面。
- 客户端 `dshx-client-ui-agent-space`：设置槽没有“可见性谓词”，隐藏面板的唯一做法是**不注册**。
  插件 apply 时异步探测一次 `status`，只在其为 `enabled:true` 时 `slots.inject('settings.section')`；
  探测未返回或失败则不注册，设置页不出现“智空间”分区。探测期间插件被卸载由 `live` 标志与
  `INACTIVE_EFFECT` 兜住。分区渲染后不再自带 loading/未开通文案（`disabled` 键已删除）。
- 点击“打开智空间”仍是 `POST /api/agent-space/sso` 现签 ticket，前端校验后 `window.open`；
  Web 走新标签页，桌面端由 `setWindowOpenHandler` 交给 `shell.openExternal`，即系统浏览器。
- 测试：`test/status.test.mjs` 8 条覆盖活动租户匹配、跨租户不串、旧平台/畸形响应；
  `saas-mock.mjs` 的 `/api/v1/auth/me` 现返回 `active_tenant_id` + `aas_enabled` membership
  （可用 `startMockSaas({aasEnabled:false})` 走未开通路径）。
- 验收（2026-11-02）：`pnpm -C custom/dshx-plugin-agent-space run check` 与 `test`（19/19）、
  `pnpm -C custom/dshx-client-ui-agent-space run check`、两包 `bundle`、
  `node custom/e2e/run-e2e.mjs` **70/70** 通过。

### 2026-11-02 品牌回退为 DeepSeek Harness

- 代码默认品牌名从 `QBuilder` 改回 `DeepSeek Harness`（`dshx-plugin-brand`
  的 `DEFAULT_SNAPSHOT` 与客户端 `FALLBACK_NAME` 两处一致）；`brand.yml` 的
  `product.name` 覆盖能力不变。
- 侧栏 logo 不再使用打包的 QBuilder 图片，改为渲染官方 `FishLogo`
  （`@deepseek-ai/dsh-client-ui-primitives` 是 Web 客户端的静态 seed 模块，
  客户端包以运行时 `require` 引用，与 `ui-brand-official` 同路径）。
  删除 `src/client/assets/logo-qbuilder.png`、`image-assets.d.ts` 与包内
  `./assets/*` 导出；自定义包仍以 priority -10 占据品牌槽，因此名称文案可由
  `brand.yml` 定制，logo 恒为 DSH 标志。
- 验收：`pnpm -C custom/dshx-client-ui-brand run check` 与 `bundle`、
  `pnpm -C custom/dshx-plugin-brand run check` 与 `bundle` 通过；构建产物
  引用 `@deepseek-ai/dsh-client-ui-primitives` 且不再引用图片资产。

### 2026-11-02 桌面安装步骤并入 bundle

目标：安装官方桌面安装包后，只保留“装 bundle”这一条命令，不再手工合并 profile
覆盖层、也不再手工写 `brand.yml`。实现仍在 `custom/` 内，没有新增上游修改。

- **桌面识别**：桌面 Host 的 projectDir 恒为 `<DSH_HOME>/profiles/desktop`
  （`apps/desktop/src/paths.ts`），`runProfile` 以该目录下的 `cordis.yml` 为根，
  因此 patch 表达式里的 `ctx.baseUrl` 就是 profile 根目录 URL。bundle 的
  `connection` 行改为：
  `tokenLogin: !!js "String(ctx.baseUrl ?? '').endsWith('/profiles/desktop/')"`。
  Web profile 得到 `false`（启动 URL 的 `?token=` 不能绕过登录），桌面 profile
  得到 `true`（壳必须先用启动令牌换 authority cookie）。`ctx.baseUrl` 缺失时
  表达式取 `false`，即安全的一侧。
- **品牌默认值**：`dshx-plugin-brand` 用同一个 `ctx.baseUrl` 判断桌面 profile；
  `defaultBrandSnapshot(desktop)` 在桌面端返回本部署的平台账号
  （`auth.enabled: true`、`https://api.quseit.cn`、`QUSEIT66`、
  `aas_platform: true`，与 `start-desktop.mjs` 写入值一致），Web 端维持本地密码。
  `brand.yml` 仍是最上层覆盖：文件缺省时用该默认，文件只写部分键时其余键继承默认。
  因此 `--password`（写 `auth.enabled: false`）和已有部署文件都不受影响。
- **删除覆盖层**：`custom/desktop.cordis.patch.yml` 已无必要，删除；
  `custom/e2e/prepare-desktop-home.mjs` 不再复制它。已安装 profile 里遗留的旧覆盖层
  仍会生效（它重述的 `connection` 与 bundle 的桌面分支一致），无需清理。
- **安装流程**（写入 `custom/README.md`）：打包安装 → 启动一次让应用创建
  `~/.dsh/profiles/desktop` → 完全退出 → `pnpm dsh plugin --profile desktop add
  ./custom/dsh-bundle-qbuilder` → 再次启动。必须先启动一次：CLI 单独初始化
  `desktop` profile 时 `PROFILE_TEMPLATES` 没有该名字，只会写入 `dsh-base`，
  应用之后的 `applyRelease` 不会覆盖已存在的 profile。
- 测试：`custom/dshx-plugin-brand/test/defaults.test.mjs` 覆盖桌面/Web 的
  `isDesktopProfile` 与默认品牌；`pnpm -C custom/dshx-plugin-brand test`。
- 验收（2026-11-02）：
  - `node custom/e2e/run-e2e.mjs` **70/70** 通过（Web profile 仍要求登录，`tokenLogin` 为 false）。
  - `custom/e2e/check-desktop.mjs` 对隔离 home（**删除 `brand.yml`**）实测：首帧
    `Sign in with your site account to continue.`（平台邮箱 + 密码，证明桌面默认品牌生效）；
    Host 启动交换 `tokenExchange: 303`、`cookieIssued: true`（证明桌面分支保留启动令牌）；
    带该 cookie 访问 `/` 仍返回登录墙（200、`loginWall: true`），启动令牌不会绕过墙。
  - `check-desktop.mjs` 增加 `--main-port`：已有一个桌面实例占用 9229 时，可用
    `--port 9333 --main-port 9339` 并行跑隔离实例，互不干扰。

### 2026-11-03 去掉登录墙，技能商店自持登录

目标：应用本身未登录即可使用；登录只作为「设置 → 技能商店」的使用门槛；侧边栏不再有
智空间，入口改为技能商店内按组织开通情况显示。仍全部在 `custom/` 内完成，没有新增
上游修改。

- **去掉登录墙**：删除 `custom/dshx-plugin-auth/` 与 `custom/dshx-client-ui-auth/`。
  bundle 不再重述 `connection` 行，恢复上游默认 `tokenLogin: true`——启动 URL 的
  `?token=` 由 Connection 换成 `dsh-auth-*` cookie，`/` 直接返回 SPA。桌面壳
  `probeHostAuthentication('/api/auth/status')` 因路由不存在得到 `wall: false`，于是
  经 `serveWebDocument` 提供同一份 SPA；`authenticateWebHost(ready.url)` 仍以 303 +
  `set-cookie` 完成。`GET /` 从未认证会话得 401 的访客壳行为一并消失。
- **技能商店自持登录**：`/api/skills/account` 报告 `{linked, email}`；未登录时
  `/api/skills/library` 等数据面仍 401 `saas_account_unlinked`。客户端分区改为：
  进入时探测一次账号，未登录显示锁定态（标题 + 说明 + 「登录」按钮），点击打开
  `Modal` 登录弹窗；登录成功后才加载目录/已安装并显示账号栏（邮箱 + 退出登录）。
  密码只转发给平台一次、不落盘。
- **限流迁移**：原登录墙按远端地址记账（5 次/60 秒）。改为技能商店
  `POST /api/skills/account/login` 自己记账：storage domain `skill_store` 新增
  `loginAttempts` 表（按地址 sha256 存时间戳数组），默认
  `loginRateLimitMaxAttempts: 10`、`loginRateLimitWindowMs: 60000`，超限 429
  `rate_limited`；仅平台 401 计次，网络/平台错误不计次。登录成功清除该地址记录。
- **会话失效**：`verify()` 在平台拒绝续期时调用 `forgetAccount()`（删除 global account
  并尝试清除 `QUSEIT_SAAS_TOKEN` 凭据），因此 `/api/skills/account` 回到未链接、
  客户端回到锁定态并提示会话已失效；平台不可达仍不登出。
- **智空间入口**：删除 `custom/dshx-client-ui-agent-space/`。客户端分区在已登录后请求
  `GET /api/agent-space/status`，仅当 `{enabled: true}` 时在标题行渲染「智空间」按钮；
  点击 `POST /api/agent-space/sso` 取 ticket URL，并用 `window.open(..., '_blank')`
  打开系统浏览器。原预览/推送表单不再呈现；`publish_skill_to_agentspace` 聊天工具保留。
    `status` 的判定不变：部署开关 `auth.aas_platform` 且账号活动组织 `aas_enabled`。
- **品牌默认值**：Web 默认改为 `{enabled: false, apiBaseUrl: '', orgCode: '',
  aasPlatform: true}`——账号由技能商店自己索取，但智空间开通判断在两端一致；桌面默认
  仍为本部署平台账号。`start-desktop.mjs` 去掉 `--password`/本地密码分支，始终写
  `enabled: true` + `aas_platform: true`；`prepare-desktop-home.mjs` 同步。
- **e2e**：`run-e2e.mjs` 改为验证「无站点登录可用」：`GET /` 401 → 启动 URL 303 +
  cookie → `GET /` 200 SPA；`/api/skills/status` 200 `{configured: false}`；
  `/api/skills/account` 未链接；`library` 401；`agent-space/status` `{enabled:false}`。
  新增分区验证跨域 403、错误密码 401、登录成功、`aas_enabled` 后按钮数据面、刷新令牌
  被吊销后 account 归零并回到未链接、重新登录、登出、10 次失败后第 11 次 429。
  `check-desktop.mjs` 不再驱动登录表单或探测 `/api/auth/status`，期待首帧即 SPA；
  `loginWall` 改为检测首页是否像登录页（`id="password"`）。
- **桌面实测（2026-11-03，隔离 home）**：Host 面 `tokenExchange: 303`、
  `cookieIssued: true`、`GET /` 200、`loginWall: false`、`__DSHX_BRAND__` 已注入、
  启动 roster 含 `dshx-client-ui-brand` + `dshx-client-ui-skill-store`、
  `/api/skills/status` 200 `{configured:false}`、client 200。渲染器首帧仍是 stock
  welcome（「欢迎使用 DeepSeek Harness / 登录 / 添加 API Key」），因为该 home 既无
  DeepSeek 凭据也无模型 API key；桌面壳的 `needsWelcome({loggedIn, hasApiKey})`
  未改动。配置模型 key（或先用 DeepSeek 登录一次）后直接进工作区，站点登录墙不再
  出现。
- **保留的上游改动**：`browser-auth.ts` 的 `issueSessionCookie`/`authorizeIndex`、
  `tokenLogin` 开关、桌面壳 cookie jar 与 `probeHostAuthentication` 仍留在上游，但本
  bundle 已不依赖登录墙路径；`tokenLogin` 缺省值（`true`）正是现在使用的行为。
- **遗留文案**：`custom/docs/DESIGN.chat-tools.zh.md` 中「登录墙 / 账号设置」为历史
  描述，聊天工具的提示已改为「在设置 → 技能商店登录」。

### 2026-11-03 桌面「稍后配置」后白屏

去掉登录墙后，桌面欢迎页点「添加 API Key → 稍后配置」进入的是白屏，工作区文档没有
加载。根因在桌面壳的启动顺序，而不是 bundle：

- `reconcileBackend()` 在 `backend.start()` **之前**就导航主窗口到 `dsh-app://app/`；
  此时 `backend.host` 尚未就绪，协议处理器对入口文档返回 503 空响应，主窗口停在这个
  空白占位文档上。
- `navigateMain()` 按 URL 去重；`backend.start()` 只在 `wallAuth` 为真时清掉这条
  导航记录（供登录墙替换占位文档）。本 bundle 不再提供 `/api/auth/status`，`wallAuth`
  恒为 `false`，于是 `enterWorkspace()` 复用了那条已完成的空白导航，窗口显示空白页。
  用 stock home（`auth.enabled: false`）同样复现，说明不是 bundle 构建问题；登录墙
  存在时之所以没暴露，是因为墙的分支会强制重新导航。
- 修复：入口文档在 Host 就绪前也由 `serveWebDocument()` 提供（登录墙功能之前的原行为）。
  该文档的 boot 会等待 `DESKTOP_IPC.boot` 返回 Host 注入后再挂载，因此
  `enterWorkspace()` 复用同一导航即可恢复；只有 `wallAuth` 为真的 Host 仍替换为墙。
  同时补了 `apps/desktop/tests/main-startup.spec.ts` 的回归用例（Host 启动前入口文档
  走 `serveWebDocument`），并修好 `welcome-startup.spec.ts`/`main-startup.spec.ts` 中
  登录墙提交后遗漏的 `HostCookies`、`probeHostAuthentication` mock。
- `custom/e2e/check-desktop.mjs` 之前读到的是 stock welcome 窗口的文本，因此没有发现
  这个问题；现在会优先定位 `dsh-app://app/` 目标，若只有欢迎窗口则点 `#skip-key`
  后继续读工作区。

### 2026-11-03 左上角 logo 由 custom 定义

侧边栏品牌插槽 `sidebar.brand.mark` 早已由 `dshx-client-ui-brand` 以 priority -10
占用，只是此前渲染的仍是官方 `FishLogo`。现在 occupant 直接渲染包内图片：

- **资产**：`custom/dshx-client-ui-brand/src/client/assets/logo-qbuilder.png`
  （500×500，来自 `qagent-webui/static/logo-qbuilder.png`）。客户端构建预设把它按
  内容哈希输出为 `lib/assets/logo-qbuilder-<rev>.png`，由 client-modules 资产路由
  提供；`package.json` 增加 `./assets/* → ./lib/assets/*`，`src/client/assets.d.ts`
  提供 `*.png` 类型声明（本包独立编译，不继承 workspace 的 client-assets 类型）。
- **渲染**：`Brand.tsx` 的 `BrandMark` 输出 `<img width={size} height={size}>`；
  展开态与折叠栏共用同一个方形边。产品名、欢迎页大鱼、应用/任务栏图标未改动。
- **换图方式**：替换该 PNG 后执行
  `pnpm -C custom/dshx-client-ui-brand run bundle` 并重启。本机已安装的 profile 以
  junction 指向仓库内的包，重建后重启即可生效；打包安装则需要重新安装 bundle 或
  重新打包。
- **验证**：隔离 home 的桌面实测首帧快照为
  `logo: {"src":"plugins/dshx-client-ui-brand/assets/logo-qbuilder-8d615fabaefd.png","loaded":true,"width":500}`；
  `check-desktop.mjs` 现在把该字段并入首帧输出，资产路由坏掉时 `loaded` 为 `false`。

### 2026-11-03 品牌名随插件包下发

品牌名此前只能通过 `$DSH_HOME/brand.yml` 的 `product.name` 覆盖，默认值写在
`defaultBrandSnapshot` 里。现在 `dshx-plugin-brand` 包根新增 `brand.yml`，启动时按
「代码默认 → 包内 `brand.yml` → `$DSH_HOME/brand.yml`」顺序合并：

- 包内文件只放 `product.name`，不写 `auth`：Desktop 与 Web 的账号默认不同，包内
  `auth` 会把某个 surface 的身份强加到另一个。账号仍由部署文件或代码默认决定。
- `loadBrand` 对缺失文件返回传入默认值，所以旧安装没有该文件时行为不变；任一层的
  yml 格式错误仍会让 Host 启动时响亮报错。
- 合并逻辑抽为 `resolveBrand(baseUrl, brandFile)`，单测覆盖包内默认、部署文件覆盖、
  以及 Web/Desktop 各自保留 `auth` 默认。
- 改品牌名：编辑 `custom/dshx-plugin-brand/brand.yml` 的 `product.name` 后重启
  （junction 安装无需重新构建）；打包安装需重新打包。图标仍在
  `dshx-client-ui-brand/src/client/assets/logo-qbuilder.png`。
- 实测：把包内文件设为 `QBuilder`、home 文件去掉 `product` 后，隔离 home 首帧文本为
  `QBuilder 新会话 …`；随后恢复为 `DeepSeek Harness` 作为发布默认值。

### 2026-11-03 custom 合并为单个插件包

原先 bundle 行各自指向独立包：`dshx-plugin-brand`、`dshx-plugin-skill-store`、
`dshx-plugin-agent-space`、`dshx-client-ui-brand`、`dshx-client-ui-skill-store`，
外加共享库 `dshx-skill-pack` 和 bundle 外壳，profile 需要 6 个 `link:` 依赖才能装齐。
现在全部并入 `custom/dsh-bundle-qbuilder`，一个包同时承担：

- **bundle 层**：`dsh.bundle.patch` 指向 `cordis.patch.yml`，其中只有一行
  `id: dshx-qbuilder`、`name: dsh-bundle-qbuilder`（指向自身）。这与仓库内
  `apps/web/tests/fixtures/plugins/fixture-icon-skin` 的 bundle+client 形态一致。
- **host 半**：`src/index.ts` 用 `ctx.plugin` 把品牌、商店、AgentSpace 挂成三个子
  fiber，各自保留原 Config schema；合并后的行配置按 `brand` / `store` /
  `agentSpace` 三段嵌套。
- **client 半**：`src/client/index.ts` 组合原品牌槽位注册与商店设置分区，
  `dsh.client.inject` 取并集（renderer + settings）。
- 共享库 `dshx-skill-pack` 变成 `src/skill-pack/`，不再单独安装；
  `packSkill` 从 host 入口再导出，供 e2e harness 使用。

代价与约束：

- 三个 host 功能不再能按行单独启停，只剩 `dshx-qbuilder` 一个开关；子 fiber 之间
  仍相互隔离，单段失败不会拖垮其它段，但整行状态是统一的。
- profile 配置从 5 个 row 变成 1 个 row 的嵌套对象；e2e harness 已按新形态改写。
- 包仍以 `link:` 方式安装在 profile 中，`@deepseek-ai/*` 依赖通过仓库 workspace
  解析，因此暂不能作为单 tarball 装到无 checkout 的机器。

验收：`check`、`bundle` 通过，单测 74/74 通过；`node custom/e2e/run-e2e.mjs`
61/61 通过；桌面探针与真实桌面端安装见后续实测记录。

### 2026-11-03 真实桌面端：资源路由兼容修复

把合并后的包装进已安装的桌面端（nightly `0.2.1-rc.3`）后，应用启动失败：

```
web boot: 1 entry did not activate
dsh-bundle-qbuilder: import failed: require.asset is not a function
```

根因不是合并，而是**运行时版本差**：仓库的 client 构建预设把
`src/client/assets/*.png` 编译成 `require.asset("plugins/<pkg>/assets/...")`，
由 `dsh-client-modules` 的浏览器模块表提供 `require.asset`，并由 Host 提供
`/plugins/<pkg>/assets/` 路由；这两项都是仓库 `0.2.2-alpha.2` 才有的能力。
已安装桌面端的 runtime 与 SPA 是 `0.2.1-rc.3`：其 `dsh-client-modules`
浏览器半没有 `require.asset`，Host 半也没有 assets 路由，所以工厂一执行就抛错，
整行启动失败。Web 端之所以正常，是因为它跑的是仓库自身构建的 Host 与 SPA。

修复：`tsdown.config.ts` 在预设插件之前挂一个 `qbuilder-inline-png` 插件，把
`.png` 导入编译成 `data:image/png;base64,...` 常量。这样不依赖
`require.asset`，也不依赖 assets 路由，新旧运行时都能渲染；代价是
`lib/client.js` 从 33 kB 增至 55 kB（gzip 24.5 kB），且不再输出 `lib/assets/`，
`package.json` 的 `./assets/*` 导出随之删除。`check-desktop.mjs` 的品牌字段
同时报告 `inline` 并把 data URI 截断输出。

后续若桌面端 runtime 升级到带 assets 路由的版本，可以移除该插件回到预设默认；
在那之前，**不要**在 client 代码里新增图片导入，除非确认目标运行时支持。

### 2026-11-03 logo 替换开关

`brand.yml` 新增 `product.replace_logo`（默认 `true`）：侧栏品牌槽是否用包内
`src/client/assets/logo-qbuilder.png` 替换官方 `FishLogo`。

- Host：`loadBrand` 校验该键必须是布尔值，结果写入 `__DSHX_BRAND__` 的
  `replaceLogo`；缺省时沿用代码默认（替换）。
- 客户端：`BrandMark` 在 `replaceLogo === false` 时回退到
  `@deepseek-ai/dsh-client-ui-primitives` 的 `FishLogo`，否则渲染包内图片。
- 改法：编辑 `custom/dsh-bundle-qbuilder/brand.yml` 后重启 Host；`link:` 安装的
  profile 立即生效，打包安装需重新打包。产品名 `product.name` 不受该开关影响。
