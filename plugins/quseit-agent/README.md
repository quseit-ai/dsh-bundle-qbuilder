# dsh-quseit-agent

Quseit 站点定制 DSH 插件的**单包多组件**形态：一个 tarball 安装，DSH 插件
管理界面按组件行启停。

## 组件（= patch 行）

| 行 id | 入口 | 宿主职责 | 浏览器 UI |
| --- | --- | --- | --- |
| `quseit-skill-store` | `dsh-quseit-agent/store` | 品牌注入、技能商店（SaaS 打包/购买/安装）、智空间入口 | 侧栏品牌位 + 设置分区 |
| `quseit-skill-studio` | `dsh-quseit-agent/studio` | 技能工作室（开发中，占位） | 工作室面板（开发中） |
| `quseit-agent`（承载行） | `dsh-quseit-agent` | 无——仅贡献唯一浏览器 bundle | 关闭 = 全部浏览器界面消失 |

浏览器半边按 `plugin-inventory` 行状态动态挂载（`src/client/enablement.ts`），
`plugin-manager/changed` 事件驱动刷新；清单读取失败时保守全挂。

## 日常

```sh
pnpm pack          # 产物 dsh-quseit-agent-<version>.tgz（prepack 自动构建）
pnpm test          # 单测（无需 DSH）
node e2e/run-e2e.mjs  # 需同步 harness 副本后运行（见仓库根 README 版本纪律）
```

行显示名/描述在各自的 `locale/{en,zh}.json`（`meta.title`/`meta.description`；
管理界面按 subpath 解析，目录内只允许语言 id 文件名）。
