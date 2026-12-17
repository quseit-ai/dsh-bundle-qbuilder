# 迁移说明

本文保留已安装 profile 的一次性迁移步骤。当前包名是 `dsh-quseit-agent`，行 id 为 `quseit-skill-store`、`quseit-skill-studio`、`quseit-agent`；新安装无需阅读历史步骤。

## 从 dsh-quseit-store 迁移（2026-11）

`plugins/quseit-store` 已并入 `plugins/quseit-agent`：一个包、一条 patch 三行（`quseit-skill-store` / `quseit-skill-studio` 组件行 + `quseit-agent` 承载行），桌面端插件管理器可按组件行启停。

已安装 profile 迁移一次：

1. 卸载旧包 `dsh-quseit-store`（CLI profile 用插件管理命令，桌面端在应用内插件管理器操作）。
2. 导入新包 `dsh-quseit-agent` 的 tarball（`plugins/quseit-agent` 下 `pnpm pack`；版本与变更见 [CHANGELOG](../plugins/quseit-agent/CHANGELOG.md)）。
3. 旧行 `dshx-qbuilder` 的 `config:` 段不再对应任何行，品牌/商店/智空间配置需在新行下重配一次（键与默认值见 [配置参考](configuration.md)）。若旧部署自定义过存储目录或凭据引用名，请在新行下重新声明。

## 从单插件仓库迁移（2026-11，历史）

本仓库原先只有 `dsh-bundle-qbuilder`，内容先整体移入 `plugins/quseit-store/`，包名随后更名为 `dsh-quseit-store`（bundle 行 id `dshx-qbuilder` 不变）。这一步后来又被上面的单包多组件重组取代。

仍停留在最早的 `dsh-bundle-qbuilder` 包上的 profile：移除旧 `dsh-bundle-qbuilder` 依赖，再按当前 `dsh-quseit-agent` tarball 安装并重配行配置。旧的 `id: dshx-qbuilder` 配置段与 patch 覆盖只对当时的 `dsh-quseit-store` 行有效，对当前三行不再生效。

## 历史文档位置

早期设计稿与实施计划已移到 [docs/archive/](archive/README.md)，其中出现的旧包名与路径仅作追溯，不代表当前可用入口。
