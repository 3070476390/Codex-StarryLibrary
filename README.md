# 星夜藏书阁 · Codex-StarryLibrary

为 Windows 版 Codex 制作的非官方启动器。启动时，银白线条逐渐勾出藏书阁和窗边的龙裔。工作区就绪后，水波从徽记向外展开，进入飘雪的长街。

**[下载 Windows x64 发行包](https://github.com/3070476390/Codex-StarryLibrary/releases/latest)** · [使用说明](portable/使用说明.txt) · [构建与测试](#构建与测试)

![从 Windows 启动器渲染的藏书阁画面](docs/splash.png)

## 开始使用

1. 准备 Windows 10/11 x64、Microsoft Store 版 Codex 和 [Node.js](https://nodejs.org/) Windows x64 版。建议使用 Node.js 24.x，安装在默认位置 `%ProgramFiles%\nodejs\node.exe`。
2. 从 Releases 的 **Assets** 下载文件名以 `-win-x64.zip` 结尾的压缩包，完整解压到固定目录。GitHub 自动生成的 Source code 压缩包需要自行编译。
3. 双击 **环境检查.cmd**。通过后保存手头工作，完全退出 Codex，再双击 **Codex-StarryLibrary.exe**。以后可为这个 EXE 建立桌面快捷方式。

如果已经有 Codex 主窗口，启动器会切回原窗口。首次接入壁纸、更新版本或改变程序目录后，需要完全退出 Codex 再从新目录启动。

| 想做什么 | 入口 |
| --- | --- |
| 启动 Codex | `Codex-StarryLibrary.exe` |
| 看完整的勾线和水波动画 | `仅预览启动动画.cmd` |
| 调整透明度、切换静态或关闭壁纸 | `壁纸设置.cmd` |
| 导入可选配色 | 将 `theme` 中「星夜」或「月白」的 TXT 全文复制到 Codex 外观设置中对应的主题导入框 |

启动动画跟随窗口大小。正式启动时以工作区就绪为转场时机，按 Esc 或单击可跳过动画。启动器不会自动更改你的主题。

## 雪落长街 · 冬日微风

![雪落长街与深色工作区的离线示例，壁纸不透明度为 50%](docs/workspace.png)

上图为离线示例，使用 50% 不透明度。首次安装默认 35%，可调范围为 5% 至 60%。

- 4K 雪景原画搭配 WebGL 2 和 Canvas 2D。人物轻轻呼吸、眨眼，发丝和围巾随风摆动。双翼轮廓固定，前景发丝独立绘制。
- 动画按 16 秒循环，目标为每秒 30 帧。窗口失焦或隐藏时暂停，绘制负载较高时可降至每秒 20 帧。
- 聊天、Dot 和设置页共用壁纸。深色模式为部分菜单、搜索框和面板增加毛玻璃效果。高对比度等辅助功能开启时会让出界面底色。

## 兼容性与退出

这是社区项目，与 OpenAI 无隶属关系。发行包不包含 Codex、Node.js 或数字签名。请核对下载页的 SHA-256，并仅运行可信来源的完整文件包。

启动器根据 Windows 应用注册、窗口信息、界面控件和本次启动日志判断就绪状态。内嵌壁纸服务校验客户端身份，通过本地子进程调试管道向符合条件的工作区加载样式及动画。**管道具有调试权限**，运行时不开网络调试端口。请勿使用来源不明的脚本替换 `embedded` 中的文件。

关闭壁纸会移除画面和附加样式。要结束管道，请完全退出 Codex，再从官方入口启动。卸载时退出应用后删除解压目录即可。设置和日志位于 `%LOCALAPPDATA%\StarryLibrary`。手动导入的主题可在 Codex 外观设置中恢复。

客户端更新可能改变页面结构或窗口识别方式。遇到问题时，请先试用原应用入口，再检查 `launch.log` 和 `embedded.log`。反馈时请移除本机路径和私密信息。

## 构建与测试

在 Windows x64 上使用 PowerShell、Node.js 24、系统自带的 .NET Framework 4.x 编译器、WPF 和 Direct3D 着色器编译器。构建不需要安装 npm 包。以下命令从仓库根目录运行。

```powershell
.\scripts\Build.ps1 -WithTests
.\scripts\Test.ps1
.\scripts\Pack.ps1 -UseExistingBuild
```

测试会核对已安装的 Codex、启动时序、窗口布局和 4K 绘制结果。网页测试使用默认路径安装的 Chrome 或 Edge、临时配置和本地示例页面。部分测试会临时打开仅限本机的浏览器调试端口。只测试启动器可加 `-SkipBrowser`。单独执行 `.\scripts\Pack.ps1` 会先构建再生成 `dist` 下的 ZIP 和校验文件。

构建完成后可直接打开 `内嵌壁纸预览.html`、`雪落长街-冬日微风.html` 或 `theme/星夜藏书阁-主题预览.html`。需要另存视频时，运行 `node winter-road/preview-motion/export.mjs`，使用支持 WebCodecs H.264 编码的浏览器。启动器无需预先生成视频。

| 目录 | 内容 |
| --- | --- |
| `launcher/`、`assets/` | Windows 启动器、4K 藏书阁原画、328 条勾线轨迹、着色器和窗口测试 |
| `embedded/` | 壁纸服务、页面适配、毛玻璃样式和离线测试 |
| `winter-road/` | 4K 雪景原画、人物动作、飘雪、动态预览及视频导出 |
| `source/` | 浏览器测试工具、视频封装、主题生成和验证 |
| `portable/`、`scripts/` | 发行包入口、使用说明、构建与打包脚本 |

## 致谢

启动衔接和页面分层的设计参考了 [mytjxs/codex-startup-animation 的社区讨论与实现](https://github.com/mytjxs/codex-startup-animation/pull/1)。本项目使用 AI 辅助创作的插画，动画与交互由本地程序实现。
