---
title: "openai-go v4.17.0 实测：重定向 origin 被 Unicode 折叠绕过"
date: 2026-12-31 07:40:00
author: PFinal南丞
tags: [ai, golang, sdk, security, http]
description: "openai-go v4.17.0 修了三个不起眼的 bug：origin 校验用 strings.EqualFold 被 Unicode 折叠绕过、错误体是字符串时类型全丢、超时被当成鉴权重试。两版接进同一自建服务端对照，v4.16.1 会把 Authorization 送到 ſ.example 第二跳。"
keywords:
  - openai-go
  - openai go sdk v4
  - golang openai client
  - 重定向 origin 校验
  - strings.EqualFold 陷阱
  - unicode 大小写折叠
  - api error 类型断言
  - 请求超时重试
  - go httptest
  - ai sdk 安全
---

# openai-go v4.17.0 实测：重定向 origin 被 Unicode 折叠绕过

12 月 29 日 openai-go 发了 4.17.0，release notes 只有一行 feature（Live 音频增益接口）和三行 bug fix，看着像一次常规小版本。但这三条 fix 里有一条是安全性质的重定向校验收紧，另两条都踩在我过去一年写 Go 服务端时反复遇到的老坑上：错误类型丢失、超时被当鉴权失败重试。

我干脆把 v4.16.1 和 v4.17.0 都拉进同一个自建服务端环境，用同一份测试代码跑了一遍，把差异量出来。结论先说：**v4.16.1 会把 `Authorization` 头送到一个基准 URL 之外的域名（`ſ.example`，拉丁小写长 s）的第二跳，v4.17.0 在第一跳之后直接拒绝。**

---

## 一、v4.17.0 到底改了什么

| 类别 | 内容 | 提交 | 日期 |
|---|---|---|---|
| Feature | Live 音频输出增益控制（`#1462`） | `3300ba5` | 12-29 |
| Bug Fix | 收紧标准客户端与 Azure 客户端的重定向 origin 校验（`#1486`） | `71e293c` | 12-29 |
| Bug Fix | 区分 API 超时与鉴权重试，保留自定义 HTTP 客户端内部的鉴权失败（`#1466`） | `36717a1` | 12-24 |
| Bug Fix | 错误体是字符串时返回带类型的 API 错误（`#1471`） | `f4030bf` | 12-26 |

三条 fix 的共同点是「看着是内部重构，实际决定调用方的行为边界」：第一条决定凭据能不能跟着 redirect 走，第二条决定你 `errors.As` 拿到的是不是 `*openai.Error`，第三条决定一次 100ms 的超时会不会膨胀成 1.6 秒。

注意模块路径：v4 起 import 路径是 `github.com/openai/openai-go/v4`，`go get github.com/openai/openai-go@v4.16.1` 会直接报 `go.mod has post-v4 module path`。这一步很多人都踩。

---

## 二、坑一：用 `strings.EqualFold` 比对 HTTP authority

SDK 的逻辑不复杂：客户端配置了 base URL，中间件在每一跳发出前校验请求的 scheme/host/port 是否仍等于 base，不等就拒绝，避免把 API key 送到别的域。v4.16.1 里的实现是：

```go
func SameOrigin(left, right *url.URL) bool {
	if left == nil || right == nil || !strings.EqualFold(left.Scheme, right.Scheme) ||
		!strings.EqualFold(left.Hostname(), right.Hostname()) {
		return false
	}
	return effectivePort(left) == effectivePort(right)
}
```

`strings.EqualFold` 做的是 **Unicode 简单大小写折叠（simple case folding）**，不是 ASCII 小写化。问题就在这：简单折叠会把一批在 DNS 和 HTTP authority 里完全不同的字符判为相等。

| 字符对 | EqualFold 结果 | 实际 DNS / authority 语义 |
|---|---|---|
| `s` / `ſ`（U+017F 长 s） | 相等 | 两个不同域名，可分别注册 |
| `k` / `K`（U+212A Kelvin） | 相等 | 两个不同域名 |
| `i` / `İ`（U+0130） | 不等 | —（4.16.1 本来就拒） |
| `%en0` / `%EN0`（IPv6 zone id） | 相等 | 不同本地接口，Linux 下区分大小写 |
| `user.example` / `user。example`（U+3002） | 不等 | —（本来就拒） |

也就是说，`https://s.example` 这一侧配好之后，一次 307 跳到 `https://ſ.example` 在 v4.16.1 眼里是"同源"，中间件放行、`credentialHTTPTransport` 放行，请求真的发出去了。

真实世界里怎么被利用？要凑两个条件：

1. base URL 不是官方 `api.openai.com`，而是自建网关、企业代理、Azure endpoint——这类部署里 base host 往往是内部域名，攻击面大；
2. 客户端在每一跳会把凭据重新挂上去。Go 标准库跨主机重定向时会剥离 `Authorization`，但如果你的 `CheckRedirect` 里做了"每跳重签"（企业代理常见写法），或者服务端用 `Location: https://user:pass@host/` 塞凭据，凭据就跟着走了。

v4.17.0 的修法很干脆：不再用 `EqualFold`，改成只折叠 ASCII 字母、且遇到 zone id 必须逐字节相等：

```go
func SameOriginHost(a, b string) bool {
	if a == "" || len(a) != len(b) {
		return false
	}
	for i := 0; i < len(a); i++ {
		if a[i] == '%' { // IPv6 zone id 从这里开始，必须完全一致
			return a[i:] == b[i:]
		}
		if lowerASCII(a[i]) != lowerASCII(b[i]) {
			return false
		}
	}
	return true
}
```

`len(a) != len(b)` 先挡掉长度不同的；循环里逐字节只做 ASCII 折叠，`%` 之后整段按字节比。写完这段，`ſ.example` 与 `s.example` 长度不同直接 false，`%en0` 与 `%EN0` 在 `%` 处进入严格比较也是 false。

---

## 三、把两版 SDK 塞进同一个测试台

要观察"凭据有没有到第二跳"，不需要真的注册 `ſ.example`。用一个 TLS 测试服务端 + 自定义 `DialContext`（把所有主机名都拨到 127.0.0.1），再给 `http.Client` 配一个"每跳重签"的 `CheckRedirect`，就能在一个进程里模拟出企业代理的行为：

```go
type dialAny struct{ addr string }

func (d dialAny) DialContext(ctx context.Context, network, _ string) (net.Conn, error) {
	var nd net.Dialer
	return nd.DialContext(ctx, network, d.addr)
}

srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/next" { // 第二跳：记录 Authorization 是否到达
		leaked = r.Header.Get("Authorization") != ""
		w.Write([]byte(`{"id":"ok"}`))
		return
	}
	w.Header().Set("Location", "https://"+target+"/next")
	w.WriteHeader(http.StatusTemporaryRedirect)
}))

hc := &http.Client{
	Transport: &http.Transport{
		DialContext:     dialAny{srv.Listener.Addr().String()}.DialContext,
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
	},
	// 模拟"每一跳都重新签名"的企业代理
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) > 0 {
			req.Header.Set("Authorization", via[0].Header.Get("Authorization"))
		}
		return nil
	},
}

c := openai.NewClient(
	option.WithAPIKey("sk-test-LEAKME"),
	option.WithBaseURL("https://"+base),
	option.WithHTTPClient(hc),
)
_, err := c.Chat.Completions.New(ctx, openai.ChatCompletionNewParams{
	Model: "gpt-5", Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hi")},
})
```

同一份代码在 `go get ...@v4.16.1` 和 `@v4.17.0` 下各编一次，结果如下（`hits` 是真正到达服务端的请求数，`leaked_auth` 表示第二跳收到了 `Authorization`）：

| base（配置） | redirect 目标 | v4.16.1 | v4.17.0 |
|---|---|---|---|
| `s.example` | `S.EXAMPLE` | 2 hits，第二跳带凭据，成功 | 2 hits，第二跳带凭据，成功 |
| `s.example` | `ſ.example` | **2 hits，第二跳带凭据，成功** | 1 hit，`origin must match` 拒绝 |
| `s.example` | `ς.example` | 1 hit，拒绝 | 1 hit，拒绝 |
| `i.example` | `İ.example` | 1 hit，拒绝 | 1 hit，拒绝 |
| `user.example` | `user。example` | 1 hit，拒绝 | 1 hit，拒绝 |
| `[fe80::1%en0]` | `[fe80::1%EN0]` | **2 hits，第二跳带凭据，成功** | 1 hit，拒绝 |

第一行是必须保留的对照：ASCII 大小写不同、默认端口补齐，两版都该放行，收紧之后不能误伤正常场景。第二行和最后一行是这次修掉的洞。第三到第五行说明一件事：**这批字符本来就不会被 `EqualFold` 判等**，官方测试表把它们列进去是为了防回归，不代表 4.16.1 存在这些绕过路径——写文章最容易在这里夸大。

顺手把标准库那一侧也量了一次：同样是 `base.test` → `other.test` 的 307，默认 `http.Client`（不重写 `CheckRedirect`）在第二跳收到的 `Authorization` 是空串，说明 `net/http` 自己在跨主机重定向时会剥离敏感头。结论要说得精确一点：**SDK 的 origin 校验是第二道闸，标准库是第一道；只有当你或你的代理在 `CheckRedirect` 里把凭据重新挂回去，第二道闸的漏才变成真泄漏。** 这个前提写清楚，比喊"CVE 级"实在。

---

## 四、坑二：错误体是字符串，类型信息全丢

OpenAI 有些端点（以及大量兼容 OpenAI 协议的第三方网关）在 4xx 时返回的不是对象而是裸字符串：

```json
"rate limit exceeded"
```

或者是 `{"error":"boom"}` 这种把错误塞进 `error` 字段的字符串。v4.16.1 的 `Error.UnmarshalJSON` 直接走 `apijson.UnmarshalRoot`，遇到字符串就失败；失败被上层吞掉，于是调用方拿到的东西很尴尬。

我在自建服务端上跑了四种错误体，业务侧只看两件事：`errors.As(err, &openai.Error{})` 能不能命中、`StatusCode` 和 `Message` 有没有值。

```go
srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusBadRequest)
	w.Write([]byte(body))
}))
c := openai.NewClient(option.WithAPIKey("sk-test"), option.WithBaseURL(srv.URL),
	option.WithHTTPClient(srv.Client()), option.WithMaxRetries(0))
_, err := c.Chat.Completions.New(ctx, openai.ChatCompletionNewParams{ /* ... */ })

var aerr *openai.Error
typed := errors.As(err, &aerr)
```

| 响应体 | v4.16.1 | v4.17.0 |
|---|---|---|
| `"boom"` | typed，400，Message 空，RawJSON 空 | typed，400，Message 空，RawJSON 空 |
| `{"error":"boom"}` | **未 typed，拿不到 status** | typed，400，Message `boom` |
| `{"error":{"message":"boom","type":"invalid_request_error"}}` | typed，400，Message `boom` | typed，400，Message `boom` |
| `{"error":{"code":"x"}}` | typed，400，Message 空，RawJSON `{"code":"x"}` | 同左 |

第二行是这次修掉的核心：v4.16.1 在 `{"error":"boom"}` 上 `errors.As` 直接失败，连 400 都读不到。任何按状态码做退避、按 `type` 做告警分级的代码，在这一步就瞎了。

v4.17.0 在 `UnmarshalJSON` 开头加了一段：

```go
if raw := bytes.TrimSpace(data); r != nil && len(raw) > 0 && raw[0] == '"' {
	var message string
	if err := json.Unmarshal(raw, &message); err != nil {
		return err
	}
	*r = Error{Message: message, StatusCode: r.StatusCode, Request: r.Request, Response: r.Response}
	r.JSON.raw = string(raw)
	r.JSON.Message = respjson.NewField(r.JSON.raw)
	return nil
}
```

单独把这一层拎出来测也很清楚：

| 输入 | v4.16.1 | v4.17.0 |
|---|---|---|
| `"boom"` | 解析失败，Message 空 | Message `boom`，RawJSON `"boom"` |
| `"rate limited"` | 解析失败 | Message `rate limited` |
| `{"message":"boom","type":"invalid_request_error","code":"x"}` | 正常 | 正常 |

**但这里有一个坑必须说清楚**：4.17.0 端到端跑第一行 `"boom"`（整个响应体就是裸字符串），`Message` 仍然是空的。原因是请求层取错误体的方式是 `gjson.GetBytes(contents, "error").Raw`，裸字符串里没有 `error` 键，取出来是空串，`UnmarshalJSON` 收到空输入直接返回。所以这次修复真正生效的形态是 `{"error":"<字符串>"}`，不是"整个 body 就是一个字符串"。想把原文留下来，还是得自己读 `aerr.RawJSON()` 或 `aerr.DumpResponse()`——`RawJSON` 在空 body 时同样是空的，别指望它兜底。

---

## 五、坑三：超时和鉴权重试是两条不同的路

`#1466` 的改动集中在重试观测器（retry observer）：它要判断"这次失败算哪一类"，才能决定走鉴权重试还是走 API 重试。v4.16.1 的问题是两个方向都错：

- token 提供方先超时、随后 API 又碰到 deadline 时，观测器把这次失败报成鉴权/连接类，日志里看不出真实原因；
- 自定义 `http.Client` 的 `Do`/`RoundTrip` 里跑鉴权中间件时，失败被当成 `connection` 错误，本该发生的鉴权重试一次都没发生。改法是把这些失败显式打标：`requestconfig.MarkAuthenticationFailure(ctx, err)`，再在 dispatch 处用一个 per-dispatch 的 `authenticationRetry` 结构隔离标记，避免和并发调用串到一起；同时把 `*url.Error` 里被剥掉 URL 的凭据错误也保留下来。

这个修复要靠 workload identity / X.509 凭据才触发，我这边没有云上凭据，**没法端到端复现**，只能读代码和它自带的回归测试（`retry_observer_test.go` 里新增 232 行，含"recovered timeout""stale 401""token exchange failure"三类）。

不过在验证过程中量到了一个更要紧、却和这次修复无关的事实——**`option.WithRequestTimeout` 触发的超时会被重试**：

| `option.WithMaxRetries` | 服务端被调用次数 | 墙钟耗时 | `errors.Is(err, context.DeadlineExceeded)` |
|---|---|---|---|
| 0 | 1 | 100 ms | true |
| 2（默认） | 3 | 1458–1599 ms | true |

服务端故意睡 300ms、请求超时设 100ms。默认配置下，一次"100 毫秒就该放弃"的请求，实际占用 1.5 秒以上、打了服务端三次。做 Agent 的工具调用时这个放大很致命：上层 SDK 以为设了 100ms 的硬超时，结果一个挂死的工具节点把整条链路拖到 1.6 秒，再叠上外层重试就是指数级。要真正的硬超时，用 `context.WithTimeout` 包住调用，并在外层判断 `ctx.Err()` 后不要重试。

---

## 六、生产落地清单

| 场景 | 建议 | 理由 |
|---|---|---|
| 升级 | 钉到 `v4.17.0` 及以上，import 路径带 `/v4` | 三处行为边界都在这个版本收紧 |
| base URL 是自建网关/Azure | 升级后回归一次"重定向是否仍可用" | 4.17.0 会拒掉以前放行的 confusable host，可能打到内部跳转链路 |
| 自定义 `CheckRedirect` 每跳重签凭据 | 视为高危配置，配合 4.17.0 使用 | 4.16.1 下 `ſ.example` 这类目标会拿走凭据 |
| 错误处理 | 统一 `var aerr *openai.Error; errors.As(err, &aerr)`，再判 `StatusCode` | 字符串错误体在 4.16.1 会丢类型 |
| 保留错误原文 | 显式 `DumpResponse` 或读 body，别只依赖 `Message`/`RawJSON` | 裸字符串 body 端到端仍是空 Message |
| 超时语义 | 硬超时用 `context.WithTimeout`，不要只靠 `WithRequestTimeout` | 后者会被重试放大成 3 次 / 1.5s+ |
| 客户端版本核对 | CI 里跑 `go list -m github.com/openai/openai-go/v4` | v3→v4 的模块路径变化会让 `go get` 直接失败 |

如果你在做 RAG 或 Agent 网关，把第三方模型服务统一接到一个自建 base URL 下，第 2 行和第 3 行是同一件事的两面：升级能挡住 confusable host，但你自己写的每跳重签逻辑仍然是凭据外泄的唯一入口。这类"SDK 已经收紧了，业务侧还在自己补一刀"的组合，比单一漏洞更难查。

顺手把这次的复现写成一条能进 CI 的回归用例：不依赖外网、不依赖真实域名，用 `httptest` 加自定义 `DialContext` 就够了。断言只有两条——第一跳之后不该有第二次 transport 调用，`errors.As` 应该拿到 `*openai.Error`：

```go
func TestRedirectPolicy(t *testing.T) {
	for _, target := range []string{"S.EXAMPLE", "ſ.example", "[fe80::1%25EN0]"} {
		calls := 0
		// ... 用第三节的测试台构造 client，基址 s.example / [fe80::1%en0]
		_, err := c.Chat.Completions.New(ctx, params)
		if target == "S.EXAMPLE" {
			if err != nil || calls != 2 { // 同源重定向必须还能走通
				t.Fatalf("%s: calls=%d err=%v", target, calls, err)
			}
			continue
		}
		if calls != 1 || err == nil {
			t.Fatalf("%s: 期望第一跳即拒绝，calls=%d err=%v", target, calls, err)
		}
	}
}
```

这类用例的价值不在于"测 SDK"，而在于把你自己对 base URL 的假设固化成断言：哪天有人把网关换成别的域名、或者手写了新的 `CheckRedirect`，测试会先红。

---

## 七、一句话

4.17.0 这三条 fix 的共性不是"修了三个洞"，而是**把一个隐式契约写实了**：origin 只认真实 authority、错误必须带类型、超时不等于鉴权失败。对写 Go 的 AI 工程师来说，值得学的不是这三个 patch 本身，而是它们背后的三个反模式——用 `EqualFold` 比主机名、用 `err.Error()` 判错误类型、用 SDK 的 request timeout 当硬超时。

判断一次小版本升级值不值得跟，标准很简单：看 release notes 里有没有"决定调用方行为"的条目。4.17.0 有两条半。

## 参考资料

- [openai-go Releases（v4.17.0 说明）](https://github.com/openai/openai-go/releases)
- [fix: harden request origin checks across HTTP clients (#1486)](https://github.com/openai/openai-go/commit/71e293c5586d0795f7007dddbf339e4565099f08)
- [fix: distinguish API timeouts from authentication retries (#1466)](https://github.com/openai/openai-go/commit/36717a1b00d8a3d9f820e4ac1d96d2b90d6d6963)
- [fix: return typed API errors for string messages (#1471)](https://github.com/openai/openai-go/commit/f4030bfd287ada9c5c198f46992e99a8b162f75c)
- [v4.16.1 源码：internal/requestconfig/origin.go](https://github.com/openai/openai-go/blob/v4.16.1/internal/requestconfig/origin.go)
- [Go 文档：strings.EqualFold](https://pkg.go.dev/strings#EqualFold)
- [Go 文档：net/http Client.CheckRedirect（跨主机重定向的 Sensitive Header 剥离）](https://pkg.go.dev/net/http#Client)

站内延伸：

- [Ollama Go SDK v0.40.22：流截断检测与 RAG 入库防污染实战](/ai/ollama-go-sdk-0-40-22-stream-truncation-rag-ingestion-2026)
- [Gemini 3.5 Flash + Go 集成实战](/ai/gemini-3-5-flash-go-integration-2026)
- [omxremote CVE-2026-160556 路径遍历 + os.Root 修复实测](/security/offensive/omxremote-cve-2026-160556-path-traversal-os-root-go-fix-2026)
- [Qdrant 1.21 PiPNN 建索引 + Go 实测 recall 代价](/dev/backend/golang/qdrant-1-21-pipnn-indexing-effort-go-benchmark-2026)
