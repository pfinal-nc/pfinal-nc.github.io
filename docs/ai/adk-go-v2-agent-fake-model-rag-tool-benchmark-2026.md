---
title: "ADK Go v2 实战：用假模型跑 agent 循环，RAG 工具与依赖代价实测"
date: 2026-12-08 07:00:00
author: PFinal南丞
tags: [golang, ai, agent, adk, rag]
description: "Google 官方 ADK Go v2 实测：不花 API 额度，用脚本化假模型在 CI 里跑通完整 agent 循环，把 RAG 向量检索挂成工具，并量出延迟、并发与依赖体积的真实代价——566 个链接包、28.8MB 二进制、冷构建 112 秒，附踩坑清单。"
keywords:
  - ADK Go
  - Google ADK
  - Go Agent
  - agent 单元测试
  - 假模型
  - RAG in Golang
  - 向量检索
  - functiontool
  - MCP toolset
  - Go AI 框架
---

Go 做 AI Agent 这件事，过去一年半一直是「社区库各显神通」的状态：有人自己写 for 循环包 SDK，有人拿 GLM 的 Go SDK 拼，也有人干脆把 Python 服务当黑盒 RPC 调。Google 的 ADK for Go 是第一个我自己在项目里敢直接引的官方选项——它把 agent、tool、runner、session 这些概念和 Python 版对齐，代码风格又是能编译期检查的 Go。

但官方文档只讲「怎么跑起来」，不讲「跑起来之后你付出什么」。这篇按我自己踩的顺序写：先讲清骨架，再用一个**不花钱、不联网、可进 CI** 的假模型跑通完整 agent 循环，把 RAG 检索挂成工具，最后把所有能量化的数字摊开——体积、包数、冷构建、invocation 延迟、并发。

## 一、v2 到底变了什么，门槛在哪

ADK Go 的 2.0.0 在 2026-06-30 打了 GA 标签，模块路径从 `google.golang.org/adk` 变成 `google.golang.org/adk/v2`，最新版本 v2.9.0 发布于 2026-12-01。这个 `/v2` 不是摆设，等于所有旧 import 全部失效，`go get` 会拿到两套互不兼容的 API。

第二个门槛更硬：`go.mod` 里写死 `go 1.26.10`。我在 1.23 的机器上 `go get` 直接被拒，靠 `GOTOOLCHAIN=auto` 自动下载 1.26.11 才过。如果你的 CI 镜像还停留在 1.22/1.23，这一步就会卡住——不是「建议升级」，是「不升就编译不过」。

把 package 全部列出来，能看出这套框架的野心远超「工具调用循环」：`workflow`（图执行引擎）、`workflowagents/{loop,parallel,sequential}`、`session/compaction`（上下文压缩）、`tool/toolconfirmation`（人机确认）、`tool/skilltoolset`（技能注册）、`exp/fallbackmodel`（主模型失败自动切备用）、`exp/toolcallintegrity`（工具调用完整性校验）、`server/adka2a`（把 agent 用 A2A 暴露出去）。

## 二、骨架只有三层，但要分清楚

读源码前先把三个概念钉死，后面写代码就不会乱：

| 包 | 职责 | 你实际会碰到的 |
|---|---|---|
| `agent` | 定义 `Agent` 接口（Name/Description/Run/SubAgents） | 只在写自定义 agent 时实现 |
| `agent/llmagent` | 把模型 + 工具 + 指令装配成一个 LLM agent | 90% 场景都从这里 `New` |
| `tool/functiontool` | 泛型包装普通 Go 函数，自动推导 JSON Schema | 写业务工具 |
| `tool/mcptoolset` | 把远端 MCP server 的工具变成 agent 可调用的 toolset | 接现成 MCP 生态 |
| `runner` | 管 session / artifact / memory，对外输出事件流 | 每次对话入口 |
| `session` | 事件存储与状态 | 生产要换成落库实现 |
| `model` | `LLM` 接口 + 模型注册表 | 换模型、写假模型 |

先区分两个词，不然日志会看晕。一次 `Run` 叫一次 **invocation**，它是「用户一句话进来」到「agent 不再调工具」的完整过程；过程中产生的每一条 `session.Event` 是**事件**。上面的 demo 一次 invocation 产出 5 个事件（用户消息、两次 functionCall、两次 functionResponse、然后文本），但只有 3 次模型调用。生产上做成本核算要按「模型调用次数」，做审计要按「事件序列」，做限流要按「invocation」——三个口径混用，账单和监控一定对不上。

值得单独说的是两个签名。`agent.Run` 返回 `iter.Seq2[*session.Event, error]`，是 Go 1.23 引入的迭代器；`model.LLM` 只有三个方法 `Name()`、`Capabilities()`、`GenerateContent(ctx, req, stream)`，最后那个同样返回 `iter.Seq2[*model.LLMResponse, error]`。这两个签名决定了：**agent 的执行是拉取式的**，你不 `range` 它就不跑；也决定了写一个假模型极其便宜——只要你能吐出 `LLMResponse`。

这正是测试的切入点。

## 三、可运行的最小 agent：不花一分钱额度

先写假模型。它不联网、不需要 key，按调用次数轮流出脚本：第一轮要求调用 `add`，第二轮要求调用 MCP 工具，第三轮直接给答案。

```go
// fakemodel.go
type scriptedLLM struct{ calls atomic.Int64 }

func (m *scriptedLLM) Name() string { return "scripted" }

func (m *scriptedLLM) Capabilities() model.Capabilities {
	return model.Capabilities{AcceptsOutputSchemaAndTools: true}
}

func (m *scriptedLLM) GenerateContent(ctx context.Context, req *model.LLMRequest, stream bool) iter.Seq2[*model.LLMResponse, error] {
	n := m.calls.Add(1)
	return func(yield func(*model.LLMResponse, error) bool) {
		var parts []*genai.Part
		switch n {
		case 1:
			parts = []*genai.Part{{FunctionCall: &genai.FunctionCall{
				Name: "add", Args: map[string]any{"A": 17, "B": 25}}}}
		case 2:
			parts = []*genai.Part{{FunctionCall: &genai.FunctionCall{
				Name: "sysinfo", Args: map[string]any{}}}}
		default:
			parts = []*genai.Part{{Text: "17+25=42，环境已确认。"}}
		}
		yield(&model.LLMResponse{
			Content:      &genai.Content{Role: "model", Parts: parts},
			TurnComplete: true,
		}, nil)
	}
}
```

注意 `Capabilities{AcceptsOutputSchemaAndTools: true}` 这一行不是可有可无的装饰。当模型声明「我不能同时吃 schema 和 tools」时，ADK 会偷偷塞一个合成工具 `set_model_response` 来绕开限制——如果你在测事件序列，这个合成工具会多出一条你没想到的事件。

装配部分，一个普通函数工具 + 一个进程内 MCP server：

```go
addTool, _ := functiontool.New[addArgs, addOut](functiontool.Config{
	Name: "add", Description: "两个整数相加",
}, func(ctx agent.Context, in addArgs) (addOut, error) {
	return addOut{Sum: in.A + in.B}, nil
})

// 进程内 MCP server，省掉子进程和网络
server := mcp.NewServer(&mcp.Implementation{Name: "sysinfo", Version: "1"}, nil)
mcp.AddTool(server, &mcp.Tool{Name: "sysinfo", Description: "返回构建环境"},
	func(ctx context.Context, req *mcp.CallToolRequest, _ empty) (*mcp.CallToolResult, any, error) {
		return &mcp.CallToolResult{Content: []mcp.Content{
			&mcp.TextContent{Text: "linux/amd64"}}}, nil, nil
	})
ct, st := mcp.NewInMemoryTransports()
go func() { _ = server.Run(context.Background(), st) }()
ts, _ := mcptoolset.New(mcptoolset.Config{Transport: ct})

a, _ := llmagent.New(llmagent.Config{
	Name:        "demo",
	Description: "演示 agent",
	Model:       &scriptedLLM{},
	Tools:       []tool.Tool{addTool},    // 普通函数工具走这里
	Toolsets:    []tool.Toolset{ts},      // MCP 走这里，别放错
})
r, _ := runner.NewInMemory("demo", a)

for ev, err := range r.Run(ctx, "u1", "s1",
	genai.NewContentFromText("算 17+25 并确认环境", "user"), agent.RunConfig{}) {
	...
}
```

跑出来的实际输出（原文照抄）：

```text
call: add map[A:17 B:25]
resp: add map[sum:42]
call: sysinfo map[]
resp: sysinfo map[output:linux/amd64]
text: 17+25=42，环境已确认。
events=5 elapsed=2.693777ms
```

5 个事件、3 次模型调用、2 次工具执行，全程 2.7 毫秒，没有一个字节离开本机。这套东西可以直接搬进 CI：不依赖 key，不依赖网络，还能断言「模型第一次就该调 add、工具返回里必须有 sum:42」。

## 四、把 RAG 检索挂成工具

Agent 真正落地时，最常挂的工具就是检索。这里不用外部向量库，先用一个归一化向量的暴力余弦检索把链路跑通——生产换 Qdrant 只是把 `topK` 换成一个 gRPC 调用。

```go
func (c *corpus) topK(q []float32, k int) ([]string, float64) {
	t0 := time.Now()
	best := make([]struct{ s float32; i int }, k)
	for i, v := range c.vecs {
		var s float32
		for j := range v { s += v[j] * q[j] }   // 已归一化，点积即余弦
		if s > best[k-1].s {
			best[k-1] = struct{ s float32; i int }{s, i}
			for p := k - 1; p > 0 && best[p].s > best[p-1].s; p-- {
				best[p], best[p-1] = best[p-1], best[p]
			}
		}
	}
	...
}
```

把这个函数包成 `functiontool`，Schema 就从参数结构体自动出来（`query`、`topK` 两个字段），模型看到的描述和类型都是编译期确定的，不会出现「提示词里写参数名、运行时解析崩」这种事。

实测（384 维、Linux/amd64、2 核 3GB）：

| 语料规模 | top-3 耗时 | 单条平均 |
|---|---|---|
| 1,000 条 | 0.33 ms | 0.33 µs |
| 10,000 条 | 3.67 ms | 0.37 µs |

线性扫描在万级语料上仍然是亚 4 毫秒，这意味着在 agent 的工具预算里，检索几乎不构成延迟瓶颈——真正的瓶颈永远在模型那一跳。标题里的「RAG in Golang」如果只做这一层，确定性是够的；要到十万级以上再上 Qdrant 的 HNSW 和量化，我的另一篇[向量库选型实测](/ai/vector-database-selection-2026)里有几种库的横向数据。

## 五、代价：566 个包、28.8MB、冷构建 112 秒

这是我最想让人看的一张表。同一个最小 demo，同一台机器，只改依赖：

| 版本 | 模块数 | 链接包数 | 默认二进制 | `-s -w` | 冷构建 | 热构建 |
|---|---|---|---|---|---|---|
| ADK + MCP toolset | 135 | 566 | 28,789 KB | 20,080 KB | 112.7 s | 4.6 s |
| ADK 去掉 MCP | 134 | 516 | — | 16,900 KB | — | — |
| 纯 net/http 健康检查 | 1 | 148 | 7,582 KB | 5,152 KB | 12.5 s | — |

`go.mod` 里 41 条 require、`go mod graph` 503 条边，但真正进二进制的是 `go list -deps .` 报的 566 个包。这两个口径差得很远，原因是很多模块只被 `_test.go` 引用：

```bash
$ go mod why -m gorm.io/gorm
google.golang.org/adk/v2/runner
google.golang.org/adk/v2/runner.test     <- 只有 test 用
gorm.io/gorm
```

`anthropics/anthropic-sdk-go`、`openai/openai-go/v3` 同理，都来自 `llmagent.test`。所以看到依赖图里有 Gemini、Claude、OpenAI 三家 SDK 不要慌，你不 import 对应的 `model/*model` 包，它们不会进产物。但也别以为体积是白来的：

- **MCP toolset 值 3.2MB**（16.9MB → 20.1MB），因为它把 gRPC 栈拉了进来。只用 stdio 接本地 MCP server 也一样，`mcptoolset` 依赖的是 `google.golang.org/api` 这一支。
- **ADK 本体让基线翻 2.4 倍**（5.2MB → 16.9MB），这是任一 provider 都没关掉的固定成本。

运行期倒是很轻。用假模型压 invocation（3 次模型调用 + 检索工具）：

| 场景 | 耗时 |
|---|---|
| 单次 invocation（50 次均值） | 0.05 ms |
| 50 个 invocation 并发 | 2.0 ms 墙钟 |

也就是说框架自己的调度、session 读写、事件封装几乎不占时间；到生产里 99% 的时间花在 `GenerateContent` 的网络往返上。这也解释了为什么用假模型做压测是有意义的——你压出来的是框架开销，而不是被你自己的网络抖动污染的数字。

## 六、生产落地清单与踩过的坑

**1. `Tools` 和 `Toolsets` 是两个字段，MCP 一定要放后者。** 我第一次把 `mcptoolset.New` 的返回值塞进 `Tools`，编译直接报类型不匹配；改成 `Toolsets: []tool.Toolset{ts}` 才对。

**2. 调用未注册的工具，不会 panic，会静默降级。** 我把 MCP toolset 删掉但假模型照样喊 `sysinfo`，ADK 的处理是往事件流里塞一条错误结果，然后让模型继续：

```text
resp: sysinfo map[error:Invoking `sysinfo()` failed as no tool with that name
is available. The tools you can call are: add. You could retry, but it is
IMPORTANT that you only call a tool from that list.]
```

这条设计有好有坏：主流程不崩，但如果你不看事件流，模型会拿着这句错误继续编答案。生产上必须把 `is_error` 的 functionResponse 单独打点到监控。

**3. `runner.NewInMemory` 只能用于本地和测试。** 它自带内存版 session/artifact/memory 并自动建 session，官方注释写得很直白：not production。生产要用 `runner.New` 配自己的 session 服务，否则重启即丢状态。

**4. `MaxLLMCalls` 默认 500，务必显式设。** 它按「一次 invocation 跨所有 agent 的总调用数」算，超了返回包 `ErrLLMCallsLimitExceeded` 的错误。子 agent 递归委派时很容易撞上，而在测试里这个默认值会掩盖死循环——把它调到 5，你的回归测试立刻能抓出「agent 在原地打转」。

**5. 冷构建 112 秒要提前摊掉。** 566 个包的首次编译在 2 核机器上接近两分钟，CI 里如果每次都 clean cache，反馈会非常难受。做法是把 `go mod download` 和一次「空跑编译」放进基础镜像层，业务层只增量编译——热构建 4.6 秒，这个数字才是开发者日常感受到的。

**6. 模型市场里的「官方 Go SDK」并不对等。** 截至现在，Google 和 Microsoft 有第一方 Go 框架，OpenAI 和 Anthropic 的 agent SDK 仍然只有 Python / TypeScript。如果你非要在 Go 里调 Claude，路径是走 ADK 的 `model/anthropicmodel`，而不是官方的 Anthropic Go agent SDK——这个边界别搞混。

**7. 假模型必须显式标记 `TurnComplete`。** 我在第一版里只填了 `Content` 没填 `TurnComplete: true`，runner 把这条响应当成流式的中间片段，既不触发工具执行也不结束循环，最后卡在 `MaxLLMCalls` 上超时退出。这个坑的特征是「代码没报错、事件也有、就是不动」，排查时先看 `Partial`/`TurnComplete` 两个布尔。

**8. 压测口径要固定。** 我上面那组「单次 invocation 0.05 ms」是 50 次串行均值、且每次换一个 session id，这样 session 读写走的是冷路径；如果用同一个 session 连跑，事件会累积进上下文，越跑越慢。写进 CI 的基准测试必须把 session id 和语料都固定住，否则数字毫无可比性。

**9. 版本推进快，锁版本。** v2 从 6 月底 GA 到 12 月初已经到 v2.9.0，`v2.8.0`（11-16）、`v2.7.1`（11-04）间隔都在两周上下。框架级语义变更（比如失败节点恢复时的重执行行为）不会在 `minor` 里给你缓冲，`go.mod` 里锁死小版本是基本操作。

## 七、结论

ADK Go v2 值得用的理由，不是「它是 Google 的」，而是它的接口设计让**可测试性变成默认能力**：`model.LLM` 三个方法就能替换，`agent.Run` 是拉取式迭代器，事件流本身就是断言对象。上面那套假模型方案在 CI 里跑一次不到 3 毫秒，比任何「mock HTTP」的土办法都干净。

反过来说，如果你的场景只是「一句话进来、调一个工具、给个答案」，ADK 就偏重了：17MB 起步的二进制、几百个包的依赖面、必装的模型适配层，换成自己写的 for 循环加两个 HTTP 调用可能更干净，也更省钱。判断标准很简单——需不需要多 agent 委派、需不需要 workflow 图和中断恢复、需不需要把工具同时暴露成 MCP 和 A2A。三个里占两个，再上框架；一个都不占，别为抽象付费。

要接受的代价也很明确：Go 1.26.10 的硬门槛、二进制从 5MB 涨到 17MB 起的固定开销、MCP 再 +3.2MB、冷构建两分钟。这些数字在容器镜像和构建缓存上都能摊平，前提是你一开始就按这个量级设计，而不是等上线前才发现镜像胖了一圈。

目前站内关于 Go 写 agent 的内容还停留在 [Function Calling 时代的那篇](/dev/backend/golang/Go语言开发AI智能体：从Function%20Calling到Agent框架)，工具编排是自己手写的循环；[MCP 服务器开发实战](/ai/mcp-server-practice)讲的是怎么造 server，而不是怎么在 agent 里消费它。ADK Go v2 恰好把这两块接上了，接下来我会把它接到真实的 Qdrant 和线上 MCP server 上再测一轮，看生产网络下工具调用的实际分布。检索那一环的自我纠错循环，可以对照[Agentic RAG 架构那篇](/ai/agentic-rag-architecture-2026)的设计来做。

## 参考资料

- [ADK Go v2 模块与版本列表（pkg.go.dev，v2.9.0 发布于 2026-12-01）](https://pkg.go.dev/google.golang.org/adk/v2?tab=versions)
- [google.golang.org/adk/v2 包索引与 README（Go 1.26.10+ 要求写在 go.mod）](https://pkg.go.dev/google.golang.org/adk/v2@v2.9.0)
- [google/adk-go 源码仓库](https://github.com/google/adk-go)
- [MCP Go SDK（mcptoolset 底层依赖，v1.8.0）](https://pkg.go.dev/github.com/modelcontextprotocol/go-sdk/mcp)
- [ADK 文档索引 adk.dev/llms.txt](https://adk.dev/llms.txt)
