# dsh-quseit-store

Quseit 的站点定制插件：在原生 dsh Web / Desktop profile 之上提供品牌、技能商店和智空间入口。
一个包同时是 bundle 层、Host 插件和浏览器插件，装进 profile 只占 `cordis.patch.yml` 里的一行。

> 本目录是仓库 `plugins/quseit-store/` 里的一个 workspace 子包；仓库级说明见根 README。
> 包名原为 `dsh-bundle-qbuilder`，现更名为 `dsh-quseit-store`；bundle 行 id `dshx-qbuilder` 保持不变。

本插件是从 [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 仓库的
`custom/dsh-bundle-qbuilder/`（旧路径，历史名）拆出来的独立开发包：

- 运行时依赖改成 npm registry 版本（原来的 `workspace:*` 已替换），不再需要 harness checkout；
- 客户端打包预设 `packages/client/tsdown.client.ts` 已 vendor 到仓库根 `tools/client-bundle/`；
- `lib/` 由本包自己构建，`pnpm pack` 出的 tarball 可直接导入 DSH Desktop；
- 依赖版本统一由根 `pnpm-workspace.yaml` 的 catalog 提供。

## 目录结构

| 路径 | 内容 |
| --- | --- |
| `src/index.ts` | Host 半：挂载 `brand` / `store` / `agentSpace` 三个子 fiber |
| `src/brand.ts` | 读取打包的 `brand.yml`，再按键合并 `$DSH_HOME/brand.yml`，注入 `__DSHX_BRAND__` |
| `src/store/` | 技能商店：打包、预览、发布、组织库、购买、安装；以及 `publish_skill_to_store` / `skill_market` 聊天工具 |
| `src/skill-pack/` | 确定性归档构建（固定时间戳、排序、BOM 容错、密钥扫描） |
| `src/agent-space/` | SSO 入口与本地技能推送 |
| `src/client/` | 浏览器半：侧栏品牌、设置里的技能商店分区 |
| `src/build/regions.ts` | 把构建机绝对路径从产物的 `//#region` 注释里去掉 |
| 仓库根 `tools/client-bundle/` | vendored 的上游客户端打包预设，各插件共用（见下文「与上游同步」） |
| `docs/` | 改造方案与聊天工具设计（拆分前编写，文中的 `custom/...` 是旧路径；文档内的相对路径相对于本插件目录） |
| `test/` | 单元测试 |
| `e2e/` | HTTP 验收脚本、Desktop 探针、SaaS mock |
| `cordis.patch.yml` | bundle 层：插入 `dshx-qbuilder` 行 |
| `brand.yml` | 随包发布的品牌默认值 |

## 环境要求

- Node.js ≥ 22.18（测试直接 `import` `.ts`，依赖内置类型剥离）
- pnpm 10+

## 构建与检查

```sh
pnpm install        # prepare 会自动执行一次 bundle
pnpm run bundle     # tsdown：lib/index.js + lib/client.js
pnpm run check      # tsc -p tsconfig.json
pnpm test           # node --test "test/*.test.mjs"
```

`lib/` 和 `*.tgz` 都不入库（见 `.gitignore`）。

## 打包并导入 DSH Desktop

```sh
pnpm pack
# 产物：plugins/quseit-store/dsh-quseit-store-<version>.tgz（prepack 会先重新构建）
```

在 DSH Desktop 的插件管理器里把该 `.tgz` 作为安装 spec 导入（插件管理器支持
registry 名、绝对路径、git 地址和 tarball），或等价地在 profile 上执行：

```sh
dsh plugin --profile desktop add <绝对路径>/dsh-quseit-store-0.0.3.tgz
```

装完重启应用。tarball 只带 `lib/`、`brand.yml`、`cordis.patch.yml` 和
`package.json`；`fflate`、`js-yaml`、`zod` 会由 profile 的 pnpm 从 registry 安装，
`@deepseek-ai/*` 作为 peer 由 DSH 安装本身提供。

改版本号时同步 `package.json` 的 `version`（打包文件名取自它）。

## 配置

bundle 行只有一行，分区配置嵌在 `config` 下：

```yaml
- id: dshx-qbuilder
  name: dsh-quseit-store
  config:
    brand: { brandFile: ... }
    store: { apiBaseUrl: ..., orgCode: ... }
    agentSpace: { enabled: true }
```

品牌默认值按面区分：Desktop 默认使用站点平台账号（`https://api.quseit.cn` / `QUSEIT66`），
Web 默认关闭 `auth.enabled`、由技能商店自己发起登录。部署侧的 `$DSH_HOME/brand.yml`
按键覆盖打包值；`brand.yml` 的 `product.replace_logo` 控制是否替换侧栏标志。
`skills_store_home_url`（默认 `https://www.quseit.com/dsh-qbuilder/`）是登录弹窗底部
「还没有账号？注册新账号」链接的落点，置空即隐藏该链接。

## 测试

```sh
pnpm test                      # 单元测试，无需 DSH
node e2e/run-e2e.mjs           # HTTP 验收：需要 PATH 上的 dsh 和已安装的 web profile
node e2e/run-e2e.mjs --dsh <cli> --keep
```

`run-e2e.mjs` 用目录 junction 复用已安装 profile 的 `node_modules`，在临时 `$DSH_HOME`
启动真实 `dsh web`，不碰已安装 profile 的会话和凭据。

Desktop 相关脚本（`prepare-desktop-home.mjs` / `check-desktop.mjs`）驱动的是
**未打包**的 Electron shell，它不是本仓库的一部分：运行 `check-desktop.mjs` 时必须用
`--repository <harness checkout>` 或 `$DSH_REPOSITORY` 指向上游 checkout。日常验证
直接走上面的打包导入流程即可。

## 与上游同步

- `devDependencies` 里的 `@deepseek-ai/*` 与 `zod` 必须和目标运行时发布的包**完全同版**：
  `cordis 4.0.6-alpha.2`、`schemastery 3.18.6-alpha.2`、`zod 4.4.3`。版本漂移会让 tsc
  同时加载两份同名类型（例如 zod 4.4.3 与 4.6.7），触发
  `Type instantiation is excessively deep`，`pnpm run check` 会从 10 秒退化到分钟级并可能 OOM。
  升级运行时包时先同步这几个版本，再跑 `pnpm install && pnpm run check` 确认仍是秒级。
- 版本同步现在由仓库根 `pnpm-workspace.yaml` 的 catalog 负责：本包 `package.json`
  的依赖值一律是 `catalog:`，升级只改 catalog 一处（详见根 README「与上游同步」）。
- 仓库根 `tools/client-bundle/` 是从 deepseek-harness `packages/client/tsdown.client.ts`
  （0.2.2-alpha.3）连同其 `modules/`、`web/`、`scripts/` 依赖一起复制的。上游改动客户端产物格式、
  模块表或实验策略时，需要整体重新同步该目录。
- `src/client/assets.d.ts` 等类型声明是为独立编译准备的，不继承上游 workspace 类型。
- `docs/` 里的方案文档写作时仍在 harness 仓库内，路径以 `custom/` 开头；拆分后应读作本插件目录的相对路径。
