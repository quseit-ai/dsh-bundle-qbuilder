# 配置参考

本文列出 `dsh-quseit-agent` 三行的全部配置键与默认值，依据 `src/store/`、`src/studio/index.ts` 的 Schemastery 定义。默认值中的 `$DSH_HOME` 是 DSH 的 home 目录（宿主 `dshHomePath()` 解析）。

## 配置写在哪里

- **插件管理页**：每行展开的配置表单直接写该行 `config`。
- **profile patch**：在目标行 `config:` 下写对应键。DSH 的层规则是后应用层按行胜出，且**整行 `config` 被替换而不是深度合并**；手写 patch 覆盖某行时请重述该行需要的全部配置键，或只写要改的键并确认 schema 默认值可接受。插件自带的 `cordis.patch.yml` 只插入行，不写 `config`。

```yaml
# 示例：在 profile 自己的 cordis.patch.yml 里调整工作室超时
- id: quseit-skill-studio
  config:
    timeoutMs: 180000
```

## 行 `quseit-skill-store`

`src/store/index.ts` 的 `Config` 由 `brand`、`store`、`agentSpace` 三节组成，对应三个子 fiber。

### `brand`

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `brand.brandFile` | string | `$DSH_HOME/brand.yml` | 部署者品牌覆盖文件。文件不存在时沿用包内品牌；存在时按键覆盖 |

品牌生效顺序：代码内置默认快照 → 包内 `brand.yml` → `brand.brandFile` 文件。包内 `brand.yml` 随 tarball 发布，本包只设置 `product.name: DeepSeek Harness` 与 `replace_logo: false`；代码默认快照区分 Desktop（默认启用站点账号平台）与 Web（默认不启用，空账号平台）。部署文件顶层只接受 `product`、`auth`、`skills_store_home_url`，出现未知顶层键或类型不符会报错并阻止品牌快照加载。**插件不再替换 DSH 侧栏左上角的 Logo 与标题**：客户端不再占用侧栏品牌槽位，也不向页面注入 `__DSHX_BRAND__`，快照仅通过 `dshxBrand` 服务供宿主插件使用；`product.*` 键为兼容既有 `brand.yml` 保留但不再影响界面。

| `brand.yml` 键 | 必填条件 | 说明 |
| --- | --- | --- |
| `product.name` | 写 `product` 块时必填 | 为兼容保留；不再影响侧栏标题 |
| `product.replace_logo` | 可选布尔 | 为兼容保留；不再替换官方图标（侧栏始终使用 DSH 官方 Logo 与标题） |
| `auth.enabled` | 写 `auth` 块时必填布尔 | 是否启用站点账号平台 |
| `auth.aas_platform` | 写 `auth` 块时必填布尔 | 品牌快照是否展示智空间入口；默认 `true` |
| `auth.api_base_url` | `auth.enabled: true` 时必填非空字符串 | 品牌快照里的平台地址；代码默认 Desktop 为 `https://api.quseit.cn`、Web 为空 |
| `auth.org_code` | `auth.enabled: true` 时必填非空字符串 | 品牌快照里的组织码；代码默认 Desktop 为 `QUSEIT66`、Web 为空 |
| `skills_store_home_url` | 可选，必须 `http(s)://` URL | 仍会被解析并放入品牌快照；自 0.2.12 起注册链接改由**生效的平台地址**加 `?redirect=register` 生成，此键不再驱动该链接，仅为兼容保留 |

品牌快照的 `auth` 段供宿主/浏览器读取站点账号配置；技能商店实际请求的 SaaS 地址由下面的 `store.apiBaseUrl` 与运行时网络覆盖决定，两者不要混淆。

### `store`

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `store.backend` | string | `quseit` | 默认商店后端：`quseit` 或 `skillhub`；设置页可运行时切换并记入存储域 |
| `store.apiBaseUrl` | string | `https://api.quseit.cn` | Quseit 后端与平台账号接口的默认源站；运行时网络覆盖优先于它 |
| `store.skillHubBaseUrl` | string | `http://127.0.0.1:8000` | SkillHub 后端的默认源站，与 Quseit 网络覆盖相互隔离 |
| `store.orgCode` | string | `QUSEIT66` | 随每次请求发送的组织码 |
| `store.tokenRef` | string | `QUSEIT_SAAS_TOKEN` | 宿主凭据库中保存 bearer token 的引用名；智空间读取同一引用 |
| `store.rememberRef` | string | `QUSEIT_SAAS_PASSWORD` | 宿主凭据库中保存「记住账号和密码」密码的引用名 |
| `store.storeDir` | string | `$DSH_HOME/store-skills` | 从商店安装的技能根目录，以 `0700` 创建；每个技能落 `<storeDir>/<slug>/` |
| `store.pluginDir` | string | `$DSH_HOME/store-plugins` | 从商店安装的插件缓存根目录，以 `0700` 创建；每个插件落 `<pluginDir>/<backend>/<slug>/<version>/<id>/` |
| `store.timeoutMs` | 正整数 | `15000` | 单次平台 JSON 请求超时（毫秒）；技能归档下载与上传至少使用 5 分钟超时，不受较小配置限制 |
| `store.maxBodyBytes` | 正整数 | `65536` | 商店路由接受的 JSON 请求体上限（字节） |
| `store.loginRateLimitWindowMs` | 正整数 | `60000` | 失败登录计数窗口（毫秒） |
| `store.loginRateLimitMaxAttempts` | 正整数 | `10` | 每个远端地址在窗口内允许的失败登录次数，超出返回限流错误；只有平台明确拒绝才计失败 |

**运行时网络覆盖**：登录弹窗的设置入口（齿轮）读写 `/api/skills/network`，作用于当前商店后端。Quseit 的 `apiBaseUrl` 规范化为 `http(s)` 源站、去掉尾部斜杠，存于 `skill_store` 存储域的 global `network.apiBaseUrl`；SkillHub 使用独立的 `skillhubNetwork.apiBaseUrl`，默认 `store.skillHubBaseUrl`；留空恢复配置默认值。**修改为不同地址会清除该后端旧账号会话**（Quseit 还会清除记住的凭据）；地址未变则保留。商店设置页顶部可切换 `store.backend`：`quseit` 展示为「官方托管」、`skillhub` 展示为「私有部署」；选择「私有部署」会要求先填写以 `http://` 或 `https://` 开头的私有部署地址，校验通过后才切换并写入 global `backend` 与 `skillhubNetwork.apiBaseUrl`（`POST /api/skills/backend` 可同时携带 `apiBaseUrl`，非空且为 http(s) URL 才接受，响应额外返回 `apiBaseUrl`/`defaultApiBaseUrl`/`overridden` 与两个后端的 `addresses`）。私有部署模式下设置页展示当前地址并提供「修改地址」，各后端会话互不影响。

**插件商店与本地发布**：设置页提供技能/插件两个 Tab，支持从当前后端安装/卸载 DSH 与 QBUILDER 插件；设置页不再展示「发布本地插件」入口（`localPluginPublish` 能力关闭），本地插件改为在对话中通过 `/quseit-plugin-publish-to-hub <dir> [--category=<key>] [--yes]` 命令或 `publish_plugin_to_store` 工具预览并发布（自动识别 `extension.json` / 扩展形态 `manifest.json` / `package.json` 的 `dsh.bundle` / `plugin.json`）。DSH 插件经宿主可选服务 `pluginManager.installBundle/removeBundle` 安装/卸载；QBUILDER 插件需要宿主注入可选适配器服务 `qbuilderExtensionInstaller`（`install({directory, extensionId, manifest})` / `remove({extensionId})`），缺失时返回结构化错误，不直接写 QBuilder 状态目录。对话工具另有 `plugin_market` 与 `publish_plugin_to_store`，技能商店仍保留既有工具与命令。

### `agentSpace`

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `agentSpace.enabled` | boolean | `false` | 显式部署开关：为 `true` 时即使品牌快照的 `auth.aas_platform` 为 `false` 也视为部署提供智空间；为 `false` 时回退看 `auth.aas_platform`（默认 `true`）。部署开关之外，还需已登录账号的活动组织具备权益（`/api/v1/auth/me` 对应成员 `aas_enabled: true`）才显示入口 |
| `agentSpace.apiBaseUrl` | string | `https://api.quseit.cn` | 无商店行时的平台源站；有商店行时复用商店客户端 |
| `agentSpace.orgCode` | string | `QUSEIT66` | 组织码 |
| `agentSpace.tokenRef` | string | `QUSEIT_SAAS_TOKEN` | 读取站内账号 bearer token 的凭据引用 |
| `agentSpace.timeoutMs` | 正整数 | `15000` | 单次请求超时（毫秒） |
| `agentSpace.maxBodyBytes` | 正整数 | `65536` | 路由接受的 JSON 请求体上限（字节） |

## 行 `quseit-skill-studio`

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `skillsDir` | string | `$DSH_HOME/skills` | 编译产物写入根目录，编译结果落 `<skillsDir>/<slug>/SKILL.md`；默认即宿主监听的用户技能根，写入后无需重启 |
| `maxBodyBytes` | 正整数 | `65536` | `/api/skill-studio/{chat,compile}` 的 JSON 请求体上限（字节） |
| `timeoutMs` | 正整数 | `120000` | 单次模型调用端到端期限（毫秒）；对话与编译各自受它约束 |
| `maxSkillFileBytes` | 正整数 | `262144` | 生成的 `SKILL.md` 大小上限（字节） |

模型没有本行配置：工作室始终解析宿主「默认模型」设置并在每次调用时取当前路由；未配置时聊天/编译界面提示先到设置里选择模型。接口与交互见 [插件 README](../plugins/quseit-agent/README.md#技能工作室quseit-skill-studio)。

## 行 `quseit-agent`（承载行）

`Config` 是空对象 schema，没有配置键。这一行只负责贡献唯一浏览器 bundle 与注册内置 `yao-meta-skill`；启停语义见 [架构文档](architecture.md#dsh-quseit-agent单包多组件)。

## 相关文档

- [数据与安全](data-and-security.md)：令牌、密码、存储域与出站地址
- [发布指南](release.md)：修改配置默认值后的发布流程
