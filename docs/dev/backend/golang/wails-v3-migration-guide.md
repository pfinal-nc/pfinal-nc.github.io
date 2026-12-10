---
title: "Go Wails v3 迁移实战 2026：从 v2 到 v3 的 7 个关键变更与完整指南"
date: "2026-06-07"
tags:
  - golang
  - wails
keywords:
  - Wails v3
  - Wails
  - golang
  - Electron替代
  - 跨平台桌面
category:
  - Golang
description: "Wails v3 该不该现在迁？本文先给判断标准（项目规模、构建链定制程度、Linux 发布目标），再拆 7 个关键变更、v2/v3 代码对照、窗口与通知新 API、迁移工作量占比，最后附 wails3 与 v2 CLI 共存方法和 6 个高频踩坑答疑。"
recommend: 后端工程
---
# Go Wails v3 迁移实战 2026：从 v2 到 v3 的 7 个关键变更

> Wails v3 于 2026 年 3 月正式发布，API 已趋于稳定。相比 v2，v3 带来了全新的项目结构、ESM 原生支持、改进的窗口管理和通知系统。本文帮你从 v2 平滑迁移到 v3。

## 目录

- [零、先做决定：现在该不该迁](#零先做决定现在该不该迁)
- [一、Wails v3 核心变化概览](#一wails-v3-核心变化概览)
- [二、v2 vs v3 架构对比](#二v2-vs-v3-架构对比)
- [三、环境准备与安装](#三环境准备与安装)
- [四、创建第一个 v3 应用](#四创建第一个-v3-应用)
- [五、前端绑定：ESM 模块](#五前端绑定esm-模块)
- [六、后端绑定：Go API](#六后端绑定go-api)
- [七、窗口管理新 API](#七窗口管理新-api)
- [八、系统通知](#八系统通知)
- [九、从 v2 迁移实战](#九从-v2-迁移实战)
- [十、常见问题与踩坑](#十常见问题与踩坑)
- [十一、性能与最佳实践](#十一性能与最佳实践)
- [十二、CLI 速查：wails3 与 v2 的 wails 如何共存](#十二cli-速查wails3-与-v2-的-wails-如何共存)
- [十三、迁移工作量怎么估](#十三迁移工作量怎么估)
- [十四、常见问题 FAQ](#十四常见问题-faq)

---

## 零、先做决定：现在该不该迁

很多人点进这类文章是为了找一个答案：**我这项目，现在动不动？** 先给结论，再谈怎么做。

判断只看三件事，不看 Wails 官方发了几篇博客。

**第一件：这个项目还在维护吗。** 一年没发版的桌面工具，迁移成本是纯支出。留在 v2 上用 Go 1.22 以前的版本锁住，比迁到 v3 再修一堆构建问题划算。

**第二件：你的构建链依赖 v2 的什么东西。** 用到了 `wails.json` 里自定义的 `frontend:install` / `frontend:build` 钩子、自己改过 `build/` 下的 NSIS 脚本、或者把 `AssetServer` 换成了自定义 `http.Handler` 的，这些都要重写。纯标准模板生成的 v2 项目，迁移是机械劳动；深度定制的，等于重做一个壳。

**第三件：Linux 是不是你的发布目标。** v3 需要 `webkit2gtk-4.1`，v2 用 4.0。Debian 12 / Ubuntu 24.04 之后 4.1 是主线，但你要还在给 Ubuntu 20.04 或某些 LTS 服务器版本发桌面包，4.1 的包可能装不上，这条会直接卡死发布。

对照表：

| 你的情况 | 建议 |
|---|---|
| 新项目，什么都没写 | 直接 v3，别碰 v2 |
| v2 标准模板，持续维护，发布目标 ≥ Ubuntu 24.04 | 迁，工作量可控 |
| v2 深度定制构建脚本 / 自定义 AssetServer | 缓迁，先把定制部分在 v3 上做个 PoC 再决定 |
| 要给 Ubuntu 20.04 之类老发行版发 Linux 包 | 停在 v2，或用 AppImage 打包绕开系统 webkit 依赖 |
| 项目已停止维护、只修安全 bug | 不迁，锁版本 |

**一个容易忽略的点**：v3 目前仍在快速迭代，`application.Options` 这类结构体的字段会加。如果你打算迁，是把代码迁到 v3 的"某一版"，之后每次升级都要看 release notes。这跟 v2 的稳定期不一样，得算进维护成本。

---

## 一、Wails v3 核心变化概览

| 变化 | v2 | v3 |
|------|-----|-----|
| JS 运行时 | 全局 `window.wails` | ESM 模块导入 |
| script 标签 | 普通 `<script>` | 必须 `type="module"` |
| 前端框架 | Vue/React/Svelte/Preact | Vue/React/Svelte/Preact |
| 窗口 API | `wails.Window` | 全新 `Window` 接口 |
| 事件系统 | `wails.EventsEmit/On` | 全新事件 API |
| 通知 | 无内置支持 | 内置跨平台通知 |
| 自动更新 | 无 | 内置更新器 |
| Linux WebKit | webkitgtk 4.0 | webkit2gtk 4.1 |
| 应用生命周期 | `OnStartup/OnShutdown` | `OnStartup/OnShutdown/OnBeforeClose` |
| CLI 命令 | `wails dev/build` | `wails3 dev/build`（或 `wails`） |

---

## 二、v2 vs v3 架构对比

### 2.1 项目结构变化

```
# v2 项目结构
myapp/
├── main.go
├── app.go
├── frontend/
│   ├── index.html
│   ├── src/
│   └── wails.js          # 自动生成
├── build/
│   └── appicon.png
└── wails.json

# v3 项目结构
myapp/
├── main.go
├── app.go
├── frontend/
│   ├── index.html
│   └── src/
├── build/
│   └── appicon.png
├── wails.json
└── embed/
    └── frontend/          # 嵌入的前端资源
```

### 2.2 Go 代码结构对比

```go
// ===== v2 风格 =====
package main

import (
    "github.com/wailsapp/wails/v2"
    "github.com/wailsapp/wails/v2/pkg/options"
)

func main() {
    app := &App{}

    wails.Run(&options.App{
        Title:  "My App",
        Width:  1024,
        Height: 768,
        AssetServer: &assetserver.Options{
            Assets: http.Dir("./frontend/dist"),
        },
        OnStartup:  app.startup,
        OnShutdown: app.shutdown,
        Bind: []interface{}{
            app,
        },
    })
}

// ===== v3 风格 =====
package main

import (
    "embed"
    "net/http"

    "github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
    app := application.New(application.Options{
        Name:        "My App",
        Description: "A demo application",
        Assets: application.AssetOptions{
            Handler: http.FileServer(http.FS(assets)),
        },
        Width:  1024,
        Height: 768,
    })

    app.NewWebviewWindow()

    myApp := NewApp()
    app.Bind(myApp)

    err := app.Run()
    if err != nil {
        panic(err)
    }
}
```

---

## 三、环境准备与安装

### 3.1 安装 Wails CLI

```bash
# 安装 Wails v3 CLI
go install github.com/wailsapp/wails/v3/cmd/wails3@latest

# 验证安装
wails3 version
# 或
wails version

# 检查依赖
wails3 doctor
```

### 3.2 系统依赖

**macOS：**
```bash
# macOS 自带 Xcode 工具链，通常无需额外安装
xcode-select --install
```

**Linux (Ubuntu/Debian)：**
```bash
# Wails v3 需要 webkit2gtk 4.1（重要变化！）
sudo apt install -y libwebkit2gtk-4.1-dev \
    build-essential \
    pkg-config \
    libssl-dev

# 注意：v2 使用 webkitgtk 4.0
# sudo apt install libwebkit2gtk-4.0-dev  # ← v2 的依赖，v3 不再需要
```

**Windows：**
```powershell
# 需要 WebView2 Runtime（Windows 10/11 通常已预装）
# 需要 MSVC 构建工具
winget install Microsoft.VisualStudio.2022.BuildTools
```

---

## 四、创建第一个 v3 应用

### 4.1 使用模板创建

```bash
# 使用 Vue + TypeScript 模板
wails3 init -n myapp -t vue-ts

# 或使用 React 模板
wails3 init -n myapp -t react-ts

# 或使用纯 HTML 模板（无框架）
wails3 init -n myapp -t vanilla

# 进入项目目录
cd myapp

# 启动开发模式
wails3 dev
```

### 4.2 手动创建最小项目

**main.go：**

```go
package main

import (
    "embed"
    "fmt"
    "net/http"

    "github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

type App struct {
    ctx application.Context
}

func NewApp() *App {
    return &App{}
}

func (a *App) Greet(name string) string {
    return fmt.Sprintf("Hello, %s! Welcome to Wails v3!", name)
}

func main() {
    app := application.New(application.Options{
        Name:        "Hello Wails v3",
        Description: "A minimal Wails v3 application",
        Width:       800,
        Height:      600,
        Assets: application.AssetOptions{
            Handler: http.FileServer(http.FS(assets)),
        },
    })

    myApp := NewApp()
    app.Bind(myApp)

    app.NewWebviewWindow()
    app.Run()
}
```

**frontend/index.html：**

```html
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Wails v3 App</title>
    <!-- v3 关键变化：script 必须是 type="module" -->
    <script type="module" src="/src/main.js"></script>
</head>
<body>
    <div id="app">
        <h1>Wails v3 Demo</h1>
        <input type="text" id="nameInput" placeholder="输入你的名字" />
        <button id="greetBtn">打招呼</button>
        <p id="result"></p>
    </div>
</body>
</html>
```

**frontend/src/main.js：**

```javascript
// v3 关键变化：使用 ESM 模块导入
// v2 方式（已废弃）: window.wails.CallByName(...)
// v3 方式：从 @wailsio/runtime 导入

import { CallByName } from '@wailsio/runtime';

const nameInput = document.getElementById('nameInput');
const greetBtn = document.getElementById('greetBtn');
const result = document.getElementById('result');

greetBtn.addEventListener('click', async () => {
    const name = nameInput.value || 'World';
    try {
        // v3 调用方式
        const response = await CallByName('App.Greet', name);
        result.textContent = response;
    } catch (err) {
        result.textContent = 'Error: ' + err.message;
    }
});
```

---

## 五、前端绑定：ESM 模块

### 5.1 v2 → v3 调用方式变化

```javascript
// ===== v2 调用方式（已废弃）=====

// 直接调用 Go 方法
const result = await window.wails.CallByName('App.Greet', 'World');

// 事件系统
window.wails.EventsOn('my-event', (data) => { ... });
window.wails.EventsEmit('my-event', { key: 'value' });

// 窗口操作
window.wails.WindowSetTitle('New Title');

// ===== v3 调用方式（推荐）=====

import { CallByName, EventsOn, EventsEmit, WindowSetTitle } from '@wailsio/runtime';

// 调用 Go 方法（方式不变，但通过 ESM 导入）
const result = await CallByName('App.Greet', 'World');

// 事件系统
EventsOn('my-event', (data) => { ... });
EventsEmit('my-event', { key: 'value' });

// 窗口操作
WindowSetTitle('New Title');
```

### 5.2 Vue 3 + v3 集成

```javascript
// frontend/src/services/wails.js

import { CallByName, EventsOn, EventsEmit } from '@wailsio/runtime';

export const wailsService = {
    async greet(name) {
        return await CallByName('App.Greet', name);
    },

    async getSystemInfo() {
        return await CallByName('System.GetInfo');
    },

    onFileDrop(callback) {
        return EventsOn('file-drop', callback);
    },

    onProgress(callback) {
        return EventsOn('task-progress', callback);
    },

    emitAction(action, payload) {
        EventsEmit('user-action', { action, payload });
    },
};
```

```vue
<!-- frontend/src/components/GreetForm.vue -->
<script setup>
import { ref } from 'vue';
import { wailsService } from '../services/wails';

const name = ref('');
const message = ref('');
const loading = ref(false);

async function handleGreet() {
    loading.value = true;
    try {
        message.value = await wailsService.greet(name.value);
    } catch (err) {
        message.value = 'Error: ' + err.message;
    } finally {
        loading.value = false;
    }
}
</script>

<template>
    <div class="greet-form">
        <input v-model="name" placeholder="输入名字" @keyup.enter="handleGreet" />
        <button :disabled="loading" @click="handleGreet">
            {{ loading ? '处理中...' : '打招呼' }}
        </button>
        <p v-if="message">{{ message }}</p>
    </div>
</template>
```

---

## 六、后端绑定：Go API

### 6.1 绑定方法

```go
package main

import (
    "context"
    "fmt"
    "time"

    "github.com/wailsapp/wails/v3/pkg/application"
)

type App struct {
    ctx application.Context
}

// ===== 基础方法绑定 =====

// 无参数方法
func (a *App) GetVersion() string {
    return "1.0.0"
}

// 带参数方法
func (a *App) Add(x, y int) int {
    return x + y
}

// 多返回值（错误处理）
func (a *App) ReadFile(path string) (string, error) {
    if path == "" {
        return "", fmt.Errorf("路径不能为空")
    }
    data, err := os.ReadFile(path)
    if err != nil {
        return "", err
    }
    return string(data), nil
}

// ===== 结构体返回 =====

type UserInfo struct {
    Name      string    `json:"name"`
    Email     string    `json:"email"`
    CreatedAt time.Time `json:"created_at"`
}

func (a *App) GetUser(id int) (*UserInfo, error) {
    // 模拟数据库查询
    return &UserInfo{
        Name:      "Alice",
        Email:     "alice@example.com",
        CreatedAt: time.Now(),
    }, nil
}

// ===== 列表返回 =====

func (a *App) ListUsers() ([]UserInfo, error) {
    return []UserInfo{
        {Name: "Alice", Email: "alice@example.com", CreatedAt: time.Now()},
        {Name: "Bob", Email: "bob@example.com", CreatedAt: time.Now()},
    }, nil
}

// ===== 生命周期钩子 =====

func (a *App) startup(ctx context.Context) {
    a.ctx = ctx
    fmt.Println("应用启动")
}

func (a *App) shutdown(ctx context.Context) {
    fmt.Println("应用关闭")
}

// v3 新增：关闭前确认
func (a *App) OnBeforeClose(ctx context.Context) (bool, error) {
    // 返回 true 阻止关闭，false 允许关闭
    // 可用于提示用户保存未保存的数据
    hasUnsaved := checkUnsavedChanges()
    if hasUnsaved {
        // 显示保存提示（前端处理）
        EventsEmit(ctx, "before-close", map[string]interface{}{
            "hasUnsaved": true,
        })
        return true, nil // 阻止关闭，等待用户确认
    }
    return false, nil // 允许关闭
}
```

### 6.2 事件系统

```go
// Go 端发送事件
func (a *App) StartTask(taskID string) {
    go func() {
        // 模拟长时间任务
        steps := []string{"初始化", "处理数据", "生成报告", "完成"}
        for i, step := range steps {
            time.Sleep(2 * time.Second)

            // v3 发送事件
            application.EventsEmit(a.ctx, "task-progress", map[string]interface{}{
                "taskId": taskID,
                "step":   step,
                "percent": (i + 1) * 25,
            })
        }

        application.EventsEmit(a.ctx, "task-completed", map[string]interface{}{
            "taskId": taskID,
            "status": "success",
        })
    }()
}

// Go 端监听事件
func (a *App) OnUserAction(callback func(action string, payload map[string]interface{})) {
    application.EventsOn(a.ctx, "user-action", func(data ...interface{}) {
        if len(data) > 0 {
            if m, ok := data[0].(map[string]interface{}); ok {
                action, _ := m["action"].(string)
                callback(action, m)
            }
        }
    })
}
```

---

## 七、窗口管理新 API

### 7.1 窗口配置

```go
package main

import (
    "github.com/wailsapp/wails/v3/pkg/application"
)

func main() {
    app := application.New(application.Options{
        Name:  "Multi-Window App",
        Width: 1024,
        Height: 768,
    })

    // 主窗口
    mainWin := app.NewWebviewWindow(application.WebviewWindowOptions{
        Title:     "主窗口",
        Width:     1024,
        Height:    768,
        MinWidth:  800,
        MinHeight: 600,
        MaxWidth:  1920,
        MaxHeight: 1080,
        Center:    true,
        StartState: application.Normal, // Normal / Maximized / Minimized / Fullscreen
        AlwaysOnTop: false,
        Resizable:  true,
        DisableResize: false,
        Frameless:  false,
        FullscreenEnabled: true,
    })

    // v3 新增：可轻松创建多个窗口
    settingsWin := app.NewWebviewWindow(application.WebviewWindowOptions{
        Title:  "设置",
        Width:  600,
        Height: 400,
        URL:    "/settings.html",
    })

    app.Bind(&App{mainWindow: mainWin, settingsWindow: settingsWin})
    app.Run()
}
```

### 7.2 运行时窗口操作

```go
// Go 端控制窗口
func (a *App) MinimizeWindow() {
    a.mainWindow.Minimise()
}

func (a *App) MaximizeWindow() {
    a.mainWindow.Maximise()
}

func (a *App) SetFullscreen(fullscreen bool) {
    a.mainWindow.SetFullscreen(fullscreen)
}

func (a *App) CenterWindow() {
    a.mainWindow.Center()
}

// v3: Position() 方法（原 AbsolutePosition() 已重命名）
func (a *App) MoveWindow(x, y int) {
    a.mainWindow.Position(x, y) // v3 新方法名
}
```

```javascript
// 前端控制窗口
import { WindowMinimise, WindowMaximise, WindowSetFullscreen, WindowCenter } from '@wailsio/runtime';

// 最小化
WindowMinimise();

// 最大化/还原
WindowMaximise();

// 全屏切换
WindowSetFullscreen(true);

// 居中
WindowCenter();
```

---

## 八、系统通知

### 8.1 v3 内置通知 API

```go
package main

import (
    "time"

    "github.com/wailsapp/wails/v3/pkg/application"
    "github.com/wailsapp/wails/v3/pkg/notifications"
)

type App struct {
    ctx application.Context
}

// 简单通知
func (a *App) SendNotification(title, body string) error {
    return notifications.Notify(a.ctx, notifications.Notification{
        Title: title,
        Body:  body,
    })
}

// 带图标的通知
func (a *App) NotifyDownloadComplete(filename string) {
    notifications.Notify(a.ctx, notifications.Notification{
        Title:    "下载完成",
        Body:     fmt.Sprintf("%s 已下载完成", filename),
        IconPath: "build/appicon.png",
    })
}

// 定时提醒
func (a *App) ScheduleReminder(title, body string, delay time.Duration) {
    go func() {
        time.Sleep(delay)
        notifications.Notify(a.ctx, notifications.Notification{
            Title: title,
            Body:  body,
        })
    }()
}
```

```javascript
// 前端发送通知
import { Notify } from '@wailsio/runtime';

Notify({
    title: '操作成功',
    body: '文件已保存到本地',
});
```

---

## 九、从 v2 迁移实战

### 9.1 迁移步骤清单

```
迁移 Checklist：
├── 1. 升级 Wails CLI 到 v3
├── 2. 更新 go.mod 依赖
├── 3. 修改 main.go 应用初始化
├── 4. 更新前端 script 标签为 type="module"
├── 5. 替换 window.wails 调用为 ESM 导入
├── 6. 更新窗口 API 调用
├── 7. 更新事件系统 API
├── 8. 适配 embed.FS 资源嵌入
├── 9. 更新 wails.json 配置
└── 10. 测试构建与运行
```

### 9.2 依赖更新

```bash
# 1. 更新 go.mod
go get github.com/wailsapp/wails/v3@latest
go mod tidy

# 2. 如果使用 Go 前端框架绑定
# v2: github.com/wailsapp/wails/v2/pkg/binding
# v3: 使用 application.Bind() 替代
```

### 9.3 go.mod 变化

```go
// v2 依赖
// require github.com/wailsapp/wails/v2 v2.x.x

// v3 依赖
// require github.com/wailsapp/wails/v3 v3.x.x
```

### 9.4 常见迁移代码对照表

| 场景 | v2 代码 | v3 代码 |
|------|---------|---------|
| 初始化 | `wails.Run(&options.App{...})` | `app := application.New(...); app.Run()` |
| 资源嵌入 | `AssetServer: &assetserver.Options{Assets: ...}` | `Assets: application.AssetOptions{Handler: ...}` |
| 绑定方法 | `Bind: []interface{}{app}` | `app.Bind(myApp)` |
| 前端调用 | `window.wails.CallByName(...)` | `import { CallByName } from '@wailsio/runtime'` |
| 窗口标题 | `runtime.WindowSetTitle(...)` | `import { WindowSetTitle } from '@wailsio/runtime'` |
| 绝对定位 | `runtime.WindowSetPosition(x, y)` | `window.Position(x, y)` |
| 关闭确认 | 无 | `OnBeforeClose(ctx) (bool, error)` |

---

## 十、常见问题与踩坑

### 10.1 ESM 模块问题

**问题：** `Cannot use import statement outside a module`

**原因：** script 标签缺少 `type="module"`

```html
<!-- ❌ 错误 -->
<script src="/src/main.js"></script>

<!-- ✅ 正确 -->
<script type="module" src="/src/main.js"></script>
```

### 10.2 Linux WebKit 版本

**问题：** Linux 上编译失败或运行时崩溃

**原因：** v3 需要 `webkit2gtk-4.1`，但系统只有 `webkit2gtk-4.0`

```bash
# 检查已安装版本
dpkg -l | grep webkit2gtk

# 安装 v3 需要的版本
sudo apt install libwebkit2gtk-4.1-dev

# 移除旧的（可选）
sudo apt remove libwebkit2gtk-4.0-dev
```

### 10.3 嵌入目录结构

**问题：** `no embedded files matched` 错误

```go
// ❌ 错误：路径不匹配
//go:embed all:frontend/dist

// 确保目录结构正确
// frontend/dist/ 必须存在且包含 index.html
```

### 10.4 Window API 重命名

**问题：** `AbsolutePosition` 方法不存在

```go
// ❌ v2 方法名
window.AbsolutePosition(100, 200)

// ✅ v3 方法名
window.Position(100, 200)
```

### 10.5 运行时全局对象

**问题：** `window.wails is undefined`

```javascript
// v3: @wailsio/runtime 不再暴露到 window.wails
// 如果需要全局访问（不推荐），手动挂载
import * as Wails from '@wailsio/runtime';
window.wails = Wails;
```

---

## 十一、性能与最佳实践

### 11.1 打包体积优化

Wails v3 打包后体积通常在 8-15 MB（相比 Electron 的 80-150 MB）：

```
Wails v3:
├── macOS: ~12 MB
├── Windows: ~10 MB
└── Linux: ~15 MB

Electron:
├── macOS: ~130 MB
├── Windows: ~120 MB
└── Linux: ~140 MB
```

### 11.2 生产构建优化

```bash
# 构建生产版本
wails3 build

# 启用压缩
wails3 build -clean

# 指定输出平台
wails3 build -platform darwin/universal
wails3 build -platform windows/amd64
wails3 build -platform linux/amd64

# 跳过前端构建（使用已有构建产物）
wails3 build -nosyncfrontend
```

### 11.3 开发体验优化

```bash
# 使用 wails3 doctor 诊断环境
wails3 doctor

# 开发模式自动重载
wails3 dev -s  # 开启 Svelte 热更新
wails3 dev -r  # 开启 React 热更新

# 指定前端开发服务器端口
wails3 dev -frontenddevserverurl http://localhost:5173
```

### 11.4 性能最佳实践

```go
// ✅ 大数据传输使用流式处理
func (a *App) StreamLargeData(ctx context.Context) error {
    for i := 0; i < 10000; i++ {
        // 通过事件流式传输
        application.EventsEmit(ctx, "data-chunk", map[string]interface{}{
            "index": i,
            "data":  generateChunk(i),
        })
        time.Sleep(10 * time.Millisecond) // 避免阻塞 UI
    }
    application.EventsEmit(ctx, "data-complete", nil)
    return nil
}

// ❌ 避免：一次性返回大数据
func (a *App) GetAllData() ([]byte, error) {
    // 100MB+ 数据可能导致 UI 卡死
    return readHugeFile()
}
```

---



---

## 十二、CLI 速查：wails3 与 v2 的 wails 如何共存

迁移期最尴尬的场景：手上同时有 v2 老项目和 v3 新项目，两个 CLI 抢同一个名字。

v3 的 CLI 二进制叫 `wails3`，就是为了避免覆盖 v2 的 `wails`。用 `go install` 装的时候装到不同的可执行文件名，两个可以并存：

```bash
# v2 CLI（保持原样，不要卸）
go install github.com/wailsapp/wails/v2/cmd/wails@latest

# v3 CLI
go install github.com/wailsapp/wails/v3/cmd/wails3@latest

# 两个都验证一下
which wails wails3
wails version
wails3 version
```

`$GOPATH/bin` 在 PATH 里的话，两个都是全局可用的。动手迁移时按项目目录分别调用，不要试图做个别名把 `wails` 指向 `wails3`——v2 项目会立刻报参数不认识。

常用命令对照：

| 动作 | v2 | v3 |
|---|---|---|
| 新建项目 | `wails init -n app -t vue-ts` | `wails3 init -n app -t vue-ts` |
| 开发模式 | `wails dev` | `wails3 dev` |
| 生产构建 | `wails build` | `wails3 build` |
| 环境诊断 | `wails doctor` | `wails3 doctor` |
| 生成绑定 | `wails generate module` | `wails3 generate bindings` |
| 清缓存重建 | `wails build -clean` | `wails3 build -clean` |

一个实测会踩的坑：`wails3 generate bindings` 默认从 `frontend/` 走，如果你的前端目录不叫 `frontend`（比如改成了 `web/` 或 `ui/`），得显式指定路径，否则生成的 bindings 是空的，前端调用时报 `CallByName is not a function`。

---

## 十三、迁移工作量怎么估

工时这东西因人而异，但拆解是固定的。按一个中等规模应用（10~20 个绑定方法、3~5 个窗口、有托盘和通知）估算，机械部分和返工部分大致是 3:7：

| 环节 | 内容 | 占比 |
|---|---|---|
| 依赖与入口重写 | `go.mod` 换路径、`main.go` 换成 `application.New` 结构 | 15% |
| 前端 JS 改造 | `window.wails.*` 全量替换为 ESM 导入，`<script>` 加 `type="module"` | 20% |
| 窗口 API 适配 | 窗口配置结构体字段重排、方法重命名（`AbsolutePosition` → `Position` 之类） | 25% |
| 构建链修复 | `go:embed` 路径、`wails.json` 字段、CI 脚本、交叉编译目标 | 25% |
| 联调与回归 | 事件时序、关闭确认逻辑、通知权限（macOS 会弹一次系统授权） | 15% |

真正容易超时的不是改代码，是**构建链**。v2 的 `wails build` 会自己处理前端 install/build，v3 对前端构建的介入更少，很多项目在这里第一次报错才发现 `frontend/dist` 从没被真正嵌入过。

建议的推进顺序：先只改 `main.go` 和 `go.mod`，让空壳能跑起来；再按窗口逐个适配；最后一次性替换前端调用。不要反过来从 JS 开始——Go 侧结构没定，前端改完还得再改。

---

## 十四、常见问题 FAQ

**Q：v3 里 `window.wails` 真的没有了？老代码全废？**

是的，v3 的 runtime 不再往 `window` 上挂全局对象，改成 ESM 包 `@wailsio/runtime`。想让老代码少改，可以在入口处手动挂一个兼容层（见 10.5），但这只是过渡手段，不建议长期留着——它会把类型提示和 tree-shaking 一起丢掉。

**Q：v2 项目还能继续用吗，会不会突然不能编译？**

能。v2 的模块路径 `github.com/wailsapp/wails/v2` 是独立版本线，`go.mod` 锁住之后不会自己跳版本。真正的风险是间接依赖：v2 依赖的 webkit 绑定包如果只跟进新系统，你在老 Go 版本上迟早 build 不过去。所以"不迁"要配合"锁 Go 版本"一起做。

**Q：macOS 上打包出来的应用打开提示"已损坏"？**

不是损坏，是 Gatekeeper 的隔离属性。本地测试时 `xattr -cr /Applications/YourApp.app` 清掉隔离标记即可。要真正分发给别人，得走代码签名 + 公证（notarization），v3 的 `wails3 build` 支持传签名参数，但证书和 Apple ID 得自己准备，这块跟 Wails 版本无关。

**Q：多窗口之间怎么共享状态？**

不要指望窗口对象直接互访。v3 的做法是走应用级事件：一个窗口 `EventsEmit`，另一个窗口 `EventsOn` 订阅，Go 侧需要广播时用 `application.EventsEmit`。窗口只是渲染载体，状态归应用层管。这条在单窗口时代可以不讲究，多窗口下做错会立刻出现"两个窗口显示的数据不一致"。

**Q：v3 的自动更新能直接用吗？**

能，但先想清楚更新源。v3 内置的更新器需要一个能返回版本信息的地址（自己的静态服务器或 GitHub Releases）。如果你在中国大陆分发，GitHub Releases 的下载速度会让更新体验很差，得自建 CDN。这块的工作量常被低估。

**Q：从 v2 迁移后体积变大了，正常吗？**

正常，主要来自两处：`go:embed` 嵌入的前端资源没有压缩、以及 v3 引入了更多运行时代码。检查 `frontend/dist` 里有没有残留的 source map 和 `node_modules` 误嵌进去的文件。用 `wails3 build -clean` 先排除缓存干扰，再对比体积。

---

## 相关阅读

- [继续维护 v2 项目：v2 与 v3 的长期共存策略](/dev/backend/golang/wails-v3-migration-v2-maintenance-go-desktop-2026)
- [用 Wails + Vue 写一个桌面应用：从零到打包](/dev/backend/golang/Wails-Vue-Desktop-App)
- [Wails 应用里的 Go 缓存层设计与性能实测](/dev/backend/golang/Wails-Go-Cache-Performance)
- [Go 零拷贝读取器实战与原理解析](/dev/backend/golang/Go 零拷贝读取器实战与原理解析)
- [Go 并发模式进阶：高级并发编程技巧](/dev/backend/golang/go-concurrency-patterns-advanced)
- [Go 内存管理与垃圾回收：深入理解 GC 机制](/dev/backend/golang/go-memory-management-gc)
## 参考资料

- [Wails v3 官方文档](https://v3.wails.io/)
- [Wails v3 GitHub](https://github.com/wailsapp/wails/releases)
- [Wails v2 → v3 迁移指南](https://v3.wails.io/zh-cn/guides/migration/)
- [Wails v3 Go Package 文档](https://pkg.go.dev/github.com/wailsapp/wails/v3)
- [Wails Vue 模板](https://github.com/wailsapp/wails-templates)
