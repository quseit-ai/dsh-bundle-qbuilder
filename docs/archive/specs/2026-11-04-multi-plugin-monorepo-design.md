# 多插件 monorepo 改造设计

> **历史设计记录（归档）**：记录 2026-11-04 的 monorepo 化决策；其中 `plugins/qbuilder/`、`plugins/quseit-store/` 等路径已被后续重组取代。仅作追溯，不作为现状依据。现状见[架构文档](../../architecture.md)，归档索引见[归档说明](../README.md)。

日期:2026-11-04 · 状态:已与用户逐节确认(§1 结构与约定、§2 占位插件与验证)

## 背景与目标

本仓库目前只放一个 DSH 插件(`dsh-bundle-qbuilder`)。目标是把它改造成可存放
**多个** DSH 插件的 pnpm workspace 仓库,并用一个最小占位插件实证两件事:

1. 多个插件各自的 `cordis.patch.yml` bundle patch 能在同一 profile 里干净叠加;
2. 纯 Node(无浏览器半)插件在本结构下可打包、可安装、可挂载。

**不在范围内**:仓库名/目录改名;开发真实的第二个插件。

## 方案选择

- **A(选定)**:pnpm workspace + `plugins/` + 共享 catalog。单一 lockfile,catalog
  把"运行时版本必须完全同版"从纪律变成结构保证。
- B(否决):同仓库各自独立、每插件一份 lockfile——人肉同步与版本纪律相悖。
- C(否决):client-bundle 预设下放到每插件——只有各插件面向不同运行时版本才
  需要,当前所有站点插件同一运行时,YAGNI。

## 目标布局

```
dsh-bundle-qbuilder/              仓库根
├─ pnpm-workspace.yaml            + packages: ['plugins/*'] + catalog(minimumReleaseAgeExclude 原样保留)
├─ package.json                   根包:private,仅聚合脚本(见下)
├─ pnpm-lock.yaml                 单一 lockfile
├─ README.md                      索引 + "如何新增插件"约定
├─ docs/                          仓库级文档(本 spec 所在;superpowers/ 流程文档)
├─ tools/client-bundle/           原地不动(预设按自身位置定位仓库根)
└─ plugins/
   ├─ qbuilder/                   现有插件整体 git mv(见迁移明细)
   └─ placeholder/                最小占位插件(见占位插件设计)
```

根 `package.json`(name `dsh-site-plugins`,`private: true`,`"version": "0.0.0"`,
无 devDependencies),脚本全部 `-r` 聚合:

```json
{
  "name": "dsh-site-plugins",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "bundle": "pnpm -r run bundle",
    "check": "pnpm -r run check",
    "test": "pnpm -r run test",
    "pack:all": "pnpm -r pack"
  }
}
```

e2e 不聚合(需要 PATH 上的 dsh 与已装 profile),按插件调用。

## workspace 与 catalog 约定

`pnpm-workspace.yaml` 新增:

```yaml
packages: ['plugins/*']
catalog:
  '@deepseek-ai/cordis': 4.0.6-alpha.2
  '@deepseek-ai/schemastery': 3.18.6-alpha.2
  zod: 4.4.3        # runtime 依赖,必须精确
  fflate: ^0.8.2
  js-yaml: ^4.3.2
  # qbuilder devDeps 中全部 @deepseek-ai/* 同样入 catalog
```

- 插件 `dependencies` / `devDependencies` 一律写 `catalog:`;`pnpm pack` 会把
  tarball 内的 `catalog:` 替换为解析出的真实版本(验证第 3 步解包确认)。
- `peerDependencies` 保持字面量区间:它是给运行时的契约描述,宽松区间
  (`>=4.0.5 <5`)无需同步。
- 升级运行时 = 只改 catalog 一处 → `pnpm install && pnpm -r run check`。
  README"与上游同步"一节改写为该流程。

## 现有插件的迁移明细

整体 `git mv` 进 `plugins/qbuilder/`(保留历史):`src/`、`test/`、`e2e/`、
`tsconfig.json`、`brand.yml`、`cordis.patch.yml`、`tsdown.config.ts`、
`package.json`;`docs/DESIGN.chat-tools.zh.md`、`docs/UI_REVAMP_PLAN.zh.md`
是 qbuilder 专属文档,移入 `plugins/qbuilder/docs/`(根 `docs/` 只留仓库级文档)。
`package.json` 的 `name`(`dsh-bundle-qbuilder`)、`version`、`dsh` 段均不变,
仅依赖版本改写为 `catalog:`。

内容修改只有两处:

1. `tsdown.config.ts` 对 vendored 预设的导入改为
   `../../tools/client-bundle/tsdown.client.ts`(对 `./src/build/regions.ts`
   的导入随包移动,不变)。
2. `tsdown.config.ts` 中 `stripBuildRoot(code, import.meta.dirname)` 的第二参
   改为 `resolve(import.meta.dirname, '../..')`(workspace 根)。移动后
   `import.meta.dirname` = `plugins/qbuilder`,不再覆盖 `tools/client-bundle/`
   的路径,产物 `//#region` 注释会泄漏构建机绝对路径——正是该插件要防的。

**无需改动的关键点**(已逐一核实):

- `e2e/run-e2e.mjs` 的 `PLUGIN_ROOT = resolve(HERE, '..')`、
  `e2e/prepare-desktop-home.mjs` 的 `resolve(import.meta.dirname, '..')`:
  目录平移后 `..` 仍指向 `plugins/qbuilder`,语义不变。
- `tools/client-bundle/tsdown.client.ts` 用自身位置定位仓库根
  (`REPOSITORY_ROOT = new URL('../..', import.meta.url)`),留在原地即正确。
- `src/brand.ts` 从 `lib/index.js` 反推包根,相对解析,随包移动自然成立。
- `.gitignore` 的 `node_modules/`、`lib/`、`*.tgz` 都是递归模式,直接覆盖子包。

## 占位插件设计

`plugins/placeholder/`,包名 `dsh-bundle-placeholder`,v0.0.1,`private: true`:

| 文件 | 内容 |
| --- | --- |
| `package.json` | `dsh: { bundle: { patch: ['./cordis.patch.yml'] } }`,**无 client 段**(验证纯 Node 插件形态);peer 仅 `@deepseek-ai/cordis`;devDeps(cordis、schemastery、tsdown、typescript、`@types/node`)全 `catalog:`;`files: ["lib", "cordis.patch.yml"]`;exports `.` 与 `./package.json` |
| `src/index.ts` | 按 qbuilder 入口形状最小化:`export const Config = z.object({})`、`export const name = 'dshx-placeholder'`、`apply(ctx)` 里 `ctx.logger.info('dshx-placeholder mounted')` |
| `cordis.patch.yml` | 单行 `- insert: [{ id: dshx-placeholder, name: 'dsh-bundle-placeholder' }]`,头注说明它是叠加探针、验证后保留作新增插件模板 |
| `tsdown.config.ts` | 不用 client 预设,最简 `entry: ['src/index.ts']`、`outDir: 'lib'` |
| `tsconfig.json` | 自 qbuilder 副本裁剪 |

无测试(验证点是启动期挂载,由验证第 4 步覆盖;`pnpm -r` 自动跳过无脚本包)。

## 验证计划

1. 根 `pnpm install` —— prepare 对两个子包跑 bundle,确认两个 `lib/` 生成。
2. `pnpm -r run check && pnpm -r run test` —— 全绿。
3. `pnpm -r pack` —— tarball **落在各插件目录**(`plugins/qbuilder/*.tgz`、
   `plugins/placeholder/*.tgz`),不在仓库根;解包检查 packed `package.json`
   中 `catalog:` 已替换为真实版本、`files` 清单齐全。
4. **patch 叠加**(核心未知数):临时 profile 上先后
   `dsh plugin --profile <tmp> add <两个 tgz>` → 启动 `dsh web`(隔离的
   `$DSH_HOME`)→ 断言两个 bundle 行都挂载(qbuilder 功能面 + placeholder
   日志行)。
5. 回归:`node e2e/run-e2e.mjs`。已安装 web profile 中指向旧路径的安装 spec
   需重新指到 `plugins/qbuilder`(写入 README 迁移注意)。
6. 提交分两刀:① 纯 `git mv`,无内容变化;② workspace/catalog/两处细节修改 +
   占位插件 + 文档。

验证通过后占位插件**保留**,作为"新增插件"文档的活模板;删除则为独立提交。

## 文档更新

- 根 `README.md`:插件索引;新增插件三步(建目录 → 抄 placeholder → 依赖写
  `catalog:`);"与上游同步"改写为 catalog 流程;tgz 落点更新。
- `plugins/qbuilder/README.md`:原文照搬,补一行在 workspace 中的位置说明,
  `docs/` 路径同步更新。

## 风险与缓解

| 风险 | 缓解 |
| --- | --- |
| `pnpm pack` 对 `catalog:` 的替换不符合预期 | 验证第 3 步解包实测;不符则退回字面量版本 |
| 多 patch 叠加在运行时有未知行为 | 验证第 4 步先行实证;失败则该问题升级为独立调研,不盲目铺开 |
| 单一 lockfile:一插件加依赖影响他插件解析 | 全部关键版本在 catalog 精确钉死;`minimumReleaseAgeExclude` 已在根级生效 |
| 根 `pnpm install` 触发所有子包 prepare(bundle) | 预期行为,构建产物本来就需要;仅在 README 注明首装稍慢 |
