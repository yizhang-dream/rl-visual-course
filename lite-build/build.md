# JupyterLite 构建

源笔记本在 `notebooks/`，构建配置 [jupyter_lite_config.json](jupyter_lite_config.json)，环境锁 [requirements.lock](requirements.lock)，本地 wheel 清单 [pyodide-wheels.urls](pyodide-wheels.urls)。配置和锁决定版本，不延续旧包数或体积读数。

已有 Windows 环境在 `lite-build/.venv`，Python 3.13。首次恢复按 requirements.lock 建环境，并准备配置指定的 core 包与 wheels；核对来源和锁，不从旧报告复制下载版本。把本轮笔记本复制到 `lite-build/stage/notebooks/` 后，从仓根运行（Git Bash）：

```bash
JUPYTERLITE_CACHE_DIR="D:/rl-viz-lite-cache" UV_BIN="C:\Users\zyz\.local\bin\uv.EXE" lite-build/.venv/Scripts/python.exe -m jupyterlite build   --no-sourcemaps --config lite-build/jupyter_lite_config.json   --contents lite-build/stage --output-dir lite   --pyodide lite-build/pyodide-core-314.0.6.tar.bz2
```

uv 缓存路径不含空格；UV_BIN 指向现有工具，不让构建意外解析另一份 uv。先输出到独立临时目录排查缓存问题；清理生成缓存前确认将清理哪些路径、其中是否有用户内容，保留源笔记本和浏览器本地保存内容，不机械删除 lite 与所有缓存。

精简后的本地包集合支持 numpy/matplotlib；其他包按当前锁和网络条件加载，不能称全包离线可用。用 HTTP 打开生成站，实际启动内核并运行受影响示例。`comm/ipykernel` 初始化、lock 重写及包路径变更需核对当前配置与输出；构建退出成功不能代替内核可运行。

详细重打包方法、历史兼容故障与测量保存在本轮[原件](<C:/Users/zyz/ZCodeProject-archive/已退役_不再使用/2026-10-01-十分之一/workspaces/rl-viz--99a7bff2af/before-rewrite/lite-build/build.md>)；首次重建 core 或升级依赖时再查。
