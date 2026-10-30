# 维护说明

主站不添加运行时 CDN；自有文案保留 `{zh,en}`，模板用 `bi()`。复用 `window.RLV`；`root-template.js` 先于 `app.js`，`loader.js` 按讲加载。浏览器计算实际结果，不以截图代替互动。

填空号连续且匹配答案，数值题有正容差，组件引用与导航一致；课程数量不固定。公式注意字符串转义和 KaTeX 严格解析，模板重复键会覆盖。

改导航或小节 ID 用 `node scripts/build_graph3d.js`，改术语命中用 `npm run build:concordance`；生成产物不手改。`npm test` 检查数据/模板，`npm run lint` 检查源码，`verify_site.js` 检查浏览器；CI 以 `.github/workflows/ci.yml` 为准。笔记本改动核对受影响示例的具体结果，不以错误数量相等证明正确。

发行时保持 `index/graph3d/lite/resources/concordance.html` 的 `window.RLV_VERSION` 与 `?v=` 一致；UI 变化验键盘、主题、语言及实验操作。JupyterLite 与许可入口见 [README](README.md)。
