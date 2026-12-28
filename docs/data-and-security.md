# 数据与安全

本文说明 `dsh-quseit-agent` 在宿主本机写入哪些数据、使用哪些凭据引用、向哪些外部地址发请求，以及部署和卸载时应注意什么。依据是当前源码中的存储域定义（`src/store/store/spec.ts`、`src/store/agent-space/spec.ts`）、凭据调用（`src/store/store/index.ts`）与路由注册。DSH 的凭据库、存储域最终文件位置的加密方式由宿主实现决定，本文不替宿主作承诺。

## 本机落盘

| 数据 | 默认位置 | 说明 |
| --- | --- | --- |
| 从商店安装的技能 | `$DSH_HOME/store-skills/<slug>/` | `store.storeDir` 可改；目录以 `0700` 创建，安装先解压到临时目录再换入 |
| 从商店安装的插件缓存 | `$DSH_HOME/store-plugins/<backend>/<slug>/<version>/<id>/` | `store.pluginDir` 可改；目录以 `0700` 创建，校验 manifest 与宿主服务后解压并交给宿主安装；替换/卸载时清理旧缓存 |
| 工作室编译产出的技能 | `$DSH_HOME/skills/<slug>/SKILL.md` | `skillsDir` 可改；文件级原子写入，由宿主技能目录 watch 发现 |
| 商店本地状态 | DSH 存储域 `skill_store`（version 2，兼容 v1，per-record） | 见下表 |
| 智空间本地状态 | DSH 存储域 `agent_space`（version 1，per-record） | 见下表 |
| 内置方法论技能 | 包内 `skills/yao-meta-skill/` | 只读随包资源，不属于用户数据；商品安装同名技能时以用户版本为准 |

### 存储域 `skill_store`

| 记录 | 字段 | 用途 |
| --- | --- | --- |
| global `settings` | 任意键值记录，初始 `{}` | 商店全局设置占位 |
| global `account`（可选） | `email`、`accessToken`、`refreshToken`、`expiresAt` | 平台登录后的会话；成功登录或续期时写入，登出、令牌被平台拒绝或切换平台地址时删除 |
| global `backend`（可选） | `quseit` 或 `skillhub` | 运行时切换的商店后端；不存在表示使用配置默认值 |
| global `network`（可选） | `apiBaseUrl` | Quseit 网络对话框保存的运行时源站覆盖；不存在表示使用配置默认值 |
| global `skillhubNetwork`（可选） | `apiBaseUrl` | SkillHub 独立的运行时源站覆盖；不存在表示使用配置默认值 |
| global `skillhubSession`（可选） | `email`、`cookie`、`expiresAt` | SkillHub 登录后的 `skillhub_session` Cookie 会话；登出、401 或切换 SkillHub 源站时清除，不写入凭据库 |
| global `rememberedEmail`（可选） | 邮箱字符串 | 仅在勾选「记住账号和密码」并成功登录后保存；取消勾选、切换平台地址或清除时删除 |
| table `installations` | `skillId`、`slug`、`version`、`zipHash`、`installedAt` | 已安装商店技能清单 |
| table `publishes` | `skillId`、`version`、`status`、`updatedAt` | 已发布技能最近已知状态 |
| table `plugins` | `backend`、`id`、`slug`、`name`、`version`、`pluginType`、`sha256`、`cachePath`、`installedAt` 等 | 已安装商店插件清单，按 `backend:slug` 索引，含宿主卸载所需的包名/扩展 ID |
| table `login_attempts` | 每个键为远端地址的 SHA-256，值含 `recent` 时间戳数组 | 失败登录限流；成功登录后清除对应键 |

### 存储域 `agent_space`

| 记录 | 字段 | 用途 |
| --- | --- | --- |
| global `links` | 字符串映射 | 智空间入口/账号链接状态 |
| table `receipts` | `slug`、`version`、`sha256`、`pushedAt`、`status` | 每次本地技能推送到私有库的回执 |

智空间的 SSO ticket 只返回给调用方，不写日志、不缓存、不持久化（源码注释约定）。

## 凭据引用与浏览器可见性

| 引用/配置 | 默认引用名 | 写入时机 | 读取方 |
| --- | --- | --- | --- |
| `store.tokenRef` | `QUSEIT_SAAS_TOKEN` | 每次持久化登录会话时把 access token 镜像写入宿主凭据库 | 商店在无已登录账号记录时回退读取；智空间直接读取同一引用 |
| `store.rememberRef` | `QUSEIT_SAAS_PASSWORD` | 仅用户显式勾选记住密码且登录成功后写入；取消勾选、切换平台地址或清除时 `unset` | 仅同源登录表单预填时经宿主路由读回 |

要点：

- **会话令牌**保存在宿主侧 `skill_store` 存储域的 `account` 记录中（含 refresh token），access token 另有一份在宿主凭据库。host 路由返回给浏览器的账号状态只有 `linked`、`email`、`expiresAt` 等，不包含令牌；源码注释明确要求 tokens never reach the browser。
- **记住的密码**是显式 opt-in，保存在宿主凭据库而非存储域；邮箱在存储域。它不是「永不过期登录」：退出登录只清会话令牌，记住的邮箱密码保留用于下次预填；取消勾选会立即清除，切换平台地址会同时清除旧地址的会话与记住凭据。由环境提供的凭据可能无法被 `unset`，此时本地账号记录/邮箱已清空，不再用于商店请求。
- **切换平台地址**（运行时网络覆盖变为不同源站）会删除旧账号记录、尝试清除 `tokenRef`，并清除记住的凭据，避免把令牌或密码带给另一个平台。地址未变不会清除。
- **SkillHub（界面「私有部署」）会话**只保存服务端下发的 `skillhub_session` Cookie，不保存密码；写请求带 `X-SkillHub: 1`，401 或切换 SkillHub 源站即清除；SkillHub 无 Bearer/刷新令牌，也不提供记住密码。
- 登录限流键是远端地址的 SHA-256，不是明文 IP。

## 出站网络

| 触发 | 目标 | 受哪个配置控制 |
| --- | --- | --- |
| 技能商店登录、令牌续期、发布/提交审核、读取组织库/我的技能、购买报价、安装下载等（官方托管 / Quseit 后端） | 生效的 SaaS 源站，默认 `https://api.quseit.cn`，接口在 `/api/v1/…` | `store.backend` 为 `quseit`；源站由 `store.apiBaseUrl` 与 Quseit 运行时网络覆盖决定 |
| 技能/插件商店登录、列表、发布原始 ZIP、下载（私有部署 / SkillHub 后端） | 生效的私有部署源站，默认 `http://127.0.0.1:8000`，接口在 `/api/v1/…` | `store.backend` 为 `skillhub`；源站由 `store.skillHubBaseUrl`、设置页填写的私有部署地址与 SkillHub 运行时网络覆盖决定 |
| 智空间状态检查、SSO 入口、推送本地技能 | 同上默认源站 | 商店行已挂载时复用商店的生效客户端；仅挂载智空间时用 `agentSpace.apiBaseUrl` |
| 技能工作室对话与编译 | 宿主当前「默认模型」对应的模型提供方 | DSH 的 `llm` 服务与默认模型设置；本插件不保存模型密钥、不单独配置模型 |
| 点击登录弹窗的注册链接 | 浏览器跳转到生效平台地址（Quseit 附带 `?redirect=register`，SkillHub 为 `/register`） | 与当前后端生效源站一致；不再由 `brand.yml` 的 `skills_store_home_url` 决定 |

- 运行时网络覆盖只校验 `http(s)` 且规范化尾部斜杠，允许明文 `http:`。生产部署应使用受信任的 `https:` 源站；指向不可信地址会把之后的登录邮箱、密码与 bearer token 发给该地址。
- 本插件不引入遥测、统计或额外第三方请求；依赖包本身的构建与运行行为见各自许可与宿主策略。
- 宿主挂载的商店、智空间与工作室路由都先经过 `ctx.connection.admit(req)`（DSH Connection 准入），未通过返回 401/403；工作室随后才校验方法与 JSON 体大小。

## 部署与清理建议

1. 限制 `$DSH_HOME` 与 profile 目录的操作系统访问权限；备份这些目录时按含敏感数据对待（存储域可能含会话令牌、记住的邮箱与限流记录，凭据库另由宿主管理）。
2. 使用 `https:` 平台源站；不要把来源不明的 `brand.yml`、profile patch 或 tarball 导入生产环境。插件默认 `private: true`，只从本仓库受控构建分发。
3. 对外共享日志或排障信息前先脱敏：本插件不把令牌写日志，但 profile/home 路径、邮箱与业务数据仍可能出现。
4. 卸载或转交设备前：先在商店界面取消记住密码并退出登录，再在平台侧撤销会话；仅删除插件包不会自动清除 DSH 的存储域与凭据库记录，需按 DSH 的凭据/存储管理方式另行清理。
5. 修改网络设置或品牌配置后确认地址与预期一致；若怀疑凭据泄露，立即在平台撤销会话并更换密码。

## 依赖与第三方声明

- 插件自身以 MIT 许可发布，见仓库 [LICENSE](../LICENSE) 与包内 [LICENSE](../plugins/quseit-agent/LICENSE)。
- 包内 `skills/yao-meta-skill/` 为第三方 MIT 内容，来源、版本与更新方式见 [NOTICE.md](../plugins/quseit-agent/skills/yao-meta-skill/NOTICE.md)。它只是提示词/撰写规范文本，不执行代码，也不参与凭据处理。

漏洞报告渠道见 [SECURITY.md](../SECURITY.md)。
