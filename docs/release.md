# 发布指南

`dsh-quseit-agent` 是 Quseit 的站点定制包（`private: true`），发布 = 提升版本、更新变更记录、验证、打 tarball 并通过 GitHub Releases 交付。当前不发布到 npm，也不进公共插件索引；若将来要发布 npm，需另行决定是否移除 `private`、补 `publishConfig` 并完成法务/品牌审查。

## 版本与变更记录

1. 遵循 SemVer。任何会改变分发内容（含仅元数据、图标、`files`）的改动都应在下次分发前提升 `plugins/quseit-agent/package.json` 的 `version`；管理器会缓存同版本 tgz，同版本重装可能仍是旧内容。
2. 把 [plugins/quseit-agent/CHANGELOG.md](../plugins/quseit-agent/CHANGELOG.md) 的 `[Unreleased]` 条目整理到新版本标题下并写日期，保留 `Added` / `Changed` / `Fixed` 等分类；仓库文档/CI 的改动如不影响包内容可只记在 Unreleased 或仓库提交里。
3. 根包 `dsh-site-plugins` 是 `private` 聚合包，版本 `0.0.0` 不参与发布。测试夹具里出现的版本号不属于发布版本。

## 发布前检查

在仓库根执行并全部通过：

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run test
pnpm run bundle
pnpm run verify
```

`verify` 会重查包元数据、图标、locale、导出目标存在性与 vendored 预设完整性。CI（`.github/workflows/ci.yml`）在 push / PR 上跑同样五步；CI 绿是合并前提，不替代目标运行时验证。

涉及运行时行为、路由、UI、登录或构建产物格式的改动，还要在目标 DSH 上验证：

- 按 [开发指南](development.md#本地验证与-e2e) 同步 harness 副本并跑 e2e；
- 在插件管理界面核对三行显示名、图标与按行启停；浏览器侧目前需人工核对；
- 对照 [配置参考](configuration.md) 确认新增或改名的配置键、默认值与文档一致；
- 涉及凭据、网络、文件写入的改动对照 [数据与安全](data-and-security.md) 复查。

## 打包与产物

```sh
cd plugins/quseit-agent && pnpm pack     # prepack 自动 bundle → dsh-quseit-agent-<version>.tgz
# 或在仓库根：pnpm run pack:all（两个插件各打一份）
```

- 产物落在插件目录自身（`plugins/<name>/<pkg>-<version>.tgz`），被 `.gitignore` 忽略，不入库。仓库只保留当前发布版本的 tarball 便于对照；更早的版本应删除或移到外部制品库，不要堆在包目录里。
- `files` 白名单决定 tarball 内容：`lib`、`assets`、`brand.yml`、`skills`（含上游 `LICENSE` 与 `NOTICE.md`）、`licenses`（随包第三方依赖许可全文）、三个 locale 目录、`cordis.patch.yml`、中英文 `README`、`CHANGELOG.md`、`LICENSE`、`THIRD_PARTY_NOTICES.md`。`docs/`、`test/`、`e2e/`、源码与归档文档不随包分发；包 README 中指向仓库 `docs/` 的链接在仓库内有效。
- 打包后可解包检查 `package/package.json`、`package/assets/icon.png`、`package/LICENSE`、`package/THIRD_PARTY_NOTICES.md`、`package/licenses/*`、`package/skills/yao-meta-skill/LICENSE`、`package/CHANGELOG.md` 与 `lib/` 均存在，且 `dependencies` 中的 `catalog:` 已被替换为真实版本号。

## 自动发布（GitHub Releases）

推送形如 `v0.2.13` 的 tag 会触发 [`.github/workflows/release.yml`](../.github/workflows/release.yml)，由 GitHub Actions 自动完成：

1. 校验 tag 去掉 `v` 后与 `plugins/quseit-agent/package.json` 的 `version` 完全一致；
2. `pnpm install --frozen-lockfile` 后依次执行 `check`、`test`、`bundle`、`verify`；
3. 把 `dsh-quseit-agent` 打包到 `dist/`，生成 `SHA256SUMS.txt`；
4. 运行 `node scripts/release-notes.mjs v<version>` 从 `CHANGELOG.md` 提取该版本小节；若版本号不匹配、`[Unreleased]` 仍有未归档条目、没有对应 `## [<version>] - YYYY-MM-DD` 标题或小节为空则失败；
5. 使用工作流自带的 `GITHUB_TOKEN`（`contents: write`）创建 GitHub Release，附上 tarball 与 `SHA256SUMS.txt`。

因此发布一个版本的顺序是：先在 `main` 上完成版本号提升、把 `[Unreleased]` 整理为该版本小节并提交；CI 通过后，由有写权限的维护者在该提交上打并推送 tag：

```sh
git tag -a v0.2.13 -m "dsh-quseit-agent 0.2.13"
git push origin v0.2.13
```

`scripts/release-notes.mjs` 也可以在本地预演：`node scripts/release-notes.mjs v0.2.13`。若 Actions 失败，修正问题后删除并重打 tag（只针对尚未成功发布的版本）；不要移动已发布版本对应的 tag。发布后从 Releases 页面下载 tarball 与 `SHA256SUMS.txt`，用 `sha256sum -c SHA256SUMS.txt`（或对应系统工具）核对后再分发。自动发布尚未首次实际运行前，先在预发布版本或 fork 中验证工作流。

## 交付与安装

- **CLI / Web profile**：交付 tarball，由使用者执行 `dsh plugin --profile <profile> add ./dsh-quseit-agent-<version>.tgz`。CLI 会检查 `engines.dsh` 与运行时是否满足；不满足时可显式授权精确版本例外，但应视为风险而非正常流程。
- **桌面端**：desktop profile 位于 `%LOCALAPPDATA%\dshx-desktop\profiles\desktop`，由 Electron 独占管理，`dsh plugin --profile desktop` 会被拒绝；必须由使用者在应用内插件管理器导入 tarball。每次导入前确认版本已提升。
- 交付时同时说明：**这一版是否会在插件管理页显示新图标/元数据**、兼容的 DSH 版本范围、是否有需要重配的配置键或迁移（见 [迁移说明](migrations.md)）。升级运行时的兼容矩阵记录在 [开发指南](development.md#上游版本纪律)。

## 回滚

保留上一版 tarball 与对应的 CHANGELOG/提交记录；回滚即卸载当前版本并重新导入上一版 tarball。注意配置键与存储域 schema 的向后兼容性：删除或改名配置键、改变存储域版本前必须提供迁移或明确说明不可直接回滚。
