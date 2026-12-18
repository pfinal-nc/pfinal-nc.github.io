---
title: Qdrant Golang 客户端实战：v1.20.5 Serverless 接入与重试语义修正（go-client 升级）
date: 2026-12-15 07:10:00
author: PFinal南丞
tags:
  - golang
  - qdrant
  - vector-database
  - grpc
  - serverless
description: qdrant go-client 48 小时内发了 v1.20.4 与 v1.20.5：前者加 Serverless 客户端，后者修重试在 deadline 上的错误归类。我用官方 1.20.3 服务端和假 gRPC 服务复现两处改动，给出连接池、批量写入的真实数字。
keywords:
  - qdrant golang
  - golang vector database
  - go-client v1.20.5
  - qdrant serverless
  - grpc retry
  - rag in golang
  - 向量数据库
  - go sdk 升级
  - 连接池调优
  - 版本兼容检查
---
# qdrant golang 客户端 v1.20.5：Serverless 接入与重试语义修正实测

上一个版本还没热乎，Qdrant 的 Go 客户端在 48 小时里连发了两个 tag。12 月 12 日的 v1.20.4 塞进来一个实验性的 Serverless 客户端，12 月 13 日的 v1.20.5 又改了重试拦截器在 context deadline 上的判断顺序。这两条都在 release notes 里各占一行，看起来都不像会出事的地方——但一个决定了你能不能连上托管实例，一个决定了限流时你的错误处理分支还认不认得那个错误。

这篇文章不转述 release notes，把两处改动都落到可跑的代码上：用官方 1.20.3 服务端做正面对照，用假 gRPC 服务端复现重试差异，再补上连接池与批量写入的实测数字。

## 一、背景：两个 tag，两件不同性质的事

先把时间线摆清楚，避免把三个版本的改动混成一锅。

| 日期 | 版本 | 变更要点 |
|---|---|---|
| 2026-11-27 | v1.20.3 | 不再把 legacy sparse / multi 向量误判成 dense；批量转换 `Value` 的分配优化；rate limit 拦截器克隆 `CallOption` 切片 |
| 2026-12-12 | v1.20.4 | 新增 `qdrant/serverless` 包（PR #160）；修正 `SkipCompatibilityCheck` 的注释 |
| 2026-12-13 | v1.20.5 | 重试退避超过 context deadline 时返回原始错误（PR #200）；`klauspost/compress` 1.18.7 → 1.20.2 |

v1.20.3 那条"误判"其实对一个有历史数据的库很致命：老版本会把 legacy 的稀疏向量或 multivector 当成普通 dense 向量去解释，生成的查询语义直接歪掉，而服务端不会报错，只是结果不对。如果你是从 1.19 之前的版本一路 `go get -u` 上来的，先确认一下集合里有没有 mixed 结构的向量。

v1.20.4 和 v1.20.5 则是两种完全不同的问题。前者是新增能力，后者是修一个静默的错误归类——后者更容易被忽略，因为它不报错、不改 API，只是让你的 `switch status.Code(err)` 走进 `default` 分支。

## 二、Serverless 客户端到底改了什么

`qdrant/serverless` 不是另起一套协议，它站在 `qdrant.Client` 上面，把两件云上必须成立、但自建环境不一定成立的前提强行钉死。

`NewClient` 的实现很短，逻辑全在这几行：

```go
func NewClient(config *qdrant.Config) (*Client, error) {
	cfgCopy := *config
	cfgCopy.Port = grpcPort   // 443
	cfgCopy.UseTLS = true
	cfgCopy.SkipCompatibilityCheck = true
	points, err := qdrant.NewClient(&cfgCopy)
	// 每个连接一个 Collections 客户端，轮询使用
	first := points.GetConnection()
	collections := []CollectionsServiceClient{NewCollectionsServiceClient(first)}
	for conn := points.GetConnection(); conn != first; conn = points.GetConnection() {
		collections = append(collections, NewCollectionsServiceClient(conn))
	}
	return &Client{points: points, collections: collections}, nil
}
```

对着这段代码，有几个推论可以直接验证，不需要真实的云端实例。

| 你传入的字段 | 实际生效值 | 怎么观测到的 |
|---|---|---|
| `Port: 6334` | 443 | `GetConnection().CanonicalTarget()` 返回 `dns:///127.0.0.1:443` |
| `UseTLS: false` | true | 连接本地明文 6334 的 Qdrant 时，请求走 TLS 握手指向 443 |
| `SkipCompatibilityCheck: false` | true | 对比同配置的普通客户端，`HealthCheck` 调用次数从 1 变成 0 |
| `PoolSize: 4` | 4 | 代码按连接池逐个建 `CollectionsServiceClient`，轮询取用 |

我把这三条在本机对着一个真实启动的 Qdrant 1.20.3 跑了一遍。普通客户端指 6334，`ListCollections` 正常返回；同样的 Config 喂给 Serverless 客户端，`CreateCollection` 直接死在 443 上：

```text
plain new err: <nil>
plain target     : dns:///127.0.0.1:6334
serverless new err: <nil>
serverless target : dns:///127.0.0.1:443
serverless CreateCollection: CreateCollection() failed: sl_probe: rpc error: code = Unavailable desc = connection error: desc = "transport: Error while dialing: dial tcp 127.0.0.1:443: connect: connection refused" (245µs)
plain ListCollections: [] err=<nil> (1.063ms)
```

245 微秒就失败了，因为它连的端口根本不是我给的那个。这条对写测试的人特别不友好：Serverless 客户端没有提供任何"指向别的端口"的入口。

`Config.getAddr()` 是 `fmt.Sprintf("%s:%d", host, port)`，只有当你传的是合法 IP 时才走 `net.JoinHostPort`，也没有解析 `host:port` 的兜底。所以想用 `Host: "127.0.0.1:9443"` 绕过固定端口是行不通的，拼出来是 `127.0.0.1:9443:443`。

再往下看一层，服务端版本校验被跳过也有代价。普通客户端的 `NewClient` 会先发一次 `HealthCheck` 拿服务端版本，规则是 major 必须一致、minor 差不超过 1；不满足就打一条 warn 日志。我用一个假服务端固定返回 `1.18.0`，实测输出是：

```text
WARN msg="Client version is not compatible with server version. Major versions should match and minor version difference must not exceed 1. Set SkipCompatibilityCheck=true to skip version check." clientVersion=v1.20.5 serverVersion=1.18.0
A 默认校验: 建连耗时=1.057ms health_check调用=1
B 跳过校验: 建连耗时=61µs   health_check调用=0
C serverless: 建连耗时=61µs health_check调用=0 target=dns:///127.0.0.1:443
```

建连耗时从 1.057 毫秒降到 61 微秒，差的就是那次 `HealthCheck` 往返。Serverless 客户端直接拿到这个收益，同时也拿到了它的副作用：云服务端做了大版本升级，你的客户端不会提醒你，只会在某个字段类型对不上的时候报一个看起来毫无关系的解码错误。

## 三、这套客户端能干什么，不能干什么

Serverless 客户端的 API 是普通客户端的一个子集，不是超集。我把 `serverless` 包里的方法全列出来对照了一遍：

| 能力 | Serverless 客户端 | 普通 `qdrant.Client` |
|---|---|---|
| 建集合 / 删集合 / 查集合 / 判断存在 | 有 | 有 |
| 列集合 | 只有分页版，靠 `OffsetToken` 翻页 | 一次列完 |
| 改集合参数 / 别名 / 快照 | 无 | 有 |
| 点操作（Query、QueryBatch、QueryGroups、Scroll、ScrollAll、Count、Facet、Upsert、Delete、SetPayload、UpdateBatch 等） | 全部代理给普通客户端 | 有 |

要点操作的请求结构完全复用，这是它最省事的地方：原来写的 `Upsert` 代码不用改，只需要换 client 的构造方式，并把集合相关的调用从 `CreateCollection(request)` 换成 `CreateCollection(ctx, name, config)` 这种更直白的签名。

集合配置那一层有个容易看漏的约定。`NewDenseVectors` 生成的是一个键为空字符串的 map：

```go
func NewDenseVectors(config *DenseVectorConfig) map[string]*DenseVectorConfig {
	return map[string]*DenseVectorConfig{"": config}
}
```

空键代表"未命名向量"，而点操作的默认向量名恰好也是空字符串。所以你如果在 Serverless 侧建了一个命名向量（比如 `text`），点操作里不带向量名就会报 `Not existing vector name`。命名向量要自己拼 map，`NewDenseVectors` 只负责最常见的单向量场景。

还有一条写在 `doc.go` 里、但很容易被当成注释忽略的限制：这个包生成的 proto 类型和 `qdrant-cloud-public-api` 的同名定义会撞注册表，官方要求同时引入时设置 `GOLANG_PROTOBUF_REGISTRATION_CONFLICT=warn`，否则启动就 panic。我本机引了 cloud 的 `account/v1` 包做验证，没有触发——因为它是不同的 proto 文件；这条属于"官方声明的约束，我未能复现全部组合"，上线前按文档设置环境变量最省事。

做上面这组对照时，本地服务端是最省事的做法：官方 release 直接给静态二进制，不需要 Docker，也不需要 Rust 工具链。

```bash
curl -sL -o qdrant.tgz \
  https://github.com/qdrant/qdrant/releases/download/v1.20.3/qdrant-x86_64-unknown-linux-musl.tar.gz
tar xzf qdrant.tgz && ./qdrant --version          # qdrant 1.20.3
QDRANT__STORAGE__STORAGE_PATH=/tmp/qdata QDRANT__TELEMETRY_DISABLED=true ./qdrant &
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:6333/   # 200
```

跑起来之后 gRPC 在 6334、REST 在 6333，`qdrant.NewClient` 直接可用。这一步的意义是提供一个"确定能连通"的基线：如果连普通客户端都失败，后面 Serverless 客户端的 443 报错就没有分析价值了。

## 四、重试语义：v1.20.5 修的是错误码被改写

第二个改动更隐蔽。改前的代码在决定"要不要退避"时，只拿服务端给的 `retry-after` 去和剩余 deadline 比：

```go
// v1.20.4
serverWait := retryAfter(err, trailer)
if deadline, ok := ctx.Deadline(); ok && time.Until(deadline) < serverWait {
	return err
}
backoff := max(rc.backoffDuration(attempt), serverWait)
timer := time.NewTimer(backoff)
select {
case <-ctx.Done():
	return ctx.Err()   // 这里把原始错误换成了 context 错误
case <-timer.C:
}
```

客户端自己的退避时间是带 full jitter 的指数退避，基数是 100ms、上限 5s，实际值可能在 0 到上界之间随机。当服务端没有下发 `retry-after`（比如直接 `Unavailable`），`serverWait` 是 0，这道检查等于没有。于是拦截器会睡进 deadline，`ctx.Done()` 触发，返回 `ctx.Err()`——调用方拿到的 code 变成 `Unknown`，而真正的 `ResourceExhausted` 消失了。

v1.20.5 把两行调了个顺序，用合并后的 `backoff` 去比 deadline，并且判定超过时直接返回原始错误：

```go
// v1.20.5
backoff := max(rc.backoffDuration(attempt), retryAfter(err, trailer))
if deadline, ok := ctx.Deadline(); ok && time.Until(deadline) < backoff {
	return err
}
```

我用一个假 gRPC 服务端（手写 `qdrant.Points` 的 `Scroll` handler，按配置返回状态码和 `retry-after`）分别跑两个版本，参数统一是 `MaxRetries: 3, BaseBackoff: 2s, MaxBackoff: 5s`：

| 场景 | v1.20.4 | v1.20.5 |
|---|---|---|
| ResourceExhausted，无 retry-after，deadline 1s | code=Unknown，1.000s，3 次 | code=ResourceExhausted，970ms，2 次 |
| Unavailable，无 retry-after，deadline 1s | code=Unknown，1.000s，3 次 | code=Unavailable，463µs，1 次 |
| ResourceExhausted，retry-after=5s，deadline 1s | code=ResourceExhausted，593µs，1 次 | code=ResourceExhausted，359µs，1 次 |
| 同上，deadline 30s | 15.005s，4 次 | 15.010s，4 次 |

最要命的是前两行。老版本不但把错误码改成了 `Unknown`，还硬睡到 deadline 才返回，延迟直接顶满；新版本在 `Unavailable` 那次只花 463 微秒就放弃，因为剩余时间连第一次退避都不够。

这也解释了一批"限流时日志里全是 Unknown"的现场。如果你的代码是这样写的：

```go
if status.Code(err) == codes.ResourceExhausted {
	// 退避、降级、打点
}
```

在 v1.20.4 上这段永远不会命中，因为错误在到达你手里之前已经被换掉了。升级之后行为会突然"变对"，反而可能暴露出之前被吞掉的限流流量。

第四行也值得看：两边都是 15 秒、4 次尝试。这说明 `retry-after` 的语义没变——它会把退避拉长到服务端要求的值（上限 30 秒），只是现在这个值被合并进 deadline 判断里一起考虑了。

## 五、连接池和批量写入，数字比直觉更朴素

客户端默认开 3 条连接，`PoolSize` 可调。我原本以为并发查询时池越大越好，实测并不成立。

环境是这台 2 核的机器，Qdrant 1.20.3 单进程，128 维、余弦距离、5000 条随机向量，40 个 goroutine 各打 100 次 `Query`（`limit=10`，不带 payload），每个池大小跑两轮：

| PoolSize | QPS（两轮） | p50 | p95 |
|---|---|---|---|
| 1 | 5851.6 / 5686.4 | 6.54 / 6.64 ms | 10.45 / 10.80 ms |
| 3（默认） | 5622.7 / 5569.2 | 6.72 / 6.66 ms | 11.83 / 11.92 ms |
| 8 | 5340.2 / 5353.1 | 7.10 / 7.17 ms | 12.35 / 12.34 ms |

`PoolSize=1` 反而最快，p95 也最低。gRPC 本身在单条 HTTP/2 连接上多路复用，瓶颈在这台 2 核机器的服务端 CPU，而不是连接数；每多一条连接，只是多一份上下文切换和内存带宽争抢。这个结论有前提：服务端只有 2 核、查询都是轻量 ANN。如果你在做大批量写入或服务端核数更多，池的价值会回来，别直接照抄。

批量写入的拐点则更明确。同样是 5000 条 128 维向量、`Wait=true`，换不同的批次大小：

| 批次 | 总耗时 | 吞吐 | 单批平均 |
|---|---|---|---|
| 50 | 144 ms | 34,811 点/s | 1.44 ms |
| 200 | 72 ms | 69,569 点/s | 2.87 ms |
| 1000 | 53 ms | 93,884 点/s | 10.65 ms |
| 5000 | 60 ms | 83,954 点/s | 59.56 ms |

从 50 到 1000，吞吐涨了 2.7 倍，几乎全是 RPC 次数减少带来的；再往上一次塞 5000 就不划算了，单批 59 毫秒里包含了服务端的索引构建与 WAL 落盘，反而比 1000 略慢。1000 附近是这个环境下的甜点，但换机器要重测。

## 六、生产落地：几件必须先确认的事

第一，**Serverless 客户端不是"换个 constructor"就完事**。它固定 443 + TLS、跳过版本校验、集合接口换签名，这三条都得在代码里显式处理。尤其是测试：你不能用本地 Qdrant 去跑它的集成测试，因为端口写死了，本机也通常没有权限绑 443。

第二，**把集合相关的调用单独抽一层**。点操作两边签名一致，集合操作不一致，最省心的做法是定义一个小接口，自建环境走 `qdrant.Client`、云上走 `serverless.Client`，而不是在业务代码里到处 `if serverless`。

第三，**重试要配，但别指望它兜住一切**。拦截器只对一元调用生效，且只重试 `Unavailable` 和 `ResourceExhausted`；`ScrollAll` 返回的是迭代器，内部按批拉取，不走这个拦截器。长扫描任务的重试得自己在循环里做。`retry-after` 上限 30 秒，服务端写 60 也只等 30。

第四，**升级到 v1.20.5 后，盯一下 Unknown 的比例**。如果监控里 `Unknown` 的错误数明显下降、`ResourceExhausted` 上升，那不是新出了问题，是之前被改写的错误终于露出了真面目，限流策略该跟着调。

第五，**别为了"现代化"把池开大**。先按默认 3 跑，用 p95 和 QPS 说话；2 核服务端的实测已经说明，多加连接只会让尾延迟变差。

第六，**版本兼容检查在云上是关掉的**。云服务端升级不会通知你，所以至少把客户端的 `go.mod` 版本和一次冒烟测试写进 CI，别等到某个 `Upsert` 报解码错才发现两边差了三个 minor。

## 参考资料

- [qdrant/go-client v1.20.4 Release](https://github.com/qdrant/go-client/releases/tag/v1.20.4)
- [qdrant/go-client v1.20.5 Release](https://github.com/qdrant/go-client/releases/tag/v1.20.5)
- [qdrant/go-client PR #160：Add support for Qdrant Serverless](https://github.com/qdrant/go-client/pull/160)
- [qdrant/go-client PR #200：Return the error when retry backoff runs past the context deadline](https://github.com/qdrant/go-client/pull/200)
- [qdrant/go-client 源码：qdrant/serverless](https://github.com/qdrant/go-client/tree/master/qdrant/serverless)
- [Qdrant 1.20.3 Release](https://github.com/qdrant/qdrant/releases/tag/v1.20.3)

站内延伸：[Go 向量检索实战：pgvector、VectorChord、Qdrant 三方对比与 RAG 接入](/dev/backend/golang/go-vector-search-pgvector-qdrant-rag-2026)、[Go 1.27.5 安全更新实测](/dev/backend/golang/go-1-27-5-cve-2026-97050-json-memory-amplification-triage-2026)、[Golang 专题总览](/dev/backend/golang)。
