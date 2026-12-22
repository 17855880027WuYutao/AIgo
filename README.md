# AIgo — AlgoPulse 智脉

AlgoPulse 是 Python 算法学习画布，支持独立运行函数与完整脚本、逐行输入、执行轨迹、诊断提示，以及连线组合多个函数。

- 主作者 吴宇涛 [@17855880027WuYutao](https://github.com/17855880027WuYutao)
- 共同作者（Co-author）刘权 [@Artaue-284](https://github.com/Artaue-284)

## 文档

- [项目说明](docs/AlgoPulse-项目说明.md)介绍工作台、诊断依据、模块与验证范围。
- [使用说明书](docs/AlgoPulse-使用说明书.md)包含安装、Python 交互输入、多函数演练和画布导入导出。
- [下载两份文档 ZIP](docs/AlgoPulse-docs.zip)

## 快速启动

### Windows 一键启动

从 [Windows 发行页](https://github.com/17855880027WuYutao/AIgo/releases/latest) 下载 `AlgoPulse-Windows-x64.exe`，双击后会自动在默认浏览器打开画布。支持 64 位 Windows 10 和 11，应用已内置 Node.js 和 Python。右下角托盘菜单可以重新打开画布或退出服务。

桌面版使用固定的 [本机画布地址](http://127.0.0.1:17852/?workspace=canvas&view=home)。旧地址上的画布可先导出 `.algopulse` 文件，再在新地址的主页导入。

首次打开首页时会显示可跳过的新手教程。主页预置六张可运行的 Python 画布，覆盖多函数数据流、查找、排序、链表、递归、树和交互输入。教程会高亮 API 配置、AI 助教、性能分析与原创度面板的操作入口。

### 从源码启动

安装 Node.js 和 Python，在仓库根目录打开终端并进入 `algopulse`。Windows PowerShell 可按以下方式启动。

```powershell
cd algopulse
npm.cmd --prefix server ci
npm.cmd --prefix client ci
$env:ALGOPULSE_PYTHON = (py -3 -c "import sys; print(sys.executable)").Trim()
npm.cmd run dev
```

`py` 需要 Python 安装器提供的启动器。如果电脑已有其他 Python 环境，可将 `ALGOPULSE_PYTHON` 设置为该解释器的完整路径。启动后打开 [开发版画布](http://localhost:5173/?workspace=canvas&view=home)。平台启动步骤与构建方式见 [使用说明书](docs/AlgoPulse-使用说明书.md)。
