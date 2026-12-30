---
title: "Wails 3 打包与分发指南：三平台出安装包、交叉编译与签名公证"
description: "Wails 3 用 wails3 build / wails3 package 出产物，但三平台依赖、交叉编译限制和签名公证才是真正卡人的地方。本文按 Windows（WebView2）、macOS（universal 二进制与公证）、Linux（GTK4/WebKitGTK 6.0 与 gtk3 兼容标签）逐条给出可执行命令，并附 v2 老项目的对应写法、版本号注入、体积压缩与常见报错处理。"
date: 2026-12-30
author: PFinal南丞
tags:
  - wails
  - golang
  - 桌面应用
  - 打包
  - 跨平台
keywords:
  - wails 打包
  - wails3 build
  - wails 交叉编译
  - wails nsis
  - wails mac 公证
  - wails linux webkit
  - golang桌面应用
recommend: 后端工程
---
# Wails 3 打包与分发指南：三平台出安装包、交叉编译与签名公证

先把结论放前面：**`wails3 build` 只是把 Go 编译成可执行文件，"能装到别人电脑上"是另一件事**。Windows 要处理 WebView2 与安装器，macOS 要 universal 二进制加公证，Linux 要面对 GTK4 / WebKitGTK 的版本分裂。这三件事在官方文档里分散在 FAQ、Linux 构建指南和跨平台构建三处，本文把它们按"出包流程"串起来。

## 一、先分清两代 CLI

Wails 3 换了命令形态，网上大量 v2 教程会把你带偏：

| | Wails v2 | Wails 3 |
|---|---|---|
| CLI | `wails` | `wails3` |
| 构建 | `wails build` | `wails3 build` |
| 产物目录 | `build/bin/` | `bin/` |
| 打包 | `wails build -nsis`（Windows 安装器）等参数 | `wails3 package GOOS=...`，具体包装任务放在项目 Taskfile 里 |
| Linux 技术栈 | WebKit2GTK 4.0 / 4.1 | 默认 GTK4 + WebKitGTK 6.0 |

判断项目属于哪一代，看根目录：有 `wails.json` + `build/` 目录基本是 v2；v3 项目是 `Taskfile.yml` 驱动，`bin/` 出产物。

## 二、三平台构建命令

### Windows

```bash
# 当前平台构建
wails3 build

# 同系统不同架构（ARM64 机器）
wails3 build GOOS=windows GOARCH=arm64
```

产物是 `bin/<appname>.exe`，双击即可运行——**前提是目标机器有 WebView2 运行时**。Windows 11 与近两年的 Windows 10 更新默认自带；面向老旧机器分发时，安装器里要么内置 WebView2 引导（Evergreen Bootstrapper），要么检测缺失后提示下载。这一点比"打包成 exe"重要得多，很多"用户说打不开"其实是这条。

### macOS

```bash
# 通用二进制（Intel + Apple Silicon 合一）
wails3 task darwin:build:universal

# 只为当前架构构建
wails3 build
```

- 产物是 `bin/<appname>.app`，拖进 Applications 即可运行。
- 对外分发（尤其给别人下载）必须做**代码签名 + 公证（notarization）**，否则对方打开会看到"无法验证开发者"。签名用 `codesign` 配 Developer ID Application 证书，公证走 `notarytool`，两步都在 CI 里做更省事。
- 支持最低系统版本：Intel 需 10.15+（应用可把 target 设到 10.13+），Apple Silicon 需 11.0+。

### Linux

Linux 是最容易踩坑的一端，原因是发行版 WebKit 版本分裂：

```bash
# 默认栈：GTK4 + WebKitGTK 6.0（Ubuntu 24.04+ / Debian 13+ / Fedora 40+）
wails3 build

# 只有 WebKit2GTK 4.1 的老发行版（Ubuntu 22.04 / Debian 12 / RHEL 9）
wails3 build -tags gtk3

# 只有 WebKit2GTK 4.0 的发行版：不支持
```

`-tags gtk3` 这条兼容路径官方标注持续到 v3.1，长期方案是把目标发行版基线抬到 GTK4。分发给最终用户时，除了二进制还要提供 `.desktop` 文件（图标、分类、启动命令），否则应用不会出现在应用菜单里。

顺带提一句 v2 老项目的对应写法：Ubuntu 24.04 这类没有 webkit2gtk-4.0 的系统，需要 `wails build -tags webkit2_41`，产物在 `build/bin`。

## 三、交叉编译：能做什么、不能做什么

**不能做纯 Go 式交叉编译**——每个平台的 WebView 都是原生库，Go 的 `GOOS/GOARCH` 那套在这里失效。官方支持的范围是：

```bash
# 同 OS 换架构：可以
wails3 build GOOS=windows GOARCH=arm64

# macOS 通用二进制：可以
wails3 task darwin:build:universal

# 从 macOS/Linux 构建 Linux：走 Docker 工具链
# 从 macOS/Linux 构建 Windows：走 Docker 工具链（产物需在 Windows 上验）
```

实践建议：**Windows 包在 Windows runner 上出，macOS 包在 macOS runner 上出**。用 GitHub Actions 的 `matrix` 跑三平台，比在本地折腾 mingw 和 Docker 可靠得多，签名证书也只需要存在对应平台的 secrets 里。

## 四、版本号注入与体积控制

版本号别手改代码，用 ldflags 注入，CI 里取 tag 就行：

```bash
wails3 build -ldflags "-X main.version=1.2.3 -X main.commit=$(git rev-parse --short HEAD)"
```

体积方面，v2 有两个现成开关（v3 项目对应能力在 Taskfile 的构建任务里配置）：

```bash
# UPX 压缩（体积明显下降，启动会多几十毫秒解压）
wails build -upx

# garble 混淆（防 strings 直接扒逻辑，注意必须使用 wailsjs 绑定调用）
wails build -obfuscated -garbleargs "-literals -tiny -seed=myrandomseed"
```

需要知道的手动构建等价物（排查 CLI 行为时用得上）：

```bash
# 生产构建的默认 tags 与 ldflags
go build -tags desktop,production -ldflags "-w -s -H windowsgui"
```

`-H windowsgui` 只在 Windows 上生效，作用是去掉控制台黑窗。

## 五、出一份可交付安装包的清单

1. **产物本身**：Windows `.exe`（或安装器）、macOS `.app`（最好是签名的 `.dmg`）、Linux 二进制 + `.desktop`。
2. **运行时依赖说明**：Windows 的 WebView2、Linux 的 GTK/WebKit 版本。写进 README，比事后解释省事。
3. **版本与更新**：ldflags 注入版本号，界面上可见；需要自动更新就自己接（Wails 不内置）。
4. **签名与公证**：macOS 必做；Windows 不签名的 exe 会被 SmartScreen 拦，用户需要点"仍要运行"。
5. **CI**：三平台 matrix，产物上传 artifact，tag 触发发布。

## 六、常见报错对照

| 现象 | 原因 | 处理 |
|---|---|---|
| Windows 上双击无反应 / 白屏 | 缺 WebView2 运行时 | 安装 WebView2 Evergreen，或安装器内置引导 |
| Linux 启动报 WebKit 符号缺失 | 发行版只有 WebKit2GTK 4.1 | 加 `-tags gtk3`（v2：`-tags webkit2_41`） |
| macOS 提示"无法验证开发者" | 未签名 / 未公证 | codesign + notarytool |
| 交叉编译 Windows 失败 | 缺工具链 | 改用 Windows runner，别在本地硬凑 |
| 打包后前端资源 404 | 前端产物路径没进 assets | 检查前端构建输出目录与 embed 配置 |

---

打包这件事的复杂度不在命令，在**目标机器**。命令跑通只说明你机器上能跑；把 WebView2、公证、WebKit 版本这三件"对方环境"的事想在前面，才算真的能分发。

延伸阅读：

- [Go 桌面框架选型矩阵：Wails / Fyne / Gio / Ebitengine / Tauri 怎么选](/dev/backend/golang/wails/#go-桌面框架选型矩阵-2026)
- [Wails 教程系列：环境搭建与安装](/dev/backend/golang/wails/01-installation)
- [Wails 教程系列：创建你的第一个应用](/dev/backend/golang/wails/02-first-app)
- [Wails v3 迁移指南：从 v2 升级的破坏性变更](/dev/backend/golang/wails-v3-migration-guide)
- [基于 Wails 的 macOS 桌面应用开发与上架](/dev/backend/golang/wails/基于Wails的Mac桌面应用开发)
