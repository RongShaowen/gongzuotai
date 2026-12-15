# 多孔材料工作台 · 本地基本产品（内部）

多孔材料论文的工作流演示，不是成熟产品。当前内部样本是多孔碳和生物炭的吸附论文；催化性能和其他多孔材料版式尚未用样本验证。  
Workflow demo for porous-materials papers; not a finished product. Current internal samples are adsorption papers on porous carbon and biochar; catalytic performance and other porous-material layouts have not been validated with samples.

- 本地优先：PDF 只在本机浏览器读取与保存（IndexedDB），不上传、不落云端
- BYOD：只解析你提供的 PDF；附带的内部 CC BY 样本仅供私有演示
- 扫描件与图中读不到的数字标「需人工核对 / Needs manual check」

## 打开方式

见 `HOW-TO-zh.md`。简要：

```bash
cd app-site
python3 server.py
```

浏览器打开 http://127.0.0.1:8765/

## 测试

```bash
npm test
```

## 请勿

不要公开发布、部署到公网、对外联系或花钱。本包仅供 Kent 本机查看。
