# 文献解构工作台（多孔材料工作台 · 本地基本产品，内部演示）

gongzuotai

## 这是什么

多孔材料论文的工作流演示，不是成熟产品。当前内部样本是多孔碳和生物炭的吸附论文；催化性能和其他多孔材料版式尚未用样本验证。  
Workflow demo for porous-materials papers; not a finished product. Current internal samples are adsorption papers on porous carbon and biochar; catalytic performance and other porous-material layouts have not been validated with samples.  
只在本机浏览器里读取你提供的 PDF 文字层，不做上传，不存云端。

- 本地优先：PDF 只在本机浏览器读取与保存（IndexedDB），不上传、不落云端
- BYOD：只解析你提供的 PDF；附带的内部 CC BY 样本仅供私有演示
- 扫描件与图中读不到的数字标「需人工核对 / Needs manual check」

详细说明见 `HOW-TO-zh.md` 和 `app-site/README.md`。

## 目录

- `app-site/`：工作台本体（本地服务 `server.py`、前端 `app/`、内部演示样本 `samples/internal-demo/`、测试 `test/`）
- `HOW-TO-zh.md`：中文打开说明
- `CHANGELOG.md`：更新记录

## 怎么在本机打开

1. 克隆本库并进入目录：
   ```bash
   git clone https://github.com/RongShaowen/gongzuotai.git
   cd gongzuotai/app-site
   python3 server.py
   ```
2. 浏览器打开：http://127.0.0.1:8765/
3. 可点击「加载内部演示样本」查看 4 篇 CC BY 多孔碳 / 生物炭吸附论文 + 1 件扫描专利（US 12,780,687 B2，无文字层）。也可自行拖入有权使用的 PDF。

## 测试

```bash
cd app-site
npm install   # 安装 pdfjs-dist 等依赖（node_modules 不在库中）
npm test
```

## 注意

- 内部演示，请勿公开发布或部署到公网。
- 抽取规则只针对本批多孔碳 / 生物炭吸附论文版式，没有持出集验证；MOF、沸石、介孔二氧化硅等其他多孔材料版式和催化性能尚未用样本验证。
- D1 样本若为本地重建的文字层 PDF，仅供内部演示（因环境无法拉取出版商 PDF）。
- 本库不包含源目录中的备份目录、recovered、screens、zip 压缩包和 node_modules。

## 更新规则

每次更新都必须：先备份、在 `CHANGELOG.md` 记录更新、用 git 提交并推送、更新本 README 的「最近一次更新」。  
本库根目录的 `README.md` 和 `CHANGELOG.md` 由同步维护，不从源目录覆盖。

## 最近一次更新

- 2026-12-15 18:58（Asia/Shanghai）：补齐更新规则。新增 `CHANGELOG.md`，重写本 README（项目说明、本机打开方式、最近一次更新）。项目内容本身没有变化。
