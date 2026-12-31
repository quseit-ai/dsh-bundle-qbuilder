# dsh-quseit-agent

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[English](README.en.md) | 中文

QUSEIT 站点定制的 DeepSeek Harness（DSH）插件，**单包多组件**：一个 tarball 安装，在 DSH 插件管理界面按组件行启停。包默认 `private: true`，以仓库构建的 tarball / GitHub Release 附件分发，不发布到 npm。默认连接 QUSEIT SaaS 平台，后端不在本仓库内；其他部署需自行替换平台配置。

- 包名：`dsh-quseit-agent`
- 版本：见 `package.json`，变更见 [CHANGELOG.md](CHANGELOG.md)
- 兼容范围（`engines.dsh`）：`>=0.2.1-rc.1 <0.4.0-rc.2`；开发构建要求 Node.js ≥ 22.18、pnpm ≥ 10
- 许可：[MIT](LICENSE)；第三方组件与随包许可证文本见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

## 组件（= patch 行）

`cordis.patch.yml` 插入三行。组件行使用 subpath 入口，只贡献宿主半边；承载行使用精确包名，唯一贡献浏览器 bundle。

| 行 id | 入口 | 宿主职责 | 浏览器 UI |
| --- | --- | --- | --- |
| `quseit-skill-store` | `dsh-quseit-agent/store` | 技能商店（官方托管 / 私有部署双后端、插件商店、网络设置、记住登录）、智空间入口，以及供宿主读取的 `dshxBrand` 账号快照（不替换侧栏 Logo/标题） | 侧栏「技能商店」导航入口（位于「技能工作室」下方）+ 设置页「技能商店」分区（标题「QUSEIT 技能商店」；技能/插件 Tab、后端切换、私有部署地址） |
| `quseit-skill-studio` | `dsh-quseit-agent/studio` | 技能工作室：对话式认知编译器、二次调默认模型生成 `SKILL.md`、原子写入 `$DSH_HOME/skills` | 侧栏「技能工作室」面板（内容区标题「QUSEIT 技能工作室」：聊天 + 追问卡 + 覆盖率） |
| `quseit-agent`（承载行） | `dsh-quseit-agent` | 注册内置的 `yao-meta-skill` 技能；仅贡献唯一浏览器 bundle | 插件管理器显示名「QUSEIT 技能中心」；关闭 = 全部浏览器界面消失、内置技能注册停止；组件行的宿主路由继续运行 |

浏览器半边按 `plugin-inventory` 行状态动态挂载（`src/client/enablement.ts`），`plugin-manager/changed` 事件驱动刷新；清单读取失败时保守全挂。单独关闭组件行只停该组件的宿主路由与界面。

## 安装与升级

需要已在运行的 DSH 运行时（Web / CLI profile，或桌面端应用）。

- **CLI / Web profile**：`dsh plugin --profile <name> add ./dsh-quseit-agent-<version>.tgz`
- **桌面端**：profile 由 Electron 托管，不能直接 `dsh plugin`；在应用内插件管理器的导入入口选择 tarball。

每次重新分发前先提升 `package.json` 版本并更新 `CHANGELOG.md`：管理器会缓存同版本 tgz，同版本重装可能仍是旧内容。正式版本通过推送 `v<version>` tag 触发 [Release 工作流](../../.github/workflows/release.yml) 自动构建并附上 tarball 与 SHA-256；本地发布步骤见仓库 [发布指南](../../docs/release.md)。

## 配置概览

配置写在插件管理页对应行，或 profile patch 对应行的 `config:` 下。完整键、默认值与覆盖规则见仓库 [配置文档](../../docs/configuration.md)。

| 行 | 配置键 | 默认值 |
| --- | --- | --- |
| `quseit-skill-store` | `brand.brandFile` | `$DSH_HOME/brand.yml`（不存在时使用包内 `brand.yml` 与代码默认值） |
| | `store.backend` | `quseit`（官方托管，默认）/ `skillhub`（私有部署） |
| | `store.apiBaseUrl` / `store.orgCode` | `https://api.quseit.cn` / `QUSEIT66` |
| | `store.skillHubBaseUrl` | `http://127.0.0.1:8000` |
| | `store.storeDir` / `store.pluginDir` | `$DSH_HOME/store-skills` / `$DSH_HOME/store-plugins` |
| | `store.tokenRef` / `store.rememberRef` | `QUSEIT_SAAS_TOKEN` / `QUSEIT_SAAS_PASSWORD` |
| | `store.timeoutMs` / `store.maxBodyBytes` | `15000` / `65536` |
| | `store.loginRateLimitWindowMs` / `store.loginRateLimitMaxAttempts` | `60000` / `10` |
| | `agentSpace.enabled` | `false`（`false` 时回退看 `brand.yml` 的 `auth.aas_platform`，默认 `true`；另需账号活动组织具备智空间权益） |
| | `agentSpace.apiBaseUrl` / `orgCode` / `tokenRef` | 同商店默认值（挂载了商店行时复用商店客户端） |
| | `agentSpace.timeoutMs` / `maxBodyBytes` | `15000` / `65536` |
| `quseit-skill-studio` | `skillsDir` | `$DSH_HOME/skills` |
| | `maxBodyBytes` / `maxSkillFileBytes` | `65536` / `262144` |
| | `timeoutMs` | `120000` |
| `quseit-agent` | 无配置 | — |

设置页「技能商店」分区支持官方托管（`quseit`）与私有部署（`skillhub`）双后端、插件安装与卸载；登录弹窗里的设置入口可查看生效的平台地址并保存运行时覆盖，清空即恢复配置默认值。令牌与密码只保存在宿主侧，详见 [数据与安全](../../docs/data-and-security.md)。

## 技能商店（quseit-skill-store）

侧栏「技能商店」入口（位于「技能工作室」下方，主面板 key `skill-store`）与设置页「技能商店」分区（页面标题「QUSEIT 技能商店」，导航标签「技能商店」）共用同一商店界面，提供技能与插件两个 Tab，可浏览组织库并直接安装/卸载：

- 后端在页面顶部切换：**官方托管**（`store.backend = quseit`，默认）或**私有部署**（`store.backend = skillhub`）。选择「私有部署」必须先填写以 `http://` 或 `https://` 开头的私有部署 API 地址，校验通过后才切换并保存；页面会展示当前私有部署地址并支持「修改地址」。
- 登录弹窗内的齿轮可查看并保存当前后端的运行时地址覆盖（`/api/skills/network`）；切换到不同地址会清除该后端旧会话（官方托管还会清除记住的凭据）。
- 插件安装/卸载依赖宿主可选服务 `pluginManager.installBundle/removeBundle`（DSH 插件）与 `qbuilderExtensionInstaller`（QBUILDER 插件）；插件缓存位于 `store.pluginDir`。
- 本地插件发布不在设置页展示组件，改为在对话中通过 `/quseit-plugin-publish-to-hub <dir> [--category=<key>] [--yes]` 命令或 `publish_plugin_to_store` 工具触发；`plugin_market` 工具可浏览插件市场。
- 插件不替换 DeepSeek Harness 侧栏左上角的 Logo 与标题；`brand.yml` 的 `auth` 配置仍供宿主读取（如智空间入口），`product.name` / `product.replace_logo` 仅为兼容保留。

## 技能工作室（quseit-skill-studio）

![技能工作室界面：左侧对话，右侧五个维度的覆盖率](../../docs/assets/screenshots/skill-studio.png)

行 `quseit-skill-studio` 提供对话式技能创建（内容区标题「QUSEIT 技能工作室」，侧栏导航为「技能工作室」）：认知编译器在 5 个维度上追问并跟踪覆盖率，点击「编译技能」后由宿主二次调用默认模型生成 `SKILL.md`，原子写入 `$DSH_HOME/skills/<slug>/`，`dsh-skill-filesystem` 的目录 watch 立即发现，无需重启。

- 关闭该行：宿主路由与工作室界面一起消失，商店组件不受影响。
- 模型：始终跟随「默认模型」设置，本行没有模型配置；未配置时界面提示先到设置中选择模型。
- 请求：`POST /api/skill-studio/chat`（SSE 流式对话）、`POST /api/skill-studio/compile`（SSE 阶段事件 + 结果）；需要宿主 Connection 准入。
- 撰写规范：包内 `skills/yao-meta-skill/`（MIT，见 `NOTICE.md` 与 `LICENSE`）随 tarball 发布；承载行以最低优先级（rank 600）把它注册到 `ctx.skills` 供 agent 调用——商店已安装同名技能时以用户版本为准，未安装时内置副本兜底；编译提示词则直接内联其中 6 篇方法论文档。外部改动只需替换该目录并重跑单测。

## 显示名与图标

- 当前显示名：承载行「QUSEIT 技能中心」（`QUSEIT Skill Center`）、商店行「QUSEIT 技能商店」（`QUSEIT Skill Store`）、工作室行「QUSEIT 技能工作室」（`QUSEIT Skill Studio`）。
- 行显示名/描述在各自的 `locale/{en,zh}.json`（`meta.title`/`meta.description`）。宿主按完整 specifier 解析 `<specifier>/locale/en.json`，因此每个可切换入口独占一个 locale 目录：`locale/`、`store/locale/`、`studio/locale/`；目录内只允许语言 id 文件名，不能放其他 `.json`。
- 三行共用站点图标 `assets/icon.png`（500×500 PNG，16 KB，低于宿主 256 KiB 上限）。承载行通过清单 `"icon": "assets/icon.png"` 声明，组件行通过 `./store/icon`、`./studio/icon` 导出解析；`./icon` 同时供直接按图标资源引用的场景使用。

## 开发与验证

在包目录 `plugins/quseit-agent/` 或仓库根用 `pnpm --filter dsh-quseit-agent …` 执行：

```sh
pnpm bundle        # tsdown：生成 lib/index.js、lib/store.js、lib/studio.js、lib/client.js
pnpm check         # tsc --noEmit
pnpm test          # node --test，单测无需 DSH
pnpm pack          # prepack 自动构建，产物 dsh-quseit-agent-<version>.tgz（gitignore）
node e2e/run-e2e.mjs  # 需先把新构建同步到 harness 检出的副本，见开发指南
```

`pnpm run verify`（仓库根）会校验包元数据、图标、导出目标与 vendored 预设完整性。源码布局、e2e 同步、上游版本纪律见 [开发指南](../../docs/development.md)，仓库整体结构见 [架构文档](../../docs/architecture.md)。

## 文档

- [第三方声明](THIRD_PARTY_NOTICES.md) · [CHANGELOG.md](CHANGELOG.md) · [English README](README.en.md)
- [架构文档](../../docs/architecture.md)
- [配置参考](../../docs/configuration.md)
- [数据与安全](../../docs/data-and-security.md)
- [开发指南](../../docs/development.md) · [发布指南](../../docs/release.md)
- [贡献指南](../../CONTRIBUTING.md) · [行为准则](../../CODE_OF_CONDUCT.md) · [安全策略](../../SECURITY.md)
