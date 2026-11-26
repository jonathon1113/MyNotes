# MyNotes · 本地离线个人知识库

一个**单文件、完全离线**的个人知识库工具。笔记就是硬盘上的普通 Markdown 文件，
用浏览器直接读写，不依赖任何云服务、账号或数据库。

![MyNotes 界面](docs/screenshot.png)

## 为什么用它

- **单文件**：一个 `MyNotes-V1.3.0.exe`，拷到哪台 Windows 都能跑，不用安装
- **完全离线**：所有前端资源（含公式、流程图、代码高亮）都打包在 exe 里，零外网请求
- **数据是你的**：笔记就是 `notes` 目录下的 `.md` 文件，用记事本、VS Code、Obsidian 都能打开
- **浏览器里直接编辑**：所见即所得，也支持 Markdown 原样输入
- **局域网共享**：手机、平板、同事的电脑都能看，还能控制只读 / 需令牌
- **不需要管理员权限**：连局域网模式也不需要（不走 Windows HTTP.SYS）
- **可后台运行**：`--hide` 隐藏控制台，用网页上的「重启 / 停止」按钮控制

## 快速开始

1. 下载 `MyNotes-V1.3.0.exe`（在 Releases 页面）
2. 放到任意文件夹，双击运行
3. 浏览器打开 `http://127.0.0.1:8080/`

首次运行会在 exe 同级自动生成：

```
MyNotes-V1.3.0.exe
config.txt        ← 配置：端口、访问范围、写权限、令牌
notes\            ← 笔记目录，附带 5 篇功能示例
image\            ← 图片目录（笔记里插入的图片）
log\              ← 运行日志（满 10 MB 自动滚动）
```

> 示例笔记覆盖了全部语法和功能，建议先读 `notes\00-开始使用.md`。

## 功能

### 阅读

- 左侧分类目录树、标签筛选、全文搜索（`Ctrl + K`）
- 右侧文章目录（TOC），点击跳转，滚动自动高亮
- 阅读进度条、返回顶部、亮/暗主题
- 代码高亮 + 一键复制
- KaTeX 数学公式（行内 / 块级）
- Mermaid 流程图 / 时序图 / 类图 / 状态图（按需加载）
- 任务清单，勾选状态本地保存
- **图片**：拖入 / 粘贴 / 选择文件，自动存进 `image`；点一下可按比例缩放（默认 100%）

### 编辑

| 方式 | 说明 |
|------|------|
| **直接编辑** | 在渲染好的内容上直接改，边看边改 |
| **源码视图** | 左边写 Markdown，右边实时预览 |

直接编辑时支持 Markdown 快捷输入：

| 输入 | 效果 |
|------|------|
| 行首 `# ` `## ` `### ` | 对应级别标题 |
| 行首 `- ` `* ` `1. ` | 无序 / 有序列表 |
| 行首 `> ` | 引用 |
| 行首 ` ``` ` | 代码块 |
| `**粗体**` `*斜体*` `~~删除~~` `==高亮==` `` `代码` `` | 行内格式 |

其他：`Ctrl + S` 保存，`Esc` 退出；右上角「＋ 新建笔记」；
分类是自由文本，直接输入新名字就是新分类。

### 插入图片

三种方式，效果一样：

| 方式 | 操作 |
|------|------|
| 拖放 | 把图片直接拖到编辑区 |
| 粘贴 | 截图后按 `Ctrl + V` |
| 按钮 | 点编辑栏「🖼 插入图片」选文件（可多选） |

图片会存到 **`image\`** 目录（和 `notes` 同级），正文自动写入 `![说明](image/文件名.png)`。
支持 png / jpg / jpeg / gif / webp / bmp / svg / avif，单张上限 20 MB。

也可以把图片文件直接放进 `image\`，手写 `![说明](image/xxx.png)` 引用。

**调整大小**：在「直接编辑」里点一下图片，上方出现尺寸工具条（25% / 50% / 75% / 100% / 自适应），
**始终按宽高比缩放**，默认 100%。改过的比例会写进 Markdown：

```html
<img src="image/图片.png" alt="说明" width="50%">
```

（保持 100% 时仍是标准写法 `![说明](image/图片.png)`）

## 配置

程序同级的 `config.txt`，改完重启生效：

```ini
port=8080          # 端口
bind=local         # local=仅本机 / lan=允许局域网
access=readwrite   # readwrite / readonly / readonly-all
token=             # 写令牌，留空表示不需要
notes=             # 笔记目录，留空=同级 notes；也可填绝对路径
open=false         # 启动后自动打开浏览器
log=true           # 是否写日志到 log 目录
hide=false         # 是否隐藏控制台窗口（后台运行）
allow=             # 局域网白名单：IP 或 CIDR，逗号分隔；留空=不限
```

### 局域网白名单

`bind=lan` 时默认同网段的所有设备都能访问。如果只想放行特定地址：

```ini
bind=lan
allow=192.168.1.10,192.168.1.0/24
```

- 支持单个 IP 和 CIDR 网段，逗号分隔
- **本机 127.0.0.1 始终放行**，不受白名单影响
- 名单外的来源能看到页面，但读取笔记/图片会被拒绝，页面会提示具体原因

### 三种写权限

| 值 | 本机 | 局域网 |
|----|------|--------|
| `readwrite` | 可读写 | 可读写 |
| `readonly` | 可读写 | **只读** |
| `readonly-all` | 只读 | 只读 |

### 写令牌

设置 `token=abc123` 后，保存时需要输入这个令牌。
令牌只记在当前浏览器标签页（关掉即失效），顶部出现 🔒 表示已启用，点一下可以清除。

## 命令行

命令行参数优先级高于 `config.txt`。

```
MyNotes-V1.3.0.exe [端口] [选项…]
```

| 示例 | 说明 |
|------|------|
| `MyNotes-V1.3.0.exe` | 按 config.txt 运行 |
| `MyNotes-V1.3.0.exe 8081` | 换端口 |
| `MyNotes-V1.3.0.exe --lan` | 允许局域网访问 |
| `MyNotes-V1.3.0.exe --lan --readonly` | 局域网只读，本机可编辑 |
| `MyNotes-V1.3.0.exe --lan --token=abc123` | 局域网可写，需令牌 |
| `MyNotes-V1.3.0.exe --lan --allow=192.168.1.0/24` | 只允许指定网段访问 |
| `MyNotes-V1.3.0.exe --notes D:\notes` | 指向已有笔记目录 |
| `MyNotes-V1.3.0.exe --open` | 启动后自动打开浏览器 |
| `MyNotes-V1.3.0.exe --no-log` | 本次不写日志 |
| `MyNotes-V1.3.0.exe --hide` | 隐藏控制台窗口，后台运行 |
| `MyNotes-V1.3.0.exe -h` | 查看全部参数 |

停止服务：在窗口按 `Q` 或 `Esc`，或按 `Ctrl + C`。

用 `--hide`（或 `--silent` / `--background`）启动，或把 `config.txt` 的 `hide` 设为 `true` 后，
控制台窗口不再出现。此时可以用网页右上角的按钮：

| 按钮 | 作用 |
|------|------|
| **⟳ 重启** | 重新读取 `config.txt` 并重启（改配置不用手动重开） |
| **■ 停止** | 停止服务并退出程序 |

> 这两个按钮**只有从 `127.0.0.1` 打开页面时才显示**，
> 服务端也会再校验一次来源，局域网访客看不到也调不通。

## 权限与界面显示的对应关系

界面会按当前来源的实际权限自动调整：

| 当前来源 | 「编辑」「新建笔记」 | 「重启」「停止」 | 顶部标识 |
|---------|------------------|---------------|---------|
| 本机 + 可写 | 显示 | 显示 | `📁 本地文件` |
| 本机 + 令牌模式 | 显示 | 显示 | `🔒 需令牌` → 输入后变 `🔑 清除令牌` |
| 局域网 + `readonly` | **隐藏** | 隐藏 | `🔒 只读` |
| 局域网 + `readonly-all` | **隐藏** | 隐藏 | `🔒 只读` |
| 局域网 + `--token` | 显示（保存需令牌） | 隐藏 | `🔒 需令牌` |

结论：**没有写权限的来源根本看不到编辑和新建按钮**，不用点了才被拒绝。

## 笔记格式

每个 `.md` 文件开头是一段元信息：

```markdown
---
id: my-note
title: "笔记标题"
category: "分类名称"
tags: [标签1, 标签2]
updateTime: 2026-01-01
---

# 正文从这里开始

支持完整 Markdown。
```

| 字段 | 说明 |
|------|------|
| `id` | 唯一标识（不填则用文件名） |
| `title` | 显示标题（不填则用文件名） |
| `category` | 分类，目录树按它分组 |
| `tags` | 标签数组，用于筛选 |
| `updateTime` | 更新时间（不填则取文件修改时间） |

不写元信息也能正常显示，只是标题会用文件名、分类归为「未分类」。

## 目录结构

```
MyNotes/
├── src/KB.cs                 exe 版服务端源码（C# 5，单文件）
├── src/AssemblyInfo.cs       版本信息
├── tools/build.ps1           打包脚本
├── tools/convert-datajs.ps1  旧版 data.js 转 .md（一次性工具，不进 exe）
├── tools/convert-datajs.bat  上面那个的快捷入口
├── build.bat                 一键打包 -> dist\MyNotes-V<版本>.exe
├── samples/                  示例笔记（打包进 exe，首启释放）
├── image/                    （运行时生成）笔记里插入的图片
├── html_note2/               前端
│   ├── index.html
│   ├── app.js                交互逻辑
│   ├── loader.js             数据加载 / 保存
│   ├── style.css
│   ├── notes/                开发时用的笔记目录
│   └── assets/               前端依赖（marked / highlight.js / KaTeX / Mermaid / Turndown）
├── httpd_server/             PowerShell 开发版服务器
└── docs/screenshot.png
```

## 从源码构建

**不需要安装 .NET SDK，也不需要联网。** 只要 Windows 自带的 .NET Framework 4.x。

```bat
build.bat
```

产物：`dist\MyNotes-V1.3.0.exe`

版本号来自 `src/AssemblyInfo.cs`，改完重新打包，文件名和 exe 版本信息会一起更新。
也可以临时指定：`build.bat -Version 1.1.0`。

## 开发模式

改前端时用 PowerShell 版服务器更方便（直接读文件，改完刷新即可，无需重新打包）：

```bat
cd httpd_server
server.bat
```

## 版本管理

当前版本 **1.2.0**，改动记录见 [CHANGELOG.md](CHANGELOG.md)。

发版步骤：

1. 改 `src/AssemblyInfo.cs` 里的 `AssemblyVersion`（如 `1.2.0.0`）
2. 在 `CHANGELOG.md` 顶部加一节
3. 运行 `build.bat`，产物自动变成 `dist\MyNotes-V1.3.0.exe`
4. 把 exe 上传到 GitHub Releases

## 从旧版 data.js 迁移

如果你之前用的是「笔记写在 `data.js` 里」的旧版本，可以用附带的一次性工具转换：

```bat
tools\convert-datajs.bat
```

把旧的 `data.js` 拖到它上面，或运行时输入路径。默认输出到项目根目录的 `notes\`。

```bat
powershell -ExecutionPolicy Bypass -File tools\convert-datajs.ps1 ^
    -InputFile 旧路径\data.js -OutDir notes
```

可选参数：`-DryRun` 只预览不写文件，`-Force` 覆盖同名文件。

> 这是开发辅助脚本，只跑一次，**不会被打包进 exe**。

## 兼容性

| 项目 | 说明 |
|------|------|
| 系统 | Windows 7 SP1 / 8.1 / 10 / 11 |
| 运行时 | .NET Framework 4.5+（Windows 10/11 已内置） |
| 架构 | AnyCPU（32 位 / 64 位都能跑） |
| 浏览器 | Chrome / Edge / Firefox / Safari 及手机浏览器 |
| 体积 | exe 约 1.3 MB |

## 日志

默认写入 exe 同级的 `log\mynotes.log`，记录启动信息、API 请求、保存操作和错误。
单个文件满 **10 MB** 自动滚动：当前文件改名为 `mynotes-2.log`，新建空的 `mynotes.log`。

关闭日志：`config.txt` 里设 `log=false`，或启动时加 `--no-log`。

## 安全说明

- 服务默认**只监听 127.0.0.1**，只有本机能访问
- 用 `--lan` 或 `bind=lan` 才对外开放，此时同网段设备可以访问
- 对外开放时建议配合 `--readonly`（别人只读）或 `--token=xxx`（写需要令牌）
- 令牌是**轻量级访问控制，不是加密**；不要在不可信网络上承载敏感内容
- 保存接口只允许写 `notes` 目录下的 `.md` 文件，路径穿越、绝对路径、非 `.md` 后缀都会被拒绝
- 笔记内容以明文 `.md` 存放在磁盘上，敏感信息请自行加密

## 常见问题

**页面打不开 / 白屏**
程序窗口没启动或被关了；端口被占用就换一个：`MyNotes-V1.3.0.exe 8081`。
页面加载失败时会直接显示原因和「重试」按钮。

**保存报「局域网只读模式」**
当前是 `--readonly`，且你是用局域网 IP 访问的。改用 `http://127.0.0.1:端口/` 打开即可编辑。

**局域网访问不了**
检查 Windows 防火墙是否放行该端口；确认手机和电脑在同一网段。

**改了笔记但页面没更新**
刷新页面（`F5`）。如果用的是 exe，注意笔记目录是 exe 同级的 `notes`，
不是源码目录里的 `html_note2/notes`（除非用 `--notes` 指过去）。

**杀毒软件报警**
exe 未做代码签名，部分环境会提示「未知发布者」，选择「仍要运行」即可。

## 许可

MIT License，详见 [LICENSE](LICENSE)。
