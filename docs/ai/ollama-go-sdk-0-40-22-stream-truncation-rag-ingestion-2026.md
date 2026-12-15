---
title: "Ollama Go SDK v0.40.22：流截断检测与 RAG 入库防污染实战"
date: 2026-12-16 07:10:00
author: PFinal南丞
tags: [ai, ollama, go, rag, llm]
description: "Ollama v0.40.22 修了一个不显眼但要命的问题：HTTP 200 但流里没有 done 的响应，Go SDK 以前当成功返回。我用假服务端造了七种流形态，在两版 SDK 上对照跑，v0.40.21 的 20 次截断全部静默入库，v0.40.22 全部报错。"
keywords:
  - ollama go sdk
  - ollama v0.40.22
  - rag in golang
  - 流式生成截断
  - done 字段
  - llm 客户端容错
  - rag 入库校验
  - go httptest
---

# Ollama Go SDK v0.40.22：流截断检测与 RAG 入库防污染实战

上周我这边一个 RAG 索引任务出了个很别扭的故障：用户问"为什么答到一半就没了"，我去查日志，全绿。生成接口返回 200，SDK 返回 `nil`，向量库里躺着一句被截掉一半的回答，而且它还带着正常的 embedding 和 `created_at`。

翻 Ollama 的 release notes 才看到 v0.40.22（2026-12-12）那行小字：**"The Go SDK and desktop app report an interruption when a chat or generate stream ends before done, instead of showing a truncated reply as complete."** 顺手对了一下两版 `api/client.go`，改动比这句话听起来大得多。

这篇文章不打算复述 release notes。我用 `httptest` 造了一个假 Ollama 服务端，把七种流形态——正常的、无 done 的、JSON 断在半路的、500 空 body 的——分别喂给 v0.40.21 和 v0.40.22，补上官方文档里那句容易被忽略的约定，再把结论落回 RAG 入库这条链路上。所有数字都是本机（2 核 3GB Linux、go1.26）跑出来的。

## 一、背景：HTTP 200 的"假成功"

先说清楚这个坑的形状。Ollama 的 `/api/chat` 和 `/api/generate` 用的是 `application/x-ndjson`，一行一个 JSON 对象，最后一行带 `"done": true`。官方 error 文档里有一句话写得很直白：

> A stream can end without an error object. For `/api/chat` and `/api/generate`, a stream that ends without `done: true` is incomplete, even with HTTP `200`.

问题在于"不完全"这件事，服务端没法用状态码告诉你——body 已经开始流了，状态行早就发出去了。所以检测责任天然落在客户端。而 v0.40.21 的 `stream()` 只做三件事：扫描行、反序列化、调用回调；扫完了就 `return nil`。中间模型崩了、连接断了、进程被 OOM 杀了，只要已经吐出过几行合法 JSON，客户端看到的就是一次成功。

这不是 Ollama 独有的毛病，但 Ollama 特别容易撞上：本地跑模型的地方就那么几台，7B、14B 模型在 8G 内存的机器上被系统杀掉是常态，`ollama serve` 重启期间正在跑的请求就是这种死法。到了 RAG 或 Agent 管线里，一次截断不会报错，只会悄悄变成一条半截的"事实"，之后每次检索都可能把它捞出来喂给模型。

## 二、源码级拆解：v0.40.22 改了三处

`api/client.go` 从 551 行涨到 592 行，实际改动集中在三块。

**第一块，新增 `streamGeneration` 包装器。** `Generate` 和 `Chat` 不再直接调 `stream`，而是先算出"这次要不要 done"：

```go
requireDone := req != nil && !req.DebugRenderOnly && (req.Stream == nil || *req.Stream)
return c.streamGeneration(ctx, "/api/chat", req, requireDone, func(bts []byte) (bool, error) {
    var resp ChatResponse
    if err := json.Unmarshal(bts, &resp); err != nil {
        return false, err
    }
    return resp.Done, fn(resp)
})
```

`streamGeneration` 内部用 `done = done || finished` 累积，循环结束后如果 `requireDone && !done`，且 ctx 本身没被取消，就返回：

```go
fmt.Errorf("generation stream ended before receiving done: %w", io.ErrUnexpectedEOF)
```

包了一层 `%w` 是关键细节——调用方能用 `errors.Is(err, io.ErrUnexpectedEOF)` 判断"这是截断，可以重试"，而不是去匹配字符串。另外它专门先看 `ctx.Err()`：客户端主动取消时不该被误报成服务端截断，这个判断顺序值得记一下。

**第二块，扫描器加了自定义 Split，专门认"断掉的最后一行"。** `bufio.ScanLines` 在 EOF 时会把没有换行符的残留数据也吐出来，所以一行被网络切断的 JSON 会进入 `json.Unmarshal`，报 `SyntaxError`。老代码的处理是 `return errors.New(string(bts))`——于是你拿到的 error 内容就是半截 JSON 原文，日志里看着像乱码。新代码记住"这是 EOF 处未终止的行"，再二次解码确认确实是 `io.ErrUnexpectedEOF`，然后返回 `incomplete JSON in stream response: unexpected EOF`。

**第三块，循环结束后补状态码兜底。** 以前如果响应是 500 且 body 为空，`scanner.Scan()` 一次都不进入循环，直接落到 `return nil`——**HTTP 500 被当成成功**，我第一遍跑出来看到这条时愣了两秒。新版在循环后补了：

```go
if response.StatusCode == http.StatusUnauthorized {
    return AuthorizationError{StatusCode: response.StatusCode, Status: response.Status}
}
if response.StatusCode >= http.StatusBadRequest {
    return StatusError{StatusCode: response.StatusCode, Status: response.Status}
}
```

顺手也覆盖了"状态码是错误、但 body 不是 JSON"这种更常见的情况。

| 改动点 | v0.40.21 | v0.40.22 | 影响面 |
|---|---|---|---|
| 流结束但无 `done` | 返回 nil，当成功 | `generation stream ended before receiving done` | 所有流式 Chat/Generate |
| 最后一行 JSON 断裂 | error 内容是半截 JSON 原文 | `incomplete JSON in stream response` | 网络抖动、进程被杀 |
| 4xx/5xx 且 body 为空 | **返回 nil** | `StatusError` / `AuthorizationError` | 网关、负载均衡返回的空响应 |
| 错误可判定性 | 字符串匹配 | `errors.Is(io.ErrUnexpectedEOF)`、`errors.As(*StatusError)` | 重试策略、告警分级 |
| 非流式请求 | 不校验 done | 仍不校验 done | 见第七节的坑 |

## 三、复现：一个假服务端，七种流形态

不需要装模型，也不需要 GPU。`httptest` 起一个服务端，按参数吐不同的 NDJSON，就能把客户端的边界全部压出来。这段代码可以直接跑：

```go
package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"

	"github.com/ollama/ollama/api"
)

func mkSrv(mode string) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/x-ndjson")
		switch mode {
		case "no_done": // 吐了两行，然后连接结束，没有 done
			w.Write([]byte("{\"message\":{\"content\":\"hello \"},\"done\":false}\n"))
			w.Write([]byte("{\"message\":{\"content\":\"world\"},\"done\":false}\n"))
		case "done":
			w.Write([]byte("{\"message\":{\"content\":\"hello\"},\"done\":false}\n"))
			w.Write([]byte("{\"message\":{\"content\":\"\"},\"done\":true,\"done_reason\":\"stop\"}\n"))
		case "trunc_json": // 最后一行被切断
			w.Write([]byte("{\"message\":{\"content\":\"ok\"},\"done\":false}\n"))
			w.Write([]byte("{\"message\":{\"content\":\"partial"))
		case "err500_empty":
			w.WriteHeader(500) // 状态码错，body 空
		case "err500_json":
			w.WriteHeader(500)
			w.Write([]byte("{\"error\":\"model crashed\"}\n"))
		case "err401":
			w.WriteHeader(401)
			w.Write([]byte("{\"error\":\"unauthorized\"}\n"))
		}
	}))
}

func main() {
	srv := mkSrv("no_done")
	defer srv.Close()
	u, _ := url.Parse(srv.URL)
	c := api.NewClient(u, http.DefaultClient)
	stream := true

	var text strings.Builder
	err := c.Chat(context.Background(), &api.ChatRequest{
		Model:    "qwen4",
		Messages: []api.Message{{Role: "user", Content: "hi"}},
		Stream:   &stream,
	}, func(r api.ChatResponse) error {
		text.WriteString(r.Message.Content)
		return nil
	})
	fmt.Printf("err=%v text=%q\n", err, text.String())
}
```

两个模块分别 `go get github.com/ollama/ollama@v0.40.21` 和 `@v0.40.22`，同一份代码编译两遍。注意这个模块会把整个仓库的依赖拉下来，`go get` 第一次跑要三五分钟，之后就快了；`api` 包本身只依赖 `github.com/ollama/ollama/auth` 和标准库，不涉及 cgo，所以 2 核机器也编得动。

## 四、七种流形态的对照结果

| 场景 | v0.40.21 返回 | v0.40.22 返回 |
|---|---|---|
| 正常流（含 done） | nil | nil |
| 两行后无 done，HTTP 200 | **nil** | `generation stream ended before receiving done: unexpected EOF` |
| 末行 JSON 断在半路 | `{"message":{"content":"partial`（原文当错误） | `incomplete JSON in stream response: unexpected EOF` |
| HTTP 500，body 空 | **nil** | `500 Internal Server Error`（`StatusError`） |
| HTTP 500，body 为 `{"error":"model crashed"}` | `500 Internal Server Error: model crashed` | 同左 |
| HTTP 401 | `401 Unauthorized` | `401 Unauthorized`（`AuthorizationError`，可取 `SigninURL`） |
| `Stream: false` 且响应无 done | nil | nil（`requireDone` 为 false） |

表格里第三列标粗的两行需要单独说。**"body 空但状态码 500 返回 nil"** 这条在 v0.40.21 里藏着两年没被发现，因为绝大多数网关会带一个错误 JSON，只有反向代理自己 502、负载均衡直接掐断、或者 body 被中间件吃掉时才会命中。升级到 v0.40.22 之后，你会看到错误率曲线突然抬一下——那不是新故障，是旧故障终于被报出来了，灰度时先把看板说明写好，别让同事以为版本有问题。

判错类型的代码长这样，v0.40.22 下这几支都能命中：

```go
func classifyError(err error) string {
	var statusErr api.StatusError
	var authErr api.AuthorizationError

	switch {
	case errors.Is(err, io.ErrUnexpectedEOF):
		return "truncated" // 内容不完整，但请求本身成功过；可重试，前提是写入幂等
	case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
		return "cancelled" // 自己取消的，不算截断，别混进重试队列
	case errors.As(err, &authErr):
		return "auth" // 401：凭证问题，重试无意义，拿 SigninURL 走登录
	case errors.As(err, &statusErr):
		return fmt.Sprintf("status_%d", statusErr.StatusCode) // 429 看 Retry-After，502/503 退避
	default:
		return "other"
	}
}
```

## 五、RAG 入库场景：20% 的静默截断是怎么被吞掉的

回到我最初那个故障。一个典型的索引脚本是这样的——流式拿回答、拼成完整文本、算 embedding、写向量库。它的问题是"成功"判断全押在 `err == nil` 上：

```go
func indexAnswer(ctx context.Context, c *api.Client, q string, store VectorStore) error {
	var b strings.Builder
	err := c.Chat(ctx, &api.ChatRequest{
		Model:    "qwen4",
		Messages: []api.Message{{Role: "user", Content: q}},
	}, func(r api.ChatResponse) error {
		b.WriteString(r.Message.Content) // 边流边拼，没有"提交点"
		return nil
	})
	if err != nil {
		return err
	}
	// 到这里就认为拿到了完整回答
	vec, err := embed(ctx, b.String())
	if err != nil {
		return err
	}
	return store.Upsert(ctx, vec, b.String()) // 半截内容照样入库
}
```

我用同样的假服务端做了混沌测试：100 次请求，每 5 次插入一次"无 done 截断"，也就是 20 次截断、80 次正常，看有多少截断被当成成功写进了库。

| 版本 | 注入截断次数 | 静默成功（`err == nil`） | 污染文档 |
|---|---|---|---|
| v0.40.21 | 20 / 100 | **20** | 20 |
| v0.40.22 | 20 / 100 | 0 | 0 |

20% 的污染率，在日志里一个错误都看不到。这类数据最麻烦的地方是它"看起来对"：前半句往往语法完整、语义还行，检索时相似度打得挺高，模型接着它往下编，编出来的东西还挺像人话。

修法不只是升级 SDK，还要把"提交点"挪到流结束之后——缓冲区只负责拼，成功才落库：

```go
func chatComplete(ctx context.Context, c *api.Client, req *api.ChatRequest, maxRetry int) (string, error) {
	var lastErr error
	for i := 0; i <= maxRetry; i++ {
		var b strings.Builder
		err := c.Chat(ctx, req, func(r api.ChatResponse) error {
			b.WriteString(r.Message.Content)
			return nil
		})
		if err == nil {
			return b.String(), nil // 只有 done 之后才有资格返回
		}
		lastErr = err
		// 只有"截断"值得重试；凭证、请求错误、自己取消都不重试
		if !errors.Is(err, io.ErrUnexpectedEOF) {
			return "", err
		}
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-time.After(time.Duration(i+1) * 500 * time.Millisecond):
		}
	}
	return "", fmt.Errorf("chat failed after %d retries: %w", maxRetry, lastErr)
}
```

注意函数签名里没有回调——这不是风格偏好，是刻意的：调用方拿不到"半截流"，也就不可能误把半截流写下去。这套结构和我在 [RAG 系统架构设计](/ai/rag-system-architecture) 里写的摄取层是一致的：摄取层永远只接受"完整文档"，不接受"流的一部分"。向量库那边同理，写入前至少要保证 `len(text) > 0` 且带 `doc_id + revision`，重复重试时按 revision 覆盖而不是追加，具体选型可以对照 [Vector Database 选型实测](/ai/vector-database-selection-2026)。

## 六、性能开销实测

加校验会不会拖慢流？我拿"正常流（两行 + done）"做了 500 次循环，两版各跑三轮，同一台 2 核机器、同一个 `httptest` 服务端：

| 版本 | p50 | p90 | p99 |
|---|---|---|---|
| v0.40.21（第 1–3 轮） | 1.77 / 1.67 / 1.77 ms | 3.79 / 3.98 / 4.16 ms | 19.3 / 19.2 / 19.2 ms |
| v0.40.22（第 1–3 轮） | 1.76 / 1.61 / 1.89 ms | 3.81 / 3.57 / 4.17 ms | 19.1 / 19.7 / 20.5 ms |

p50 在两版之间来回摆动，最大差 0.15 ms，p99 的差异也在噪声带里。这说明**检测成本可以忽略**：新增的只是每行一次 `resp.Done` 布尔 OR，外加一个挂在 Scanner 上的 Split 闭包，没有额外分配、没有额外解析。真正决定 p99 的是 `httptest` 加握手，不是这段逻辑。

所以升级的代价不在性能，在"错误变多"——原来静默通过的响应现在会抛错，你的重试预算、告警阈值、失败率基线都得跟着改。这跟本地推理本身的特点有关：模型被 OOM 杀掉、`serve` 重启、显存不够触发重载，都会产生截断，而这些在单机环境下发生频率一点不低。想在本地把 Ollama 当推理后端用的，可以先看 [Janus Go 本地 LLM runner](/ai/janus-go-vulkan-local-llm-runner-2026) 那篇的对照数据，两条路在容错上的要求是同一套。

## 七、生产落地：升级前后要注意的五件事

| 坑点 | 现象 | 对策 |
|---|---|---|
| 非流式请求不校验 done | `Stream: false` 时 `requireDone` 为 false，响应少了 done 仍返回 nil | 自己判 `resp.Done` 或直接 `json.Unmarshal` 后检查字段 |
| 重试放大污染 | 截断后重试，前半段已写进缓冲区，重复落库 | 用 `doc_id + revision` 幂等覆盖，别 append |
| 错误率突增 | 500 空 body 从 nil 变报错，看板翻倍 | 灰度期先改告警说明，别当故障处理 |
| 把取消当截断 | `ctx` 超时退出，日志里出现一堆 `unexpected EOF` | 先用 `errors.Is(err, context.Canceled/DeadlineExceeded)` 分流 |
| 只看 done 不看 done_reason | `done: true` + `done_reason: "length"` 是正常终止，但内容确实被截到 token 上限 | 业务层按 `done_reason` 决定是否二次续问 |

第三条我踩过。灰度当天失败率从 0.2% 跳到 1.1%，我第一反应是版本回归，把两版的日志逐条对了一遍才发现新增的几乎全是"500 空 body"和"无 done"——都是以前被吞掉的真实故障。这种"修好之后指标变差"的情况，最好提前跟看板旁边负责的人打个招呼。

第四条也值得展开。`streamGeneration` 里有这么一段：

```go
if err != nil || !requireDone || done {
    return err
}
if err := ctx.Err(); err != nil {
    return err // 自己取消的，返回原错误，不包装成截断
}
```

这个顺序意味着：如果你用 `context.WithTimeout` 给整段生成设了 30 秒，模型第 31 秒才吐完，你拿到的是 `context.DeadlineExceeded`，而不是 `io.ErrUnexpectedEOF`。这两种错误在业务含义上完全不同——前者说明"我给的预算不够"，重试时要放大超时，而不是指数退避硬撞。

最后一个提醒：这个改动是 SDK 层的，`/api/chat` 的服务端行为没变。如果你和我一样在 Go 侧写了 agent 循环，升级后 agent 的"工具调用中途断流"会第一次变成可见错误——以前它会在 `err == nil` 的情况下继续往下走，把半个 `tool_calls` 参数当完整参数发出去。这个场景在 [ADK Go v2 假模型实测](/ai/adk-go-v2-agent-fake-model-rag-tool-benchmark-2026) 里已经有现成的对照方法，把假模型换成假流式服务端就能复用。

## 参考资料

- [Ollama v0.40.22 Release](https://github.com/ollama/ollama/releases/tag/v0.40.22) — 一手发布说明，含 Go SDK 流中断一行
- [api/client.go v0.40.22](https://github.com/ollama/ollama/blob/v0.40.22/api/client.go) — `streamGeneration`、`requireDone`、Scanner Split 实现
- [api/client.go v0.40.21](https://github.com/ollama/ollama/blob/v0.40.21/api/client.go) — 对照版本，无 done 校验
- [Ollama API Errors 文档](https://docs.ollama.com/api/errors.md) — 流式错误与 "ends without done: true is incomplete"
- [Ollama v0.40.22 变更汇总（Releasebot）](https://releasebot.io/updates/ollama) — 完整变更清单，含 paging 与 DeepSeek V4.1 Flash
- [本站：RAG 系统架构设计](/ai/rag-system-architecture)
- [本站：AI 专栏总览](/ai)
