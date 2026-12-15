# 更新记录（CHANGELOG）

时间均为 Asia/Shanghai（UTC+8）。

## 2026-12-15 18:58 — 补齐更新规则

- 按 Kent 的要求补齐：每次更新必须有备份、必须写更新记录、必须用 git、必须更新 README。
- 改动前备份：`/workspace/github-sync-backups/gongzuotai/20261215-185822/`（副本在 ea61011 时的完整内容，含 .git）。
- 先执行 `git pull --ff-only`：已是最新。
- 核对源目录 `/workspace/basic-product` 与本副本：排除备份目录、recovered、screens、zip、node_modules 后没有新的内容变化，项目文件未改动。
- 新增本文件 `CHANGELOG.md`。
- 更新 `README.md`：由原来只有一行「# gongzuotai」改为包含项目说明、目录、本机打开方式、测试、注意事项、更新规则和最近一次更新。
- 未部署。

## 2026-12-15 18:55 — 首次同步

- 提交 `ea61011`（2026-12-15 18:55:26）：Add literature deconstruction workbench (app-site and HOW-TO-zh.md)。
- 内容：把文献解构工作台从 `/workspace/basic-product` 同步到本库，共 27 个文件，包括 `app-site/`（前端、本地服务、内部演示样本、测试）和 `HOW-TO-zh.md`。未包含备份目录 `app-site-backup-before-porous`、`recovered/`、`screens/`、zip 压缩包和 `node_modules`。
- 之前 GitHub 的初始提交 `cfcecb9`（2026-12-15 18:46:17）只有一行 README「# gongzuotai」。
- 这次首次同步当时没有做备份、没有写更新记录，README 也没有更新；已在上面的补齐中处理。
