# Orbit journal Helper

Orbit journal 的可选 Windows 助手。如需免安装使用，可以只订阅 Wallpaper Engine 创意工坊壁纸，使用右侧属性里的「文字草稿」。如果想直接在桌面使用微软拼音、英文键盘，并将计划和手账存为 Markdown，可以使用本程序。

[下载 Windows 助手（ZIP）](https://github.com/skylarfang0227-lang/orbit-journal-helper/releases/latest/download/OrbitJournalHelper.zip) · [查看版本与校验值](https://github.com/skylarfang0227-lang/orbit-journal-helper/releases/latest) · [Steam 创意工坊](https://steamcommunity.com/sharedfiles/filedetails/?id=3866236333)

## 使用方法

1. 在 Windows 10 / 11 上解压 OrbitJournalHelper.zip。程序未做代码签名，也可以先查看源码并自行编译。无需管理员权限。
2. 运行 OrbitJournalHelper.exe。首次启动请选择本机的文件夹和文件名，如「文档」里的「我的日记.md」。也可以打开由本助手创建的手账。程序不会把普通 Markdown 笔记当成手账。
3. 在系统托盘右键助手图标，选「复制本机壁纸地址」。在 Wallpaper Engine 左下方选「打开壁纸 → 从 URL 打开」，粘贴 http://127.0.0.1:48159/ 并应用。今后使用该地址时请先启动助手。
4. 点击计划或手账正文直接输入。确认微软拼音已切到中文模式。点击其他位置结束编辑，等保存完成后再退出或切换文件。右上角的眼睛收起面板，手账旁的眼睛只隐藏正文。

工坊版和本机地址版的数据相互独立，不会自动迁移。助手不会为自己设置登录启动。如需自启，可将程序的快捷方式放入自己的 Windows 启动文件夹。

## 保存与隐私

- 在托盘菜单选择「选择 Markdown 文件」可换到新文件，也能切回旧文件。切换会保留原文件。若想移动手账，先退出助手，再将文件复制到目标位置，重启助手后选中副本。
- Markdown 文件使用 UTF-8 明文，容量上限 16 MiB。编辑前请备份。请勿同时用其他软件改写。文件格式异常或版本冲突时会停止写入。
- 程序记住上次打开的路径，保存在 %LOCALAPPDATA%\OrbitJournalHelper\location.txt。壁纸还会在本机网页缓存保存记录、时钟状态与主题。清空缓存不会删除 Markdown 文件。隐藏文字不等于加密。
- 仅监听本机 127.0.0.1 的 48159 端口，不上传手账，不监听其他窗口的按键。点击输入区域后使用 Windows 原生输入控件。不要在不信任的共享电脑上保存私人内容。选择云盘的同步目录时，云盘软件可能自行同步文件。
- 右键托盘图标选择「退出助手」可停止服务。卸载时删除程序和上述路径配置即可，个人 Markdown 文件自行保留。

## 从源码构建

使用 Windows 64 位和 .NET Framework 4.8。运行 build.cmd，或检查其中的 csc 编译命令后自行构建。网页和月球图已嵌入单文件程序。构建不需要联网。

