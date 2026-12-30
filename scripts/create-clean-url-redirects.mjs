import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const distPath = join(__dirname, '../docs/.vitepress/dist')
const SITE_HOST = 'https://friday-go.icu'

// 重定向规则列表：from 是相对 dist 的路径（无首 /），to 是站点绝对路径（有首 /）
// 新增于 2026-08-24：修复 GSC 报告的 92 个 404 URL（取前 10 个抽样 + 历史已知）
const redirectPages = [
  // ⚠️ 铁律：绝不为「已存在真实文章」的路径建重定向——脚本在 vitepress build 之后运行，
  //    生成的 X.html 会直接覆盖 VitePress 渲染出的同名文章页，导致文章线上不可访问。
  //
  // 2026-09-10 移除 Tools/online-tools 规则：
  //   docs/Tools/online-tools.md 是真实文章，原规则生成 /Tools/online-tools.html 覆盖了它，
  //   并造成 /Tools/online-tools → /Tools/online-tools/ → /tools/online-tools 循环跳转。

  // 2026-08-24 新增：GSC 报告的 404 URL 修复
  // 1. wails-tutorial-series（连续 2 周 404，旧系列合并遗留）
  { from: 'wails-tutorial-series', to: '/dev/backend/golang/wails/' },
  { from: 'wails-tutorial-series/index', to: '/dev/backend/golang/wails/' },

  // 2. thinking 孤岛目录（6 个）—— 源目录里只有 method/ 和 notes/，没有 system/ 或 backend/
  { from: 'thinking/system', to: '/thinking/method/' },
  { from: 'thinking/system/index', to: '/thinking/method/' },
  { from: 'thinking/system/database', to: '/thinking/method/' },
  { from: 'thinking/system/database/index', to: '/thinking/method/' },
  { from: 'thinking/backend', to: '/thinking/method/' },
  { from: 'thinking/backend/index', to: '/thinking/method/' },
  { from: 'thinking/backend/golang', to: '/thinking/method/' },
  { from: 'thinking/backend/golang/index', to: '/thinking/method/' },
  { from: 'thinking/backend/php', to: '/thinking/method/' },
  { from: 'thinking/backend/php/index', to: '/thinking/method/' },
  { from: 'thinking/backend/python', to: '/thinking/method/' },
  { from: 'thinking/backend/python/index', to: '/thinking/method/' },

  // 3. zh 双路径异常
  { from: 'zh/zh', to: '/' },
  { from: 'zh/zh/index', to: '/' },

  // 4. 旧 zh 路径 + RAG 文章迁移
  // 2026-09-10 修正死链：原 to 指向 /dev/backend/golang/Golang实现RAG系统-...html（不存在），
  // 改指站内真实的 RAG 架构长文 /ai/rag-system-architecture
  { from: 'zh/golang/Building-RAG-System-with-Golang-OpenAI-Vector-Database', to: '/ai/rag-system-architecture' },
  { from: 'zh/golang/Building-RAG-System-with-Golang-OpenAI-Vector-Database/index', to: '/ai/rag-system-architecture' },

  // 5. 中文 slug 路径迁移：原文已并入 thinking/method 新树（同源文章，不再回落到 hub）
  { from: 'golang/2025年最佳Go-Web框架深度解析：资深开发者的选择指南', to: '/thinking/method/2025年最佳Go-Web框架深度解析：资深开发者的选择指南' },
  { from: 'golang/2025年最佳Go-Web框架深度解析：资深开发者的选择指南/index', to: '/thinking/method/2025年最佳Go-Web框架深度解析：资深开发者的选择指南' },

  // 6. 历史已知 404（来自 8/7 GSC 报告）
  { from: 'zh/golang/Cleaner-Go-Code-in-2025-Compact-Error-Handling', to: '/dev/backend/golang/' },
  // 2026-09-10 移除 tools/Git高级命令教程 规则：macOS 大小写不敏感文件系统下
  // from='tools/Git高级命令教程' 实际写入 Tools/Git高级命令教程.html，覆盖真实文章 docs/Tools/Git高级命令教程.md
  { from: '工具', to: '/Tools/' },
  { from: '工具/index', to: '/Tools/' },
  { from: 'dev/backend/php/PHP设计模式', to: '/dev/backend/php/' },
  { from: 'dev/backend/php/PHP性能优化', to: '/dev/backend/php/' },
  { from: 'dev/backend/golang/Go微服务架构设计', to: '/dev/backend/golang/' },

  // 7. 2026-09-11 新增：GSC 报告的 4 个新 404（已验证全部真实 404，目标全部线上 200）
  // 旧 /golang/ 顶层路径 → 真实文章在 /dev/backend/golang/（目录重构前外链）
  { from: 'golang/Golang实现RAG系统-从OpenAI到向量数据库', to: '/dev/backend/golang/Golang实现RAG系统-从OpenAI到向量数据库' },
  { from: 'golang/Golang实现RAG系统-从OpenAI到向量数据库/index', to: '/dev/backend/golang/Golang实现RAG系统-从OpenAI到向量数据库' },
  // PHP微服务（无精确同源文章）→ 最相关的单体到微服务重构长文
  { from: 'dev/backend/php/PHP微服务', to: '/dev/backend/php/PHP旧项目重构实战：从单体到微服务' },
  { from: 'dev/backend/php/PHP微服务/index', to: '/dev/backend/php/PHP旧项目重构实战：从单体到微服务' },
  // Go小型项目实战（无精确同源文章）→ Go 分类 hub
  { from: 'dev/backend/golang/Go小型项目实战', to: '/dev/backend/golang/' },
  { from: 'dev/backend/golang/Go小型项目实战/index', to: '/dev/backend/golang/' },
  // 中文目录名「工具」下的 Qwen → 真实文章在 thinking/notes（空格必须写 %20）
  { from: '工具/Qwen', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  { from: '工具/Qwen/index', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },

  // 8. 2026-11-24 旧顶层目录清理：docs/golang、docs/database 源码已并入新树
  // 旧 /golang/Building-RAG... 与新树 RAG 文章为同一篇（重复内容），跳转至新规范 URL
  { from: 'golang/Building-RAG-System-with-Golang-OpenAI-Vector-Database', to: '/dev/backend/golang/Golang实现RAG系统-从OpenAI到向量数据库' },
  { from: 'golang/Building-RAG-System-with-Golang-OpenAI-Vector-Database/index', to: '/dev/backend/golang/Golang实现RAG系统-从OpenAI到向量数据库' },
  // 旧 /golang/ 分类 hub → 新 Go 分类 hub
  { from: 'golang', to: '/dev/backend/golang/' },
  { from: 'golang/index', to: '/dev/backend/golang/' },
  // 旧 /database/ PG17 文章 → 新树数据库目录
  { from: 'database/postgresql-17-incremental-backup-json-table-pgvector-2026', to: '/dev/system/database/postgresql-17-incremental-backup-json-table-pgvector-2026' },
  { from: 'database/postgresql-17-incremental-backup-json-table-pgvector-2026/index', to: '/dev/system/database/postgresql-17-incremental-backup-json-table-pgvector-2026' },
  // 旧 /database/ 分类 hub → 新数据库分类 hub
  { from: 'database', to: '/dev/system/database/' },
  { from: 'database/index', to: '/dev/system/database/' },

  // 9. 2026-11-27 周五复盘：GSC 404/高曝光旧 slug 同源迁移补 301 型跳转
  //    每条均已核验：目标新文章线上 200，旧路径与新树为同一篇文章。
  // 9.1 旧「工具/」中文目录下的三篇 → 分别归入 notes / Tools / method 新树
  { from: '工具/Qwen Code 30个使用小技巧', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  { from: '工具/Qwen Code 30个使用小技巧/index', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  { from: '工具/Arc 浏览器更符合开发者', to: '/Tools/Arc%20浏览器更符合开发者' },
  { from: '工具/Arc 浏览器更符合开发者/index', to: '/Tools/Arc%20浏览器更符合开发者' },
  { from: '工具/测试驱动开发 以测试为引擎的软件工程实践', to: '/thinking/method/测试驱动开发%20以测试为引擎的软件工程实践' },
  { from: '工具/测试驱动开发 以测试为引擎的软件工程实践/index', to: '/thinking/method/测试驱动开发%20以测试为引擎的软件工程实践' },
  // 9.2 旧顶层 /golang/ 文章 → 新树 Go 后端目录（同一篇）
  { from: 'golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相', to: '/dev/backend/golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相' },
  { from: 'golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相/index', to: '/dev/backend/golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相' },
  // 9.3 旧英文 ThinkPHP slug（/php/ 与 /zh/php/ 两个变体）→ 新树 PHP 目录（同一篇）
  { from: 'php/ThinkPHP-20-Years-of-Chinese-Web-Development', to: '/dev/backend/php/ThinkPHP近20年-中国Web开发的时代印记' },
  { from: 'php/ThinkPHP-20-Years-of-Chinese-Web-Development/index', to: '/dev/backend/php/ThinkPHP近20年-中国Web开发的时代印记' },
  { from: 'zh/php/ThinkPHP-20-Years-of-Chinese-Web-Development', to: '/dev/backend/php/ThinkPHP近20年-中国Web开发的时代印记' },
  { from: 'zh/php/ThinkPHP-20-Years-of-Chinese-Web-Development/index', to: '/dev/backend/php/ThinkPHP近20年-中国Web开发的时代印记' },
  // 9.4 旧英文 Fyne/Wails 对比 slug → 新树 wails 目录（同一篇）
  { from: 'golang/Fyne-vs-Wails-Deep-Comparison-Choosing-the-Best-Go-Desktop-Framework', to: '/dev/backend/golang/wails/Fyne与Wails深度对比-选择最适合你的Go桌面应用框架' },
  { from: 'golang/Fyne-vs-Wails-Deep-Comparison-Choosing-the-Best-Go-Desktop-Framework/index', to: '/dev/backend/golang/wails/Fyne与Wails深度对比-选择最适合你的Go桌面应用框架' },
  // 9.5 旧 /zh/golang/ 中文框架评测 slug → thinking/method 新树（同一篇）
  { from: 'zh/golang/2025年最佳Go-Web框架深度解析：资深开发者的选择指南', to: '/thinking/method/2025年最佳Go-Web框架深度解析：资深开发者的选择指南' },
  { from: 'zh/golang/2025年最佳Go-Web框架深度解析：资深开发者的选择指南/index', to: '/thinking/method/2025年最佳Go-Web框架深度解析：资深开发者的选择指南' },

  // 10. 2026-11-27 排查补充：GSC 抽样发现的两条遗漏同源旧 slug（目标均线上 200，同一篇）
  // 10.1 旧英文 kubectl CLI 教程 slug → 新树 Go 后端目录（同一篇）
  { from: 'golang/building-kubectl-like-cli-tools-with-go', to: '/dev/backend/golang/用%20Go%20构建一个类%20kubectl%20的命令行工具' },
  { from: 'golang/building-kubectl-like-cli-tools-with-go/index', to: '/dev/backend/golang/用%20Go%20构建一个类%20kubectl%20的命令行工具' },
  // 10.2 旧 /zh/golang/ 守护进程中文 slug → thinking/method 新树（同一篇）
  { from: 'zh/golang/Go语言实现守护进程的技术详解', to: '/thinking/method/Go语言实现守护进程的技术详解' },
  { from: 'zh/golang/Go语言实现守护进程的技术详解/index', to: '/thinking/method/Go语言实现守护进程的技术详解' },

  // 11. 2026-11-30 全量清理：GSC「已抓取-尚未编入索引」逐条实测出的 43 条线上 404 旧路径
  //     每条均已 curl 复核：旧路径 404、目标新文 200，且为同源文章（同一标题/同一主题）。
  //     无同源新文的旧路径（如 Building-Kubernetes-Operators、go-react-real-time-chat-app 等）保持 404，不做软跳转。
  // 11.1 旧 /golang/ 顶层英文与中文 slug → 新树 dev/backend/golang
  { from: 'golang/GO语言开发终端小工具后续', to: '/dev/backend/golang/GO语言开发终端小工具后续' },
  { from: 'golang/GO语言开发终端小工具后续/index', to: '/dev/backend/golang/GO语言开发终端小工具后续' },
  { from: 'golang/golang提升效率的小工具', to: '/dev/backend/golang/golang提升效率的小工具' },
  { from: 'golang/golang提升效率的小工具/index', to: '/dev/backend/golang/golang提升效率的小工具' },
  { from: 'golang/Small-Tools-to-Boost-Golang-Development-Efficiency', to: '/dev/backend/golang/golang提升效率的小工具' },
  { from: 'golang/Small-Tools-to-Boost-Golang-Development-Efficiency/index', to: '/dev/backend/golang/golang提升效率的小工具' },
  { from: 'golang/基于wails和Tailwindcss的应用开发', to: '/dev/backend/golang/Wails-Tailwind-Development' },
  { from: 'golang/基于wails和Tailwindcss的应用开发/index', to: '/dev/backend/golang/Wails-Tailwind-Development' },
  { from: 'golang/基于Wails和Vue.js打造跨平台桌面应用', to: '/dev/backend/golang/Wails-Vue-Desktop-App' },
  { from: 'golang/基于Wails和Vue.js打造跨平台桌面应用/index', to: '/dev/backend/golang/Wails-Vue-Desktop-App' },
  { from: 'golang/Go语言并发模式实战指南', to: '/thinking/method/Go语言并发模式实战指南' },
  { from: 'golang/Go语言并发模式实战指南/index', to: '/thinking/method/Go语言并发模式实战指南' },
  { from: 'zh/golang/golang 实现协程池', to: '/dev/backend/golang/golang%20实现协程池' },
  { from: 'zh/golang/golang 实现协程池/index', to: '/dev/backend/golang/golang%20实现协程池' },
  { from: 'golang/Goroutine-Pool-Implementation-in-Golang', to: '/dev/backend/golang/golang%20实现协程池' },
  { from: 'golang/Goroutine-Pool-Implementation-in-Golang/index', to: '/dev/backend/golang/golang%20实现协程池' },
  { from: 'golang/Go-Error-Handling-Best-Practices-2025-Complete-Guide', to: '/dev/backend/golang/2025年更清洁的Go代码：紧凑的错误管理' },
  { from: 'golang/Go-Error-Handling-Best-Practices-2025-Complete-Guide/index', to: '/dev/backend/golang/2025年更清洁的Go代码：紧凑的错误管理' },
  { from: 'golang/Walmart-AI-Shopping-and-Automated-Purchasing-Decision-Technical-Principles', to: '/dev/backend/golang/沃尔玛AI购物、自动化购买决策%20%20的技术原理' },
  { from: 'golang/Walmart-AI-Shopping-and-Automated-Purchasing-Decision-Technical-Principles/index', to: '/dev/backend/golang/沃尔玛AI购物、自动化购买决策%20%20的技术原理' },
  { from: 'golang/Go-CLI-Utility-Development-Practice', to: '/dev/backend/golang/用%20Go%20构建一个类%20kubectl%20的命令行工具' },
  { from: 'golang/Go-CLI-Utility-Development-Practice/index', to: '/dev/backend/golang/用%20Go%20构建一个类%20kubectl%20的命令行工具' },
  { from: 'golang/10-Essential-Go-Tools-to-Boost-Development-Efficiency', to: '/dev/backend/golang/加快开发速度的十大必备Go库' },
  { from: 'golang/10-Essential-Go-Tools-to-Boost-Development-Efficiency/index', to: '/dev/backend/golang/加快开发速度的十大必备Go库' },
  { from: 'golang/Every-Golang-Programmer-Needs-This', to: '/dev/backend/golang/每个-Golang-程序员都需要这个' },
  { from: 'golang/Every-Golang-Programmer-Needs-This/index', to: '/dev/backend/golang/每个-Golang-程序员都需要这个' },
  { from: 'zh/golang/每个-Golang-程序员都需要这个', to: '/dev/backend/golang/每个-Golang-程序员都需要这个' },
  { from: 'zh/golang/每个-Golang-程序员都需要这个/index', to: '/dev/backend/golang/每个-Golang-程序员都需要这个' },
  { from: 'golang/advanced-go-concurrency-patterns', to: '/dev/backend/golang/go-concurrency-patterns-advanced' },
  { from: 'golang/advanced-go-concurrency-patterns/index', to: '/dev/backend/golang/go-concurrency-patterns-advanced' },
  { from: 'golang/deep-dive-go-channels-batch-reading-practical-applications', to: '/dev/backend/golang/Go-Channel-Batch-Read' },
  { from: 'golang/deep-dive-go-channels-batch-reading-practical-applications/index', to: '/dev/backend/golang/Go-Channel-Batch-Read' },
  { from: 'golang/10-Golang-Security-Gotchas-And-the-Fixes-That-Actually-Work-en', to: '/security/engineering/10个Golang安全陷阱及真正有效的修复方案' },
  { from: 'golang/10-Golang-Security-Gotchas-And-the-Fixes-That-Actually-Work-en/index', to: '/security/engineering/10个Golang安全陷阱及真正有效的修复方案' },
  { from: 'golang/Mainstream-Go-Security-Libraries-Guide', to: '/security/engineering/Go-Security-Libraries' },
  { from: 'golang/Mainstream-Go-Security-Libraries-Guide/index', to: '/security/engineering/Go-Security-Libraries' },
  { from: 'golang/restful-api-versioning.en', to: '/dev/backend/golang/Go-RESTful-API-Versioning' },
  { from: 'golang/restful-api-versioning.en/index', to: '/dev/backend/golang/Go-RESTful-API-Versioning' },
  { from: 'golang/distributed-tracing-opentelemetry-go', to: '/dev/backend/golang/go-distributed-tracing' },
  { from: 'golang/distributed-tracing-opentelemetry-go/index', to: '/dev/backend/golang/go-distributed-tracing' },
  { from: 'golang/high-performance-websockets-go', to: '/thinking/method/High-Performance-Go-Game-API' },
  { from: 'golang/high-performance-websockets-go/index', to: '/thinking/method/High-Performance-Go-Game-API' },
  { from: 'golang/golang-socket-architecture-building-high-performance-game-servers', to: '/thinking/method/High-Performance-Go-Game-API' },
  { from: 'golang/golang-socket-architecture-building-high-performance-game-servers/index', to: '/thinking/method/High-Performance-Go-Game-API' },
  { from: 'golang/Go-Containerization-Best-Practices-Docker-Optimization', to: '/devops/docker-best-practices' },
  { from: 'golang/Go-Containerization-Best-Practices-Docker-Optimization/index', to: '/devops/docker-best-practices' },
  { from: 'golang/Go-Concurrency-Patterns-Practical-Guide-2024', to: '/thinking/method/Go-Concurrency-Patterns-Guide' },
  { from: 'golang/Go-Concurrency-Patterns-Practical-Guide-2024/index', to: '/thinking/method/Go-Concurrency-Patterns-Guide' },
  { from: 'golang/Gomail邮件发送包', to: '/dev/backend/golang/Gomail邮件发送包' },
  { from: 'golang/Gomail邮件发送包/index', to: '/dev/backend/golang/Gomail邮件发送包' },
  { from: 'golang/Go 开发IP过滤小脚本.html', to: '/dev/backend/golang/Go%20开发IP过滤小脚本' },
  { from: 'golang/Go 零拷贝读取器实战与原理解析.html', to: '/dev/backend/golang/Go%20零拷贝读取器实战与原理解析' },
  { from: 'golang/Building-RAG-Systems-with-Golang-Complete-Implementation-from-OpenAI-to-Vector-Database', to: '/dev/backend/golang/Golang实现RAG系统-从OpenAI到向量数据库' },
  { from: 'golang/Building-RAG-Systems-with-Golang-Complete-Implementation-from-OpenAI-to-Vector-Database/index', to: '/dev/backend/golang/Golang实现RAG系统-从OpenAI到向量数据库' },
  { from: 'golang/Modern-Software-Engineering-Principles-for-High-Quality-Golang-Backends', to: '/thinking/method/高质量Golang后端的现代软件工程原则' },
  { from: 'golang/Modern-Software-Engineering-Principles-for-High-Quality-Golang-Backends/index', to: '/thinking/method/高质量Golang后端的现代软件工程原则' },
  { from: 'golang/scalable-web-services-go-grpc', to: '/dev/backend/golang/microservices-architecture' },
  { from: 'golang/scalable-web-services-go-grpc/index', to: '/dev/backend/golang/microservices-architecture' },
  { from: 'golang/go-microservices-communication-patterns', to: '/dev/backend/golang/microservices-architecture' },
  { from: 'golang/go-microservices-communication-patterns/index', to: '/dev/backend/golang/microservices-architecture' },
  { from: 'golang/go-resilience-patterns-circuit-breaker-retry', to: '/dev/backend/golang/circuit-breaker-rate-limiting' },
  { from: 'golang/go-resilience-patterns-circuit-breaker-retry/index', to: '/dev/backend/golang/circuit-breaker-rate-limiting' },
  { from: 'golang/Go-Build-Remote-Storage-MCP-Server-Practice', to: '/ai/mcp-server-practice' },
  { from: 'golang/Go-Build-Remote-Storage-MCP-Server-Practice/index', to: '/ai/mcp-server-practice' },

  // 11.2 旧 /php/ 顶层 slug（含 .html 变体）→ 新树 dev/backend/php
  { from: 'php/PHP $_SESSION 引发的Bug', to: '/dev/backend/php/PHP%20$_SESSION%20引发的Bug' },
  { from: 'php/PHP $_SESSION 引发的Bug/index', to: '/dev/backend/php/PHP%20$_SESSION%20引发的Bug' },
  { from: 'php/PHP $_SESSION 引发的Bug.html', to: '/dev/backend/php/PHP%20$_SESSION%20引发的Bug' },
  { from: 'php/Laravel-admin特殊路由操作.html', to: '/dev/backend/php/Laravel-Admin-Special-Routes' },
  { from: 'php/Laravel-Carbon-类使用', to: '/dev/backend/php/Laravel-Carbon-Class-Usage' },
  { from: 'php/Laravel-Carbon-类使用/index', to: '/dev/backend/php/Laravel-Carbon-Class-Usage' },
  { from: 'php/Laravel-Carbon-类使用.html', to: '/dev/backend/php/Laravel-Carbon-Class-Usage' },
  { from: 'php/Laravel-Carbon-Class-Usage', to: '/dev/backend/php/Laravel-Carbon-Class-Usage' },
  { from: 'php/Laravel-Carbon-Class-Usage/index', to: '/dev/backend/php/Laravel-Carbon-Class-Usage' },
  { from: 'php/Laravel-Manual-Build', to: '/dev/backend/php/Laravel%20手工构建' },
  { from: 'php/Laravel-Manual-Build/index', to: '/dev/backend/php/Laravel%20手工构建' },
  { from: 'php/PHP配置文件详解', to: '/dev/backend/php/PHP配置文件详解' },
  { from: 'php/PHP配置文件详解/index', to: '/dev/backend/php/PHP配置文件详解' },
  { from: 'zh/php/PHP配置文件详解', to: '/dev/backend/php/PHP配置文件详解' },
  { from: 'zh/php/PHP配置文件详解/index', to: '/dev/backend/php/PHP配置文件详解' },

  // 11.3 旧 /zh/工具/、/Tools/ 中文目录 → 新树 Tools 或 thinking
  { from: 'zh/工具/MCP服务器精选：提升AI编程效率的5大神器', to: '/data/automation/MCP服务器精选：提升AI编程效率的5大神器' },
  { from: 'zh/工具/MCP服务器精选：提升AI编程效率的5大神器/index', to: '/data/automation/MCP服务器精选：提升AI编程效率的5大神器' },
  { from: 'zh/工具/Composer配置文件说明', to: '/Tools/Composer配置文件说明' },
  { from: 'zh/工具/Composer配置文件说明/index', to: '/Tools/Composer配置文件说明' },
  { from: 'zh/工具/单文件代码部署工具', to: '/Tools/单文件代码部署工具' },
  { from: 'zh/工具/单文件代码部署工具/index', to: '/Tools/单文件代码部署工具' },
  { from: 'zh/工具/IDE偷懒小工具', to: '/Tools/IDE偷懒小工具' },
  { from: 'zh/工具/IDE偷懒小工具/index', to: '/Tools/IDE偷懒小工具' },
  { from: 'Tools/使用Devslog结构化日志处理', to: '/Tools/Devslog-Structured-Logging' },
  { from: 'Tools/使用Devslog结构化日志处理/index', to: '/Tools/Devslog-Structured-Logging' },
  { from: 'Tools/Vibe-Coding-ChatGPT-5.1', to: '/thinking/notes/Vibe-Coding-时代的开发者：如何跟-ChatGPT-5.1-一起写代码，而不是被替代' },
  { from: 'Tools/Vibe-Coding-ChatGPT-5.1/index', to: '/thinking/notes/Vibe-Coding-时代的开发者：如何跟-ChatGPT-5.1-一起写代码，而不是被替代' },
  { from: 'Tools/AutoGen in Financial Data Analysis: Automating Workflows with AI Agents.html', to: '/data/automation/autogen-financial-analysis' },

  // 11.4 旧 /database/、/zh/数据库/ → 新树 dev/system/database
  { from: 'zh/数据库/PostgreSQL-10个鲜为人知的强大功能', to: '/dev/system/database/PostgreSQL-10个鲜为人知的强大功能' },
  { from: 'zh/数据库/PostgreSQL-10个鲜为人知的强大功能/index', to: '/dev/system/database/PostgreSQL-10个鲜为人知的强大功能' },
  { from: 'database/MySQL-Configuration-File-Analysis', to: '/dev/system/database/MySQL-Configuration-Analysis' },
  { from: 'database/MySQL-Configuration-File-Analysis/index', to: '/dev/system/database/MySQL-Configuration-Analysis' },

  // 11.5 补漏（69 条样本复查后剩余可匹配项）
  { from: 'golang/From-Trace-to-Insight-A-Closed-Loop-Observability-Practice-for-Go-Projects', to: '/thinking/method/从 trace 到洞察：Go 项目的可观测性闭环实践' },
  { from: 'golang/From-Trace-to-Insight-A-Closed-Loop-Observability-Practice-for-Go-Projects/index', to: '/thinking/method/从 trace 到洞察：Go 项目的可观测性闭环实践' },
  { from: 'zh/golang/golang Web应用完整安全指南', to: '/security/engineering/golang%20Web应用完整安全指南' },
  { from: 'zh/golang/golang Web应用完整安全指南/index', to: '/security/engineering/golang%20Web应用完整安全指南' },

  // 12. 2026-12-01 清理 GSC「未找到 (404)」报告中的 79 条记录
  //     79 条逐条实测：19 条已恢复 200，60 条仍 404。
  //     60 条中区分三类：
  //       A 真实路径迁移（文件同名，只是目录/大小写/.html 变了）→ 补跳转，本节 12.1/12.2/12.3
  //       B 垃圾探测 URL（如 /lazq、/uimzf、/oazfqzfe/...bzs、/wqk?bgn=）→ 保持 404，不做跳转
  //       C 从未存在过的路径（PHP基础入门、Go语言零基础入门、Go调试技巧 等，git 全历史无记录）
  //         → 保持 404。给不存在的主题造跳转会被判软 404，比 404 更有害，明确不做。
  // 12.1 旧 /工具/ 中文目录 → 新树（4 条）
  { from: '工具/MCP 提示语管理工具.html', to: '/data/automation/MCP%20提示语管理工具' },
  { from: '工具/Qwen Code 30个使用小技巧', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  { from: '工具/Qwen Code 30个使用小技巧/index', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  { from: '工具/Arc 浏览器更符合开发者', to: '/Tools/Arc%20浏览器更符合开发者' },
  { from: '工具/Arc 浏览器更符合开发者/index', to: '/Tools/Arc%20浏览器更符合开发者' },
  { from: '工具/测试驱动开发 以测试为引擎的软件工程实践', to: '/thinking/method/测试驱动开发%20以测试为引擎的软件工程实践' },
  { from: '工具/测试驱动开发 以测试为引擎的软件工程实践/index', to: '/thinking/method/测试驱动开发%20以测试为引擎的软件工程实践' },

  // 12.2 大小写错位与 .html 变体（4 条）
  { from: 'tools/Docker部署Go项目实践指南', to: '/Tools/Docker部署Go项目实践指南' },
  { from: 'tools/Docker部署Go项目实践指南/index', to: '/Tools/Docker部署Go项目实践指南' },
  { from: 'tools/Git高级命令教程', to: '/Tools/Git高级命令教程' },
  { from: 'tools/Git高级命令教程/index', to: '/Tools/Git高级命令教程' },
  { from: 'Tools/Qwen Code 30个使用小技巧', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  { from: 'Tools/Qwen Code 30个使用小技巧/index', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  { from: 'Tools/Git基本操作', to: '/Tools/Git%20基本操作' },
  { from: 'Tools/Git基本操作/index', to: '/Tools/Git%20基本操作' },

  // 12.3 真实文章旧 slug（改了文件名或英文→中文）→ 补跳转（6 条）
  { from: 'golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相', to: '/dev/backend/golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相' },
  { from: 'golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相/index', to: '/dev/backend/golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相' },
  { from: 'dev/backend/golang/go-errgroup-structured-concurrency-2026', to: '/dev/backend/golang/go-errgroup-structured-concurrency' },
  { from: 'dev/backend/golang/go-errgroup-structured-concurrency-2026/index', to: '/dev/backend/golang/go-errgroup-structured-concurrency' },
  { from: 'dev/backend/golang/rust-vs-go-2026', to: '/dev/backend/golang/rust-vs-go-2026-performance-comparison' },
  { from: 'dev/backend/golang/rust-vs-go-2026/index', to: '/dev/backend/golang/rust-vs-go-2026-performance-comparison' },
  { from: 'wails-tutorial-series/02-first-app', to: '/dev/backend/golang/wails/02-first-app' },
  { from: 'wails-tutorial-series/02-first-app/index', to: '/dev/backend/golang/wails/02-first-app' },

  // 12.4 /zh/ 语言版本路径残留（4 条，与已存在的非 zh 版本同源）
  { from: 'zh/golang/Go-Build-Remote-Storage-MCP-Server-Practice', to: '/ai/mcp-server-practice' },
  { from: 'zh/golang/Go-Build-Remote-Storage-MCP-Server-Practice/index', to: '/ai/mcp-server-practice' },
  { from: 'zh/golang/Cleaner-Go-Code-in-2025-Compact-Error-Handling', to: '/dev/backend/golang/2025年更清洁的Go代码：紧凑的错误管理' },
  { from: 'zh/golang/Cleaner-Go-Code-in-2025-Compact-Error-Handling/index', to: '/dev/backend/golang/2025年更清洁的Go代码：紧凑的错误管理' },
  { from: 'zh/php/ThinkPHP-20-Years-of-Chinese-Web-Development', to: '/dev/backend/php/ThinkPHP近20年-中国Web开发的时代印记' },
  { from: 'zh/php/ThinkPHP-20-Years-of-Chinese-Web-Development/index', to: '/dev/backend/php/ThinkPHP近20年-中国Web开发的时代印记' },
  { from: 'zh/python/Python-Faker-Common-Functions', to: '/dev/backend/python/Python-Faker库常用函数' },
  { from: 'zh/python/Python-Faker-Common-Functions/index', to: '/dev/backend/python/Python-Faker库常用函数' },

  // 12.5 目录级残留（1 条）
  { from: 'zh/database', to: '/dev/system/database' },

  // 13. 2026-12-03 对照 GSC「备用网页」147 条清单实测补漏
  //     清单里 114 条 ?tag= 参数页已由 robots 拦截、20 条 /index 变体 canonical 已归并目录，
  //     无需改动；本节只补仍返回 404 的旧路径（git 全历史确认同源迁移，非虚构主题）。
  // 13.1 wails 中文旧 slug → 现存英文 slug（两篇）
  { from: 'dev/backend/golang/提升Wails应用性能：探索Go-Cache的高效内存缓存方案', to: '/dev/backend/golang/Wails-Go-Cache-Performance' },
  { from: 'dev/backend/golang/基于wails和Tailwindcss的应用开发', to: '/dev/backend/golang/Wails-Tailwind-Development' },
  // 13.2 wails-tutorial-series 旧目录（/zh/ 前缀、/dev/backend/ 前缀变体）
  { from: 'zh/wails-tutorial-series/02-first-app', to: '/dev/backend/golang/wails/02-first-app' },
  { from: 'zh/wails-tutorial-series/02-first-app/index', to: '/dev/backend/golang/wails/02-first-app' },
  { from: 'zh/wails-tutorial-series', to: '/dev/backend/golang/wails/' },
  { from: 'zh/wails-tutorial-series/index', to: '/dev/backend/golang/wails/' },
  { from: 'dev/backend/wails-tutorial-series', to: '/dev/backend/golang/wails/' },
  { from: 'dev/backend/wails-tutorial-series/index', to: '/dev/backend/golang/wails/' },
  // 13.3 MCP Server VSCode 旧英文 slug → 现存中文文章（空格编码为 %20）
  { from: 'golang/Quick-Start-to-MCP-Server-Development-in-VSCode', to: '/dev/backend/golang/VS%20Code%20中%20MCP%20服务器的开发者快速入门' },
  // 13.4 旧单层目录 / 语言根目录残留
  { from: 'python', to: '/dev/backend/python' },
  { from: 'zh', to: '/' },

  // 14. 2026-12-03 对照 GSC「已抓取-尚未编入索引」517 条清单实测补漏
  //     清单内 86 条 ?tag= 参数页已由 robots 拦截；309 条本地真实文章中 251 篇厚文待 Google 重抓、
  //     30 篇薄内容已 noindex（快照未刷新）。本节只补仍返回 404、且本地确认存在同源新文的旧路径。
  //     每条均已 curl 复核：旧路径 404、目标新文 200；无同源新文的旧 slug（测试文、截断片段、
  //     K8s Operator / go-react-chat 等历史外链）保持 404，不做软跳转。
  // 14.1 wails 系列：旧中文/英文 slug → 现存 wails 新树（同一篇）
  { from: 'dev/backend/golang/wails/基于wails和Tailwindcss的应用开发', to: '/dev/backend/golang/Wails-Tailwind-Development' },
  { from: 'dev/backend/golang/wails/基于wails和Tailwindcss的应用开发/index', to: '/dev/backend/golang/Wails-Tailwind-Development' },
  { from: 'dev/backend/golang/使用-Go-systray-构建智能系统托盘应用-Wails-v2-集成实战', to: '/dev/backend/golang/wails/使用-Go-systray-构建智能系统托盘应用-Wails-v2-集成实战' },
  { from: 'dev/backend/golang/使用-Go-systray-构建智能系统托盘应用-Wails-v2-集成实战/index', to: '/dev/backend/golang/wails/使用-Go-systray-构建智能系统托盘应用-Wails-v2-集成实战' },
  { from: 'dev/backend/golang/基于Wails和Vue.js打造跨平台桌面应用', to: '/dev/backend/golang/Wails-Vue-Desktop-App' },
  { from: 'dev/backend/golang/基于Wails和Vue.js打造跨平台桌面应用/index', to: '/dev/backend/golang/Wails-Vue-Desktop-App' },
  { from: 'dev/backend/golang/基于Wails的Mac桌面应用开发', to: '/dev/backend/golang/wails/基于Wails的Mac桌面应用开发' },
  { from: 'dev/backend/golang/基于Wails的Mac桌面应用开发/index', to: '/dev/backend/golang/wails/基于Wails的Mac桌面应用开发' },
  { from: 'thinking/method/Fyne与Wails深度对比-选择最适合你的Go桌面应用框架', to: '/dev/backend/golang/wails/Fyne与Wails深度对比-选择最适合你的Go桌面应用框架' },
  { from: 'thinking/method/Fyne与Wails深度对比-选择最适合你的Go桌面应用框架/index', to: '/dev/backend/golang/wails/Fyne与Wails深度对比-选择最适合你的Go桌面应用框架' },
  // 14.2 wails-tutorial-series 旧目录的 02/03/04 章节 → wails 新树对应章节
  { from: 'dev/backend/wails-tutorial-series/02-first-app', to: '/dev/backend/golang/wails/02-first-app' },
  { from: 'dev/backend/wails-tutorial-series/02-first-app/index', to: '/dev/backend/golang/wails/02-first-app' },
  { from: 'dev/backend/wails-tutorial-series/03-core-concepts', to: '/dev/backend/golang/wails/03-core-concepts' },
  { from: 'dev/backend/wails-tutorial-series/03-core-concepts/index', to: '/dev/backend/golang/wails/03-core-concepts' },
  { from: 'dev/backend/wails-tutorial-series/04-frontend-development', to: '/dev/backend/golang/wails/04-frontend-development' },
  { from: 'dev/backend/wails-tutorial-series/04-frontend-development/index', to: '/dev/backend/golang/wails/04-frontend-development' },
  // 14.3 PHP 旧 slug → 新树 PHP 目录（同一篇）
  { from: 'php/PHP-8.5-NoDiscard-Attribute-Guide', to: '/dev/backend/php/PHP-8.5-NoDiscard-属性详解' },
  { from: 'php/PHP-8.5-NoDiscard-Attribute-Guide/index', to: '/dev/backend/php/PHP-8.5-NoDiscard-属性详解' },
  { from: 'dev/backend/php/Coze', to: '/dev/backend/php/Coze%20扩展包%20PHP%20版本' },
  { from: 'dev/backend/php/Coze/index', to: '/dev/backend/php/Coze%20扩展包%20PHP%20版本' },
  // 14.4 Python 旧 slug → 新树 Python / data/automation（同一篇）
  { from: 'dev/backend/python/FastAPI现代化Web开发', to: '/dev/backend/python/FastAPI现代化Web开发%20-%20异步开发、自动API文档生成' },
  { from: 'dev/backend/python/FastAPI现代化Web开发/index', to: '/dev/backend/python/FastAPI现代化Web开发%20-%20异步开发、自动API文档生成' },
  { from: 'dev/backend/python/Flask轻量级应用构建', to: '/dev/backend/python/Flask轻量级应用构建%20-%20扩展开发、蓝图设计' },
  { from: 'dev/backend/python/Flask轻量级应用构建/index', to: '/dev/backend/python/Flask轻量级应用构建%20-%20扩展开发、蓝图设计' },
  { from: 'python/Python-Faker-Common-Functions', to: '/dev/backend/python/Python-Faker库常用函数' },
  { from: 'python/Python-Faker-Common-Functions/index', to: '/dev/backend/python/Python-Faker库常用函数' },
  { from: 'python/Python-Coroutines', to: '/data/automation/Python协程' },
  { from: 'python/Python-Coroutines/index', to: '/data/automation/Python协程' },
  { from: 'python/Python协程', to: '/data/automation/Python协程' },
  { from: 'python/Python协程/index', to: '/data/automation/Python协程' },
  { from: 'python/Common-Encryption-Decryption-Algorithm-Feature-Collection', to: '/data/automation/爬虫常见的加密解密算法特征收集' },
  { from: 'python/Common-Encryption-Decryption-Algorithm-Feature-Collection/index', to: '/data/automation/爬虫常见的加密解密算法特征收集' },
  { from: 'python/Common-Encryption-Decryption-Algorithms-for-Crawlers', to: '/data/automation/爬虫常见的加密解密算法特征收集' },
  { from: 'python/Common-Encryption-Decryption-Algorithms-for-Crawlers/index', to: '/data/automation/爬虫常见的加密解密算法特征收集' },
  // 14.5 Go 安全库旧英文 slug → security/engineering（同一篇）
  { from: 'golang/Guide-to-Mainstream-Go-Security-Libraries', to: '/security/engineering/Go-Security-Libraries' },
  { from: 'golang/Guide-to-Mainstream-Go-Security-Libraries/index', to: '/security/engineering/Go-Security-Libraries' },
  // 14.6 旧 /zh/golang/、/zh/工具/ 中文 slug → 新树同名文章（同一篇）
  { from: 'zh/golang/golang提升效率的小工具', to: '/dev/backend/golang/golang提升效率的小工具' },
  { from: 'zh/golang/golang提升效率的小工具/index', to: '/dev/backend/golang/golang提升效率的小工具' },
  { from: 'zh/golang/加快开发速度的十大必备Go库', to: '/dev/backend/golang/加快开发速度的十大必备Go库' },
  { from: 'zh/golang/加快开发速度的十大必备Go库/index', to: '/dev/backend/golang/加快开发速度的十大必备Go库' },
  { from: 'zh/工具/PHPStorm快捷键', to: '/Tools/PHPStorm快捷键' },
  { from: 'zh/工具/PHPStorm快捷键/index', to: '/Tools/PHPStorm快捷键' },
  // 14.7 旧 /zh/python/ 目录前缀变体 → Python 新树
  { from: 'zh/python', to: '/dev/backend/python' },
  { from: 'zh/python/index', to: '/dev/backend/python' },

  // 15. 2026-12-10 新增：从 GSC 90 天页面报告（按展示排序前 80）实测出的 3 条
  //     "仍有曝光但线上 404" 的 URL。三条对应的真实文章都在线，属于路径迁移，
  //     符合"同源新文章补 301"的原则（不是为已下线文章做软跳转）。
  //     三者合计 287 次展示、平均排名 8.8~24.2，此前全部落在 404 页上白扔。
  //
  // 15.1 wails 教程系列段落页：旧前缀 dev/backend/wails-tutorial-series 已整体迁移到 golang 树下
  //      （旧规则只覆盖了根路径 wails-tutorial-series，漏了 dev/backend 这个变体）
  { from: 'dev/backend/wails-tutorial-series/01-installation', to: '/dev/backend/golang/wails/01-installation' },
  // 15.2 /zh/ 语言前缀变体：正文只存在于 dev/backend/golang 树下
  { from: 'zh/golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相', to: '/dev/backend/golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相' },
  { from: 'zh/golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相/index', to: '/dev/backend/golang/Stop-The-World-其实没停下-Go-GC-的微暂停真相' },
  // 15.3 GoNavi 评测：文章被移到了根目录 /wails-gonavi-practice，旧的深路径仍被 Google 记着
  { from: 'dev/backend/golang/wails/wails-gonavi-practice', to: '/wails-gonavi-practice' },

  // 16. 2026-12-14 新增：清理 /zh/ 语言前缀与旧顶层目录的残留变体
  //     依据：对 GSC「未找到(404)」79 条与「网页会自动重定向」31 条逐条 curl 实测
  //     （明细 reports/not-found-pages-clean-20261214.json / redirected-pages-clean-20261214.json）。
  //     实测发现：主路径已能命中占位页（200 + canonical 指向新文），只有 /zh/ 前缀
  //     和旧 .html 结尾的变体仍是 404——同一篇文章的路径变体，符合"同源补 301"原则。
  //     其余 50 余条 404 属已下线旧课程/垃圾爬虫路径，按纪律保留 404，不在此补跳转。
  //
  // 16.1 /zh/工具/Qwen 变体 → thinking/notes 真实文章（与 工具/Qwen 规则同一目标）
  { from: 'zh/工具/Qwen', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  { from: 'zh/工具/Qwen/index', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  // 16.2 /zh/工具 目录根 → Tools 目录首页
  { from: 'zh/工具', to: '/Tools/' },
  // 16.3 旧英文 MCP 教程 slug 的 /zh/ 变体（正文现存于中文 slug，见 13.3）
  { from: 'zh/golang/Quick-Start-to-MCP-Server-Development-in-VSCode', to: '/dev/backend/golang/VS%20Code%20中%20MCP%20服务器的开发者快速入门' },
  { from: 'zh/golang/Quick-Start-to-MCP-Server-Development-in-VSCode/index', to: '/dev/backend/golang/VS%20Code%20中%20MCP%20服务器的开发者快速入门' },
  // 16.4 早期博客遗留的 .html 结尾 slug → RAG 新文
  //      注意：生成器统一给 from 追加 ".html"，所以这里 from 不能再写 .html，
  //      否则会产出 xxx.html.html，GitHub Pages 不会把 /xxx.html 映射过去。
  { from: 'zh/golang/Golang实现RAG系统-从OpenAI到向量数据库', to: '/ai/rag-system-architecture' },
  // 16.5 旧 /PHP/ 顶层目录英文长 slug → 现存 PHP Function Calling 文章
  { from: 'PHP/Making-Local-LLMs-Support-Function-Calling-Like-OpenAI-PHP-Async-Implementation', to: '/dev/backend/php/让%20Qwen3%20和%20Deepseek%20懂%20Function%20Calling-PHP篇-opt' },

  // 17. 2026-12-30 新增：GSC「未找到(404)」92 条逐条实测后的剩余同源变体
  //     全量清单抓取日期 2026-07-18 ~ 2026-12-25，其中 12 月仍在被抓的 10 条逐条 curl 实测：
  //       已 200/301 的 4 条（/zh/php/ThinkPHP…、/zh/wails-tutorial-series、/zh/python、/python）不动；
  //       站外垃圾探测 2 条（nav.friday-go.icu/uimzf-etai、/3nF/27yVr/fms.yuz.ve）
  //       与从未存在的路径 4 条（/security/dev/、/golang/mastering-go-testing-advanced-techniques、
  //       /dev/backend/golang/Wails-Mac-Development、/dev/backend/test/测试文章…）按纪律保持 404。
  //     剩余 6 条属"同一篇文章换了路径"，补 301 占位页（生成器会自动同时产出 X.html 与 /X 两种命中）。
  //
  // 17.1 /zh/ 语言前缀的静态页 → 根目录同名静态页（站点已不再有 /zh/ 树）
  { from: 'zh/about', to: '/about' },
  { from: 'zh/privacy-policy', to: '/privacy-policy' },
  // 17.2 /zh/工具 Qwen 长名变体（16.1 只覆盖了被截断的 'zh/工具/Qwen'）
  { from: 'zh/工具/Qwen Code 30个使用小技巧', to: '/thinking/notes/Qwen%20Code%2030个使用小技巧' },
  // 17.3 /zh/golang 中文 slug → 新树同源文章
  { from: 'zh/golang/Golang中国地址生成扩展包', to: '/dev/backend/golang/Golang中国地址生成扩展包' },
  { from: 'zh/golang/深入理解 Go Channel：批量读取与实际应用', to: '/dev/backend/golang/Go-Channel-Batch-Read' },
  // 17.4 旧 /security/ 数据库目录 → 新树 dev/system/database（同一篇）
  { from: 'security/system/database/PostgreSQL-Security-Best-Practices-2025', to: '/dev/system/database/PostgreSQL-Security-Best-Practices-2025' },
]

/**
 * 从 dist 里读目标页的 <title> 与 <meta name="description">，供软跳转占位页复用。
 *
 * 背景：占位页原先的标题固定写成「重定向到 /xxx」，线上长这样：
 *   <title>重定向到 /dev/backend/php/ThinkPHP近20年-中国Web开发的时代印记
 * GSC 会把它当成正常页面收录并在 SERP 展示这个残标题，且没有摘要。
 * 实测 /php/ThinkPHP-20-Years-of-Chinese-Web-Development 28 天拿到 405 次曝光、
 * 0 次点击——曝光全浪费在这个「重定向到 ...」的标题上。
 * 这不是排名问题，是文案问题：只要占位页用回目标文章的真实标题和摘要就能改善点击。
 *
 * 目标页可能是两种形态：文章页 dist/a/b.html，目录页 dist/a/b/index.html。
 * 找不到（目标不存在或是首页）就返回 null，调用方回落到旧文案。
 */
function readTargetMeta(toPath) {
  // 规则里的 to 是 URL 形态，空格会写成 %20（如 /Tools/Git%20基本操作）；
  // 文件系统里是解码后的真实文件名，所以解析磁盘路径前必须先 decodeURIComponent。
  let rel = toPath.replace(/^\//, '').replace(/\/$/, '')
  try {
    rel = decodeURIComponent(rel)
  } catch {
    // 非法百分号编码，保持原样继续尝试
  }
  const candidates = rel
    ? [
        join(distPath, rel + '.html'),
        join(distPath, rel, 'index.html'),
      ]
    : [join(distPath, 'index.html')]

  for (const file of candidates) {
    if (!existsSync(file)) continue
    let html = ''
    try {
      html = readFileSync(file, 'utf-8')
    } catch {
      continue
    }

    // 标题：去掉 VitePress 自动追加的站点后缀，避免占位页标题过长被截断
    const rawTitle = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ''
    const title = rawTitle
      .replace(/\s*\|\s*PFinalClub\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim()

    // 摘要：属性顺序在不同版本里可能不同，两种写法都试
    const desc =
      (html.match(/<meta\s+name="description"\s+content="([^"]*)"/) || [])[1] ||
      (html.match(/<meta\s+content="([^"]*)"\s+name="description"/) || [])[1] ||
      ''

    if (title) return { title, description: desc.trim() }
  }
  return null
}

function createRedirect(fromPath, toPath) {
  // 支持两种形式：
  // 1. fromPath 是目录名（如 'wails-tutorial-series'）→ 生成 dist/wails-tutorial-series/index.html
  // 2. fromPath 是文件名（如 'wails-tutorial-series/index'）→ 生成 dist/wails-tutorial-series/index.html
  const redirectFile = join(distPath, fromPath + '.html')
  const redirectDir = dirname(redirectFile)

  // 如果 fromPath 是纯目录（无 / 分隔），则用 index.html
  const finalFile = fromPath.includes('/')
    ? redirectFile
    : join(distPath, fromPath, 'index.html')
  const finalDir = dirname(finalFile)

  // 创建目录
  if (!existsSync(finalDir)) {
    mkdirSync(finalDir, { recursive: true })
  }

  // 生成重定向 HTML（使用绝对路径，避免相对路径计算错误）
  //
  // ⚠️ 2026-09-10 关键修复：不能加 <meta name="robots" content="noindex">
  // 原因：Google 官方规则中 noindex 优先级高于 meta refresh 重定向——
  //   1) GSC 会报「被 noindex 标记排除」，产生大量无效警告
  //   2) noindex 会阻止 Google 跟随 meta refresh，重定向信号与 canonical 全部失效
  //   3) 旧 URL 永远无法通过重定向传递权重
  // 正确做法：只保留 meta refresh + canonical，Google 会跟随并把它当作重定向处理。
  //
  // 2026-12-10：标题与摘要复用目标文章的真实文案（见 readTargetMeta）。
  // 仍不加 noindex，上面 2026-09-10 的结论不变。
  const target = readTargetMeta(toPath)
  const pageTitle = target?.title || `重定向到 ${toPath}`
  const pageDescBlock = target?.description
    ? `\n  <meta name="description" content="${target.description}">`
    : ''

  const redirectHTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">${pageDescBlock}
  <meta http-equiv="refresh" content="0; url=${toPath}">
  <link rel="canonical" href="${SITE_HOST}${toPath}">
  <title>${pageTitle}</title>
</head>
<body>
  <script>window.location.replace("${toPath}");</script>
  <p>正在重定向到 <a href="${toPath}">${toPath}</a>...</p>
</body>
</html>`

  writeFileSync(finalFile, redirectHTML, 'utf-8')
  console.log(`✅ Created redirect: /${fromPath} -> ${toPath}`)
}

console.log('🔄 Creating clean URL redirects...')

let success = 0
let failed = 0
for (const { from, to } of redirectPages) {
  try {
    createRedirect(from, to)
    success++
  } catch (error) {
    console.error(`❌ Failed to create redirect for ${from}:`, error.message)
    failed++
  }
}

console.log(`\n📊 Summary: ${success} created, ${failed} failed (total ${redirectPages.length} rules)`)
console.log('✅ Clean URL redirects created successfully!')
