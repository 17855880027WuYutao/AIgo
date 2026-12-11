# AIgo — AlgoPulse 智脉

AlgoPulse 是 Python 算法学习画布，支持独立运行函数与完整脚本、逐行输入、执行轨迹、诊断提示，以及连线组合多个函数。

- 主作者 吴宇涛 [@17855880027WuYutao](https://github.com/17855880027WuYutao)
- 共同作者（Co-author）刘权 [@Artaue-284](https://github.com/Artaue-284)

## 文档

- [项目说明](docs/AlgoPulse-项目说明.md)介绍工作台、诊断依据、模块与验证范围。
- [使用说明书](docs/AlgoPulse-使用说明书.md)包含安装、Python 交互输入、多函数演练和画布导入导出。
- [下载两份文档 ZIP](docs/AlgoPulse-docs.zip)

## 快速启动

```powershell
cd algopulse
npm --prefix server ci
npm --prefix client ci
# Windows 若 python3 无法运行，使用实际解释器路径
$env:ALGOPULSE_PYTHON = "C:/Path/To/python.exe"
npm run dev
```

启动后进入 [画布主页](http://localhost:5173/?workspace=canvas&view=home)。可以从帮助启动多函数教程。生产构建、使用步骤与常见问题请见 [使用说明书](docs/AlgoPulse-使用说明书.md)。
