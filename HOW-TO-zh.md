# 多孔材料工作台 · 本地基本产品（内部演示）

## 这是什么

多孔材料论文的工作流演示，不是成熟产品。当前内部样本是多孔碳和生物炭的吸附论文；催化性能和其他多孔材料版式尚未用样本验证。  
Workflow demo for porous-materials papers; not a finished product. Current internal samples are adsorption papers on porous carbon and biochar; catalytic performance and other porous-material layouts have not been validated with samples.  
只在本机浏览器里读取你提供的 PDF 文字层，不做上传，不存云端。

## 怎么打开（本机）

1. 进入本目录：
   ```bash
   cd app-site
   python3 server.py
   ```
2. 浏览器打开：http://127.0.0.1:8765/
3. 可点击「加载内部演示样本」查看 4 篇 CC BY 多孔碳 / 生物炭吸附论文 + 1 件扫描专利（US 12,780,687 B2，无文字层）。也可自行拖入有权使用的 PDF。

## 注意

- 内部演示，请勿公开发布或部署到公网。
- 图中读不到的数字、扫描件会标「需人工核对 / Needs manual check」。
- 抽取规则只针对本批多孔碳 / 生物炭吸附论文版式，没有持出集验证；MOF、沸石、介孔二氧化硅等其他多孔材料版式和催化性能尚未用样本验证。
- D1 样本若为本地重建的文字层 PDF，仅供内部演示（因环境无法拉取出版商 PDF）。

## 测试

```bash
npm test
```
