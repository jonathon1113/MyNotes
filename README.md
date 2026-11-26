# MyNotes · 本地个人知识库

完全离线的个人知识库。数据就是硬盘上真实的 Markdown 文件，浏览器直接读写。

## 两种用法

### 方式一：单文件 exe（推荐分发）

```
dist\MyNotes-V1.0.0.exe   ← 拷到任意位置即可运行
```

首次运行会在 exe 同级自动生成：

```
MyNotes-V1.0.0.exe
config.txt        ← 端口、访问范围、写权限、令牌、笔记目录
notes\            ← 3 篇通用示例，可以直接改/删
```

前端资源已内嵌在 exe 里，不会额外落盘。改 `config.txt` 重启生效，
也可以用命令行参数临时覆盖。

重新打包（改过前端或源码后）：

```bat
build.bat
```

### 方式二：PowerShell 服务器（开发/调试）

```bat
cd httpd_server
server.bat
```

然后在浏览器打开 `http://127.0.0.1:8080/`（默认不会自动弹出浏览器；
需要自动打开就加 `--open`）。

停止服务：在服务器窗口按 `Q`（或 `Esc`）。用 `Ctrl+C` 也可以，
Windows 会再问一句 `Terminate batch job (Y/N)?`，按 `Y` 即可。

---

## 特点

- **完全离线** —— 所有第三方库已本地化到 `html_note2/assets/`，零 CDN、零外网请求
- **零额外环境** —— 只需 Windows 自带的 PowerShell；不需要 Node / Python / Docker
- **任意浏览器** —— Chrome / Edge / Firefox / Safari / 微信内置浏览器 / 手机浏览器都能用
- **数据即文件** —— 笔记是 `notes/*.md`，记事本、VS Code、Obsidian 都能直接编辑
- **浏览器内编辑** —— 页面内改标题/分类/标签/正文，`Ctrl+S` 直接写回磁盘
- **局域网分享** —— `server.bat --lan`，同网段设备（含手机）都能打开

---

## 目录

```
MyNotes/
├── src/KB.cs                exe 版源码（C# 5，单文件）
├── tools/build.ps1          打包脚本
├── build.bat                一键打包 -> dist\MyNotes-V<版本>.exe
├── html_note2/              前端（站点根目录）
│   ├── index.html
│   ├── app.js               交互逻辑（目录树/搜索/标签/任务清单/渲染管线）
│   ├── loader.js            数据加载与保存
│   ├── data.js              自动生成：file:// 只读回落数据
│   ├── style.css
│   ├── notes/               ★ 笔记（真实 .md 文件）
│   └── assets/              本地化第三方库
├── httpd_server/            本地 HTTP 服务器（静态服务 + 读写 API）
│   ├── server.bat
│   └── Start-HttpServer.ps1
├── tools/
│   └── sync-data.ps1        notes/*.md → data.js 同步
└── 使用指南.md → html_note2/使用指南.md
```

---

## 两种使用方式

| | 启动方式 | 数据来源 | 可编辑 |
|---|---|---|---|
| **服务模式** | `server.bat` | `notes/*.md`（真实文件） | ✅ 任意浏览器 |
| **只读模式** | 双击 `index.html` | `data.js`（自动生成） | ❌ |

顶部徽章会显示当前是哪种模式。

---

## 服务器参数

```bat
server.bat [端口] [目录] [--lan] [--readonly] [--token=xxx] [--open]
```

exe 版的参数是同一套（`MyNotes-V1.0.0.exe --help` 可查）：

```bat
MyNotes-V1.0.0.exe               按 config.txt 运行
MyNotes-V1.0.0.exe 8081          换端口
MyNotes-V1.0.0.exe --lan --readonly    局域网只读，本机仍可编辑
MyNotes-V1.0.0.exe --lan --token=abc123  局域网可写（需令牌）
MyNotes-V1.0.0.exe --notes D:\notes    指向已有笔记目录
MyNotes-V1.0.0.exe --open             启动后自动打开浏览器
```

| 组合 | 效果 |
|---|---|
| `server.bat` | 本机 8080，可读写（默认，不自动开浏览器） |
| `server.bat --open` | 同上，并自动打开浏览器 |
| `server.bat --lan --readonly` | 局域网只读（别人只能看），**本机仍可编辑保存** |
| `server.bat --lan --readonly-all` | 所有人只读，本机也不能保存 |
| `server.bat --lan --token=abc123` | 局域网可写，需令牌 |
| `server.bat 8081` | 换端口 |

安全设计：

- 默认只监听 `127.0.0.1`，仅本机可访问
- `--lan` 才监听局域网 IP（Windows HTTP.SYS 要求管理员权限，bat 会自动提权）
- 保存接口仅允许写 `notes/` 下的 `.md` 文件；路径穿越、绝对路径、非 `.md` 后缀一律拒绝
- `--readonly` 配 `--lan` 时：来自回环地址(127.0.0.1)的写请求放行，其他来源返回 403
- `--readonly-all` 时：任何来源（含本机）的写请求都返回 403
- `--token` 时：写请求需携带 `X-KB-Token` 头。浏览器只在**当前标签页会话**里
  记住令牌（关掉标签页即失效），顶部徽章显示 🔒，点一下可立即清除

---

## 常用操作

```bat
REM 新增/修改笔记后，同步 file:// 回落数据
powershell -ExecutionPolicy Bypass -File tools\sync-data.ps1

REM 查看版本历史
git log --oneline
```

---

## 第三方库

| 库 | 版本 | 用途 |
|---|---|---|
| marked | 15.0.12 | Markdown 解析 |
| highlight.js | 11.11.1 | 代码高亮 |
| KaTeX | 0.16.9 | 数学公式 |
| mermaid | 3.4.2 | 流程图（按需懒加载，3.2MB 不占首屏） |
