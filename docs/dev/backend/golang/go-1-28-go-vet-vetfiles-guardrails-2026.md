---
title: "Go 1.28 go.vet 实战：让包自己发布 go test 静态检查"
date: 2026-12-22 07:30:00
author: PFinal南丞
tags:
  - golang
  - goanalysis
  - static-analysis
  - vet
  - ci
keywords:
  - Go 1.28
  - go.vet
  - GOEXPERIMENT=vetfiles
  - go test 静态检查
  - analysis.Analyzer
  - go/analysis
  - go vet
  - golangci-lint
  - CI 护栏
  - 静态分析
category: dev/backend/golang
description: "Go 1.28 RC 带出 GOEXPERIMENT=vetfiles：包作者用 go.vet 声明 analyzer，go test 自动在自身与 importers 上执行，诊断带出处行号。本文手写两条规则、验证跨模块传播与 disable 语义，在 300 包语料实测冷热开销，并列出五个坑。"
---

Go 1.28 的 RC 在 12 月 17 日挂上 dl.google.com，草稿版 release notes 里塞了不少东西。12-16 我把五个大方向抄过一遍（[Go 1.28 全景](/dev/backend/golang/go-1-28-overview-2026)），12-19 又单独钻了 `sync.Counter`（[分片计数器实测](/dev/backend/golang/go-1-28-sync-counter-sharded-metrics-benchmark-2026)）。这两篇都没碰 `GOEXPERIMENT=vetfiles`——因为它在 notes 里只占一个小节，看起来像"给 lint 换个壳"。

真跑起来不是这么回事。这是 Go 第一次允许**一个包把自己的静态检查发出去，然后强制所有使用它的项目在 `go test` 里执行**。意思是：你写了个库，客户调你的 API 调错了，不用等他装 golangci-lint、不用等他读 README，`go test` 直接在他仓库里报错，还附上你 `go.vet` 的行号。

这篇把机制拆开，手写两条规则，量出开销，最后把我在 rc1 上撞到的五个坑列清楚。

## 一、背景：为什么规则从代码变成了数据

旧路子是这样的：想加自定义检查，你得自己 build 一个 `unitchecker` 二进制，然后在 CI 里配 `go vet -vettool=...`。麻烦，所以绝大多数项目干脆不写。更关键的是——**你没法把规则推给别人**。你只能在文档里写"请不要这样调用我的 API"，然后祈祷。

设计文档（proposal 859301）说得很直白：之前有个"sidecar"方案想把动态加载的 analyzer 塞进 `go vet`、`go fix`、`gopls`，但这些命令可能在不可信代码上运行，得做沙箱，而 Go 团队对各平台的沙箱没信心。所以最后收窄到唯一一个"启动即代表信任"的命令：`go test`。它本来就要编译并执行被测代码，早就在跑一小撮 vet 检查，把集合扩展一下不引入新的信任边界。

顺带一个信号：**标准库自己也改成这套了**。1.28rc1 的 `GOROOT/src` 里躺着四个 `go.vet` 文件：

| 文件 | 声明 | 效果 |
|---|---|---|
| `src/go.vet` | `enable global ...vet.Suite[bools,buildtag,directive,ifaceassert,nilfunc,stdversion,stringintconv,tests]` | 所有包的默认检查（就是以前硬编码的那份） |
| `src/fmt/go.vet` | `enable importers ...vet.Suite[printf]` | import 了 fmt 的包查格式化串 |
| `src/errors/go.vet` | `enable importers ...vet.Suite[errorsas]` | import 了 errors 的包查 `errors.As` 用法 |
| `src/sync/atomic/go.vet` | `enable importers ...vet.Suite[atomic]` | import 了 sync/atomic 的包查原子操作误用 |

`printf`、`errorsas`、`atomic` 这三条以前是写死在 `cmd/vet` 里的隐式行为，现在成了数据。`go test -debug-vetconfig` 能把它全打出来：

```text
vet config: 12 analyzers enabled by 5 declarations:
  ../go128/go/src/errors/go.vet:6:1: ...vet.Suite[errorsas] for importers(errors)
  ../go128/go/src/fmt/go.vet:7:1: ...vet.Suite[printf] for importers(fmt)
  ../go128/go/src/go.vet:9:1: ...vet.Suite[bools,buildtag,directive,...] for all packages
  ../go128/go/src/sync/atomic/go.vet:6:1: ...vet.Suite[atomic] for importers(sync/atomic)
  go.vet:2:1: example.com/db/internal/check.SQLQuery for importers(example.com/db)
```

最后一行是我自己写的规则。也就是说，第三方包的 `go.vet` 和标准库的 `go.vet` 在同一个列表里、同一种语法、同一套优先级。没有"官方规则"和"用户规则"的区别。

## 二、语法：两个动词、四个作用域、三种引用

一个 `go.vet` 文件就是一堆声明，语法**直接复用 go.mod 的解析器**（`golang.org/x/mod/modfile`），所以写起来眼熟：

```text
VERB  SCOPE  REFERENCE
```

作用域只有四种，而且只认下面这四个字面量，`./dir/...` 这种是不合法的：

| 作用域 | 覆盖范围 | 典型用途 |
|---|---|---|
| `.` | 本目录那一个包 | 单包特例 |
| `./...` | 本目录树下、同一个模块内的所有包 | 内部"家规" |
| `importers` | 递归 import 了本目录这个包的所有包（不含自己），可跨模块 | 对使用方立规矩；**只能用在 enable** |
| `global` | 所有包；**只有 `GOROOT/src/go.vet` 能用** | 语言层面的默认检查 |

引用部分有三种写法，对应 analyzer 是单个还是 suite：

```text
pkgpath.Var          // 一个 *analysis.Analyzer
pkgpath.Var[*]       // 整个 suite（[]*analysis.Analyzer）
pkgpath.Var[A,B]     // suite 里按 Analyzer.Name 挑几个成员
```

用错括号会直接报在声明处，而且报错信息挺客气：

```text
app/go.vet:1:1: enable example.com/db/internal/check.SQLQuery[*]:
  example.com/db/internal/check.SQLQuery is an analyzer, not a suite (remove the brackets)
```

还有一个前提容易漏：`pkgpath` 必须是**完整的 import path**，不是相对模块的路径。我第一版语料里把 `example.com/corpus/check` 写成 `example.com/check`，报错长这样——它会真的去 `https://example.com/check?go-get=1` 请求一遍：

```text
# analysis references
go.vet:1:1: enable example.com/check.Housekeeping[*]: cannot load package example.com/check:
  package analysistool: cannot find module providing package example.com/check: ... 404 Not Found
```

设计文档说 `go.vet` 按外层 `go.mod` 的 `go` 指令解释，为的是将来能改语法。我试了把 `go 1.28` 降到 `go 1.27`，rc1 照样执行、不报版本错误——版本门槛在文档里有、在实现里还没落地。

## 三、动手：给 example.com/db 写两条规则

造的库很土：一个 `Query(string)`，一个 `InsertRow(any)`。规则两条——`Query` 的参数必须是常量（防拼接注入），外加一条内部家规：源码里不许留 TODO。

先说一个省事的地方：**analyzer 用标准库的 `go/analysis`，不用 `golang.org/x/tools/go/analysis`**。1.28 把这套 API 搬进了 std，用来解决 GOROOT vendored 副本类型不兼容的问题（issue 82465）。所以实验工程零外部依赖，`go.mod` 只有三行：

```go
module example.com/db

go 1.28
```

analyzer 本身跟熟悉的写法一样，`Run` 拿 `*analysis.Pass`，用 `pass.TypesInfo` 判类型、`pass.Reportf` 报诊断：

```go
package check

import (
	"go/analysis"
	"go/ast"
	"go/types"
	"strings"
)

// 内部家规：一个 suite
var Todo = &analysis.Analyzer{
	Name: "todo",
	Doc:  "flag TODO comments",
	Run: func(pass *analysis.Pass) (any, error) {
		for _, f := range pass.Files {
			for _, cg := range f.Comments {
				for _, c := range cg.List {
					if strings.HasPrefix(c.Text, "// TODO") {
						pass.Reportf(c.Pos(), "TODO comment left behind")
					}
				}
			}
		}
		return nil, nil
	},
}
var Housekeeping = []*analysis.Analyzer{Todo}

// 对使用方立规矩：查 example.com/db.Query 的入参
var SQLQuery = &analysis.Analyzer{
	Name: "sqlquery",
	Doc:  "check that db.Query receives a constant string",
	Run: func(pass *analysis.Pass) (any, error) {
		for _, f := range pass.Files {
			ast.Inspect(f, func(n ast.Node) bool {
				call, ok := n.(*ast.CallExpr)
				if !ok || len(call.Args) != 1 {
					return true
				}
				sel, ok := call.Fun.(*ast.SelectorExpr)
				if !ok {
					return true
				}
				obj, ok := pass.TypesInfo.Uses[sel.Sel].(*types.Func)
				if !ok || obj.Pkg() == nil || obj.Pkg().Path() != "example.com/db" || obj.Name() != "Query" {
					return true
				}
				if tv, ok := pass.TypesInfo.Types[call.Args[0]]; !ok || tv.Value == nil {
					pass.Reportf(call.Args[0].Pos(), "insecure SQL query: %s", types.ExprString(call.Args[0]))
				}
				return true
			})
		}
		return nil, nil
	},
}
```

规则文件只有两行。注意第一行是 `./...`（自己家），第二行是 `importers`（客户家）：

```text
// Analyzers for the database.
enable ./... example.com/db/internal/check.Housekeeping[*]
enable importers example.com/db/internal/check.SQLQuery
```

再写一个"客户"包，故意犯两次错：

```go
package app

import (
	"fmt"
	"os"

	"example.com/db"
)

func F() {
	q := fmt.Sprintf("select * from t where id = %s", os.Getenv("ID"))
	_, _ = db.Query(q)          // 违规：非常量
	_, _ = db.Query("select 1") // 合规
	// TODO: remove me
}
```

跑 `GOEXPERIMENT=vetfiles go test ./...`，输出如下（原样抄的）：

```text
?   	example.com/db	[no test files]
# example.com/db/app
app/app.go:14:2: TODO comment left behind
go.vet:2:1: 	from analyzer "todo" (example.com/db/internal/check.Housekeeping[todo]), enabled here
app/app.go:12:18: insecure SQL query: q
go.vet:3:1: 	from analyzer "sqlquery" (example.com/db/internal/check.SQLQuery), enabled here
FAIL	example.com/db/app [build failed]
```

两个细节值得记：诊断后面那行 `from analyzer ... enabled here` 指回 `go.vet` 的具体行，等于把"谁定的规矩"钉在输出里；结尾是 `[build failed]` 而不是设计文档里写的 `[analysis failed]`——rc1 的措辞还没对齐。

## 四、disable：谁的规则谁说了算

规则能推出去，就一定能被关掉，否则生态会造反。disable 的语义三层，我都试了：

| 场景 | 写法 | 实测结果 |
|---|---|---|
| 客户不想要供应商的 `importers` 规则 | `disable . "sqlquery"` | 生效，诊断消失，只留自己的家规 |
| 维护者屏蔽 suite 里某个成员 | `disable ./... example.com/db/internal/check.Housekeeping[todo]` | 生效，只留 `sqlquery` |
| 拼错一个不存在的名字 | `disable . "nosuchanalyzer"` | **静默通过，不报错** |
| disable 里写 `importers` 作用域 | `disable importers ...` | 报错：`disable does not accept scope "importers" (want . or ./...)` |
| 用 `./dir/...` 这种写法 | `enable ./app/... ...` | 报错：`invalid scope "./app/..." in enable declaration` |

第三条是坑：`disable` 拼错等于没关，而 `go test` 不会提醒你。设计文档说"一个删不掉任何东西的 disable 不算错误"，理由是要证明 `./...` 真的没效果得扫整棵子树——代价太大。可以理解，但实际后果是**拼错的分析器名会长期静默失效**，而你可能以为已经关掉了。

第四条也有信息量：`importers` 只允许出现在 `enable`。换成产品语言——供应商有能力把规则推给客户，客户有能力在自己模块里关掉，但**客户不能反过来宣布"全生态都别跑这条"**。否定不下推，这是有意设计的。

另外注意 disable 是两级生效的：对"整个变量"的禁用（`Var` 或 `Var[*]`）在静态阶段就按文本砍掉，连链接都不链；对 suite 成员的禁用要等工具 build 出来、查到成员清单后按值匹配。前者是给"分析器彻底编不过"留的逃生口。

## 五、跨模块：规则真能推到客户仓库里

在另一个模块里验证，`replace` 指回本地库，客户代码里 `db.Query(fmt.Sprintf(...))`：

```go
module example.com/client

go 1.28

require example.com/db v1.2.0

replace example.com/db => /home/user/govet-lab
```

`go test ./...` 输出：

```text
# example.com/client
./main.go:11:18: insecure SQL query: fmt.Sprintf("delete from t where id=%s", os.Getenv("ID"))
../govet-lab/go.vet:2:1: 	from analyzer "sqlquery", enabled here
FAIL	example.com/client [build failed]
```

注意出处那行变成了 `../govet-lab/go.vet:2:1`——供应商仓库里的文件，客户只 `require` 了一个版本号，却拿到了带行号的规则说明。客户在自己 `go.vet` 里写 `disable . "sqlquery"` 之后，输出干净退出。

这是本次变化里最有分量的部分：**API 供应商第一次能在编译期强制客户"照规矩调用"**，跟 `fmt` 对 `printf` 做的事一样，只是不再需要 Go 团队审核。设计文档的说法是"让静态分析民主化"。

代价也要说清楚：`go.vet` 里的引用会被当成一等依赖，`go mod tidy` 会把 analyzer 包加进 `go.mod`；而这些 analyzer **在构建期无沙箱、全权限执行**。也就是说，你 `require` 了一个库，它的 `go.vet` 就等于要求在你的 CI 里跑它写的代码。信任模型从"我审我的代码"变成"我审我依赖的代码"，锁 `go.sum`、审依赖这件事变得比以前更值钱。

## 六、实测：冷热两本账

造了 300 个包的语料（901 个 `.go`、4.8MB、每文件 6 个函数），机器是 2 核 4GB 的云主机，Go 1.28rc1。三种配置，冷缓存（`go clean -cache` 后）各跑一次，热缓存各跑三次取中位：

| 配置 | 冷缓存 | 热缓存（中位） |
|---|---|---|
| 不用实验开关（旧 `cmd/vet` 路径） | 51.9s | 23.0s |
| `GOEXPERIMENT=vetfiles` | 74.2s | 9.9s |
| `GOEXPERIMENT=vetfiles -vet=off` | 60.8s | 7.5s |

冷启动更贵（+22.3s，约 43%），因为要现场合成并 build 一个分析工具，再对所有包做一遍全量分析、把结果写进缓存。但热缓存下反而**比旧路径快一倍多**：旧路径每个包都要起 `cmd/vet` 做一遍自己的类型检查，新路径把类型信息与"每个 (包, analyzer) 的 pass 结果"分开缓存，工具每次重建也不影响命中。

用 `-a -debug-vetprofile` 把 300 包的时间拆开，得到：

```text
by phase: other 2.92s; typecheck 2.15s; run 740ms; parse 710ms; write 240ms; export 140ms; facts 100ms;
facts: 38 exported (22 own, 16 re-exported), 529B written; 968 decoded (24 discarded), 10.9kB read

top analyzers by CPU:
  inspect     350ms
  printf      350ms  (facts 80ms)
  emptybody    50ms
```

三条读法：

1. **分析本身很便宜**。`run` 阶段 740ms，占不到整轮 70s 的 1.1%；真正贵的是编译（`other` 2.92s 加上 8 路并行的编译墙钟）。所以"加检查会不会拖慢测试"这个问题，答案取决于你有没有触发重新 typecheck。
2. **标准库规则比自己的规则贵**。`printf` 花了 350ms CPU、其中 80ms 在 facts 上，因为 319 个包都 import 了 `fmt`，`importers` 声明把它们全卷进来。我自己的 `emptybody` 只有 50ms。这也解释了为什么 `./...` 家规要克制——它们会平等地跑在几百个包上。
3. **facts 是增量分析的本钱**。968 次 decode、10.9kB 读入、24 条被丢弃。第二次跑同一套代码，profile 直接说 `cached: 60 packages not analyzed`——分析结果按 pass 粒度复用了，工具重建也不失效。

还有一个行为顺带验证了：分析失败时测试根本不跑。我在 300 个包里塞了一条 TODO，再给某个包加一个"被执行就写 `/tmp/marker-written`"的测试：

```text
violation wall 10220ms rc=1
p000/f0.go:47:1: TODO comment
go.vet:1:1: 	from analyzer "todo" (...Housekeeping[todo]), enabled here
FAIL	example.com/corpus/p000 [build failed]
NO_MARKER(测试没跑)
```

干净语料（带那个测试）是 12.9s，加了违规变 10.2s——提前中止省下了后面的编译与执行。

## 七、五个坑，按踩到的顺序

1. **没有 `GOEXPERIMENT=vetfiles` 时，`go.vet` 被静默忽略**。不警告、不提示、退出码 0。我在干净的 govet-lab 里跑 `go test ./...` 得到三个 `ok`，一度以为规则没写对。CI 里最危险的就是这个：本地你设了环境变量，流水线没设，护栏整体消失且无痕迹。

2. **`-vet=name` 不覆盖 `go.vet` 的 disable，反而报错**。设计文档写的是"命令行是更具体的要求，即使 `go.vet` 禁用了也照跑"，但 rc1 的实际行为是：

```text
$ GOEXPERIMENT=vetfiles go test -vet=sqlquery ./app
-vet: not the name of any enabled analyzer: sqlquery
FAIL	example.com/db/app [build failed]
```

想临时启用被禁用的检查，目前只能改 `go.vet` 或先把 disable 删掉。

3. **符号写错时的报错不指向 `go.vet`**。把引用改成不存在的 `...check.Nope`，得到的是合成工具的编译错误：

```text
# analysistool
/home/user/govet-lab/app/go.vet:1: undefined: a0.Nope
```

路径有了、行号有了，但那是"工具编不过"，不是"你的声明有问题"。设计文档里承诺的"bisect 找出肇事声明并报具体错误"在 rc1 上还没落地。库里改名、删 analyzer 时，用户会看到一堆看不懂的 `a0.` 前缀。

4. **`go test -c` 不跑分析**。这是明确的行为变更（以前 `-c` 会跑 `cmd/vet` 那一套）。如果你的流水线用 `go test -c` 只验证"能编译"，那么规则一条都不会执行。要拿诊断必须真的 `go test`。

5. **作用域与引用都有硬约束**，写错不给"差不多就行"的余地：`importers` 只能 enable、`./dir/...` 非法、`global` 只有 GOROOT 能用、analyzer 加 `[*]` 会报 `remove the brackets`。

## 八、现在要不要用

分场景，别一刀切：

- **内部家规（`./...`）**：可以现在试。收益是"规则跟着代码走"，新人 clone 下来 `go test` 就受约束，不用装 golangci-lint、不用配 pre-commit。代价是冷启动那 40% 的额外时间，和你得接受 `GOEXPERIMENT` 这个名字还会变（正式版 2027 年 2 月，语法定稿在 1.29）。
- **对客户强制（`importers`）**：现在别当契约用。依赖方只要不设环境变量，你的规则就是空气；`-vet` 覆盖还有 bug；报错定位还粗糙。等 1.29 定稿、等 `go vet` 是否也跟进（设计文档明确说 `go vet`/`go fix`/`gopls` 不在本次范围）。
- **替代关系**：它不是 golangci-lint 的对手。lint 管风格与跨文件规则、能配无数开关；`go.vet` 管的是"调用我的 API 时不许这么写"这种一次性、必须生效、跟着版本走的不变量。两者不冲突，但别指望用 `go.vet` 替掉 lint 全家桶。

一句话总结：这是 Go 把"API 使用契约"从文档搬进工具链的第一步，机制清晰、成本可测、实现还毛糙。想提前吃到红利，先在自家模块上跑通 `./...`，把 `GOEXPERIMENT` 钉在 CI 的环境变量里——顺带立一条你自己的家规：**谁的流水线没设这个变量，谁就在裸奔**。

## 参考资料

- Go 1.28 Release Notes（草稿）：<https://go.dev/doc/go1.28>
- 设计文档 Proposal 82464《Running workspace-defined vet checks in go test》：<https://go.googlesource.com/proposal/+/refs/changes/01/859301/6/design/82464-go-test-analyzers.md>
- Issue 82464 讨论：<https://go.dev/issue/82464>
- Proposal 82465（`go/analysis` 进入标准库）：<https://go.dev/issue/82465>
- 标准库自带规则：`GOROOT/src/go.vet`、`src/fmt/go.vet`、`src/errors/go.vet`、`src/sync/atomic/go.vet`（go1.28rc1）
- 站内：<https://friday-go.icu/dev/backend/golang/go-1-28-overview-2026>、<https://friday-go.icu/dev/backend/golang/go-1-28-sync-counter-sharded-metrics-benchmark-2026>
- Golang 专题索引：<https://friday-go.icu/dev/backend/golang>
