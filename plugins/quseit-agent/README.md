# dsh-quseit-agent

Quseit 站点定制 DSH 插件的**单包多组件**形态：一个 tarball 安装，DSH 插件
管理界面按组件行启停。

## 组件（= patch 行）

| 行 id | 入口 | 宿主职责 | 浏览器 UI |
| --- | --- | --- | --- |
| `quseit-skill-store` | `dsh-quseit-agent/store` | 品牌注入、技能商店（SaaS 打包/购买/安装）、智空间入口 | 侧栏品牌位 + 设置分区 |
| `quseit-skill-studio` | `dsh-quseit-agent/studio` | 技能工作室：对话式认知编译器、二次调默认模型生成 SKILL.md、原子写入 `$DSH_HOME/skills` | 侧栏工作室面板（聊天 + 追问卡 + 覆盖率） |
| `quseit-agent`（承载行） | `dsh-quseit-agent` | 注册内置的 `yao-meta-skill` 技能；仅贡献唯一浏览器 bundle | 关闭 = 全部浏览器界面消失 |

浏览器半边按 `plugin-inventory` 行状态动态挂载（`src/client/enablement.ts`），
`plugin-manager/changed` 事件驱动刷新；清单读取失败时保守全挂。

## 技能工作室（quseit-skill-studio）

行 `quseit-skill-studio` 提供对话式技能创建：认知编译器在 5 个维度上追问并
跟踪覆盖率，点击「编译技能」后由宿主二次调用默认模型生成 `SKILL.md`，原子写入
`$DSH_HOME/skills/<slug>/`，`dsh-skill-filesystem` 的目录 watch 立即发现，无需
重启。

- 配置（插件管理页该行）：`skillsDir`（默认 `$DSH_HOME/skills`）、
  `maxBodyBytes`（默认 64 KiB）、`timeoutMs`（默认 120000）、
  `maxSkillFileBytes`（默认 256 KiB）。
- 关闭该行：宿主路由与工作室界面一起消失，商店组件不受影响。
- 模型：始终跟随「默认模型」设置；未配置时界面提示先到设置中选择模型。
- 请求：`POST /api/skill-studio/chat`（SSE 流式对话）、
  `POST /api/skill-studio/compile`（SSE 阶段事件 + 结果）。
- 撰写规范：包内 `skills/yao-meta-skill/`（MIT，见 `NOTICE.md`）随 tarball
  发布；承载行以最低优先级（rank 600）把它注册到 `ctx.skills` 供 agent 调用
  ——商店已安装同名技能时以用户版本为准，未安装时内置副本兜底；编译提示词
  则直接内联其中 6 篇方法论文档。外部改动只需替换该目录并重跑单测。

## 日常

```sh
pnpm pack          # 产物 dsh-quseit-agent-<version>.tgz（prepack 自动构建）
pnpm test          # 单测（无需 DSH）
node e2e/run-e2e.mjs  # 需同步 harness 副本后运行（见仓库根 README 版本纪律）
```

行显示名/描述在各自的 `locale/{en,zh}.json`（`meta.title`/`meta.description`；
管理界面按 subpath 解析，目录内只允许语言 id 文件名）。
