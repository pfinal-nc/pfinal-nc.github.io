---
title: "Go 1.28 sync.Counter 实战：分片计数器把锁竞争压到 2.8ns"
date: 2026-12-19 07:30:00
author: PFinal南丞
tags:
  - golang
  - concurrency
  - performance
  - metrics
keywords:
  - Go 1.28
  - sync.Counter
  - Go 分片计数器
  - atomic.Int64
  - mutex 锁竞争
  - GOMAXPROCS
  - 伪共享 false sharing
  - Prometheus 指标
  - string(int) 编译错误
category: dev/backend/golang
description: "Go 1.28 新增 sync.Counter：按 P 分片的并发累加器，写多读少时稳压 atomic、甩开 mutex。本文拆开 procPin 与 cache line 分片实现，实测吞吐、读取代价与内存账，并给出拷贝共享分片、GOMAXPROCS 扩容、string(int) 编译失败等六个坑的复现。"
---

Go 1.28 还没正式发布，但 RC1 已经在 12 月 18 日挂上了 dl.google.com。这类 RC 阶段最值得盯的不是语言语法，而是标准库里那种"以前只能自己造、现在官方给了"的东西。这次是 `sync.Counter`。

先说结论：如果你线上有一批被 `sync.Mutex` 包着的 QPS 计数器、错误计数、连接数，Go 1.28 里换成 `sync.Counter` 是稳赚的；但如果这些计数被用来做限流、计费、对账，别动——它读到的是近似值。

站内之前把 1.28 的五个大特性拼过一张升级地图（[Go 1.28 全景](/dev/backend/golang/go-1-28-overview-2026)），cgo 脱钩、Green Tea GC、泛型容器那些都在里面。这篇只钻一个点：一个计数器，为什么需要分片。

## 一、RC1 放出来之后，会咬人的其实是两件事

1.28 的 draft release notes 里，语言层面只有两条改动，一条变宽松、一条变严格：

- 复合字面量只要赋值上下文能推出类型，就可以省掉类型：`var p Point = {}` 这种写法以前只在数组、切片、map 字面量里合法。
- **整数转字符串收紧了**。只有底层类型是 `byte` 或 `rune`，或者本身是无类型 rune 常量时才合法。`string(97)` 现在直接编译失败。

标准库层面的改动更多，但绝大多数是"加了新包"，不影响存量：新的 `simd`/`simd/archsimd`、`go/types/exportdata`、`net/http` 里 `Request.Query`/`PostForm` 拆分、`regexp` 一串迭代器方法、`Transport` 重写连接池。

真正会让存量服务行为变化的，是这两个：

| 改动 | 影响谁 | 危险等级 |
| --- | --- | --- |
| `string(int)` 编译失败 | 任何 go.mod 升到 `go 1.28` 的项目 | 高（编译期就炸，好排查） |
| `sync.Counter` 可用 | 高频更新的计数器持有者 | 低（可选 API，不改存量） |
| `Transport` 连接池重写 | 长连接多、依赖 `MaxIdleConns` 的服务 | 中（连接数统计口径变了） |
| `encoding/json` 与 `json/v2` 的 omitempty 语义分叉 | 混用两个包的序列化 | 中（字段悄悄丢） |

前两条是这篇要讲的。`string(int)` 那条后面第六节给复现命令，它属于"升级前必须先扫一遍"的类型。

## 二、sync.Counter 怎么做到的：pin 到 P，一人一条 cache line

源码就在 `src/sync/counter.go` 和 `counter_stripe.go` 里，加起来不到三百行。核心的 `Add` 只有五行：

```go
func (c *Counter[T]) Add(delta T) {
	// Pinning to a P ensures no other goroutine writes to the
	// returned shard until we unpin, so the load need not be atomic.
	pID := runtime_procPin()
	n := c.cache.get(pID)
	newVal := *(*T)(unsafe.Pointer(n)) + delta
	// Store atomically so concurrent Value loads cannot tear or race.
	atomic.StoreUint64(n, *(*uint64)(unsafe.Pointer(&newVal)))
	runtime_procUnpin()
}
```

三个动作，每个都有讲究：

1. **`runtime_procPin()` 把当前 goroutine 钉在一个 P 上**，返回 P 的编号。钉住期间别的 goroutine 抢不到这个 P，所以这片分片只有自己在写，读可以用普通内存读，不必 atomic。
2. **`c.cache.get(pID)` 拿到本 P 专属的槽位**。槽位不是随手分配的，`counter_block.go` 里按 cache line 对齐：一个 block 正好 64 字节、装 8 个 uint64，每个 P 独占一条 cache line。这一步是为了躲**伪共享**——如果两个 P 的计数器落在同一条 cache line，它们会互相把对方的缓存行弄失效，分片等于白分。
3. **写的时候仍然用 `atomic.StoreUint64`**。原因写在注释里：写的人是独占的，读的人不是。`Value()` 可以随时并发调用，不加 atomic 会读到撕裂的 64 位值。

`Value()` 的代价也是明白的：

```go
func (c *Counter[T]) Value() T {
	var sum T
	s := &c.cache
	stripeCap := s.cap()
	block := unsafe.Slice(s.block.Load(), stripeCap)
	for i := range stripeCap {
		n := block[i]
		v := atomic.LoadUint64(n)
		sum += *(*T)(unsafe.Pointer(&v))
	}
	return sum
}
```

把 GOMAXPROCS 个分片挨个 atomic load 一遍再加起来，所以文档写明"代价与 GOMAXPROCS 成正比"。这决定了它的适用面：写多、读少。反过来的场景（每次请求都读、偶尔写）用它纯亏。

还有一条藏在文档里、特别容易忽略的话：**`Add` 不是内存栅栏**。它不能用来发布其他数据。想用"计数器归零了说明前面的初始化都完成"这种写法，早晚出事。

## 三、最省事的用法：把 mutex 保护的指标换掉

线上最常见的写法是这样，一个 `Metrics` 结构、一个 mutex、几个 int64：

```go
type Metrics struct {
	mu      sync.Mutex
	reqs    int64
	errs    int64
	latency int64 // 微秒累计
}

func (m *Metrics) IncReq() {
	m.mu.Lock()
	m.reqs++
	m.mu.Unlock()
}
```

换成 `sync.Counter` 之后，锁直接不要了，零值即可用，不用初始化：

```go
type Metrics struct {
	reqs    sync.Counter[int64]
	errs    sync.Counter[int64]
	latency sync.Counter[int64]
}

func (m *Metrics) IncReq()   { m.reqs.Add(1) }
func (m *Metrics) Observe(us int64) { m.latency.Add(us) }

// Prometheus 拉取时读
func (m *Metrics) Handler(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintf(w, "reqs_total %d\nerrs_total %d\nlatency_us_sum %d\n",
		m.reqs.Value(), m.errs.Value(), m.latency.Value())
}
```

三点注意：结构体要传 `*Metrics`，别传值（下一节实测会看到传值意味着什么）；`Value()` 每次调用都遍历全部分片，别在请求热路径里反复读同一个计数器；浮点计数器可以，但金额别用它，累加顺序不定。

## 四、实测：2 核机器上三个实现的真实数字

环境是 2 核 4GB 的 Linux 云主机，Go 1.28rc1，每个 goroutine 各跑 20 万次 `Add(1)`，取总耗时除以总操作数。数字是单次运行的实测值，不是估算。

**Add 吞吐（ns/op，越小越好）**

| goroutines | atomic.Int64 | Mutex+int64 | sync.Counter |
| --- | --- | --- | --- |
| 1 | 2.45 | 4.99 | 5.80 |
| 2 | 3.42 | 7.04 | 3.99 |
| 4 | 3.26 | 11.02 | 2.99 |
| 8 | 3.37 | 10.38 | 2.70 |
| 32 | 3.32 | 11.15 | 2.82 |

读法有三层：

- **单 goroutine 时 Counter 最慢**（5.80ns），因为它每次多做两次 `procPin/procUnpin`，还要多算一次分片下标。这是纯开销，没有收益。
- **从 2 个 goroutine 起就反超了**：Counter 稳定在 2.7–3.0ns，atomic 卡在 3.3–3.4ns 上不去，mutex 直接翻到 11ns。
- **goroutine 数量翻 16 倍，Counter 几乎不动**。这正对上文档那句"same cost regardless of how many concurrent goroutines"。注意它只在 P 数量够的前提下成立——分片数是 GOMAXPROCS，goroutine 再多也只是分到有限的几片。

这里有个反直觉的地方值得说清：2 核机器上 `atomic.Int64.Add` 并没有像很多人想的那样崩掉，只从 2.45 涨到 3.3ns。因为只有 2 个核心真的同时在跑，缓存行在两个核之间来回弹的次数有限。**核心数越多，atomic 的拐点越难看**，64 核上单个热点 atomic 掉到几十 ns 是常事，而 Counter 的分片数跟着 GOMAXPROCS 涨，写的人永远能分到一片。所以这张表不能外推成"atomic 也行"——它只在 2 核上"还行"。

**Value 读取代价（ns/次，200 万次取平均）**

| GOMAXPROCS | Counter.Value | atomic.Load | Mutex 读 |
| --- | --- | --- | |
| 2 | 1.73 | 0.55 | 4.47 |
| 8 | 3.33 | 0.56 | 4.44 |
| 64 | 20.24 | 0.60 | 4.35 |

这条曲线是直的：分片数 ×2 大约翻倍，64 片时 20ns。也就是说在 64 核机器上，一个 Counter 的读取代价是 2 核的 12 倍。它仍然比 mutex 便宜（4.35ns），但已经不适合"每处理一个请求就读一次"的用法。我的经验线是：**读的频率超过写的 1/50，就老老实实换回 atomic 或者定期快照**。

## 五、扩容与内存：GOMAXPROCS 一动，账就变

`sync.Counter` 的分片不是天生就满的。零值 Counter 的 `stripeCap` 是 0，第一次 `Add` 才走慢路径扩容；扩容目标就是当前的 GOMAXPROCS。所以运行中调 GOMAXPROCS（1.28 之前引入的容器 cgroup 自动更新 GOMAXPROCS 会让这件事在容器里自然发生）会让下一次 `Add` 变贵：

```
首次 Add（触发 stripe 扩容）耗时: 4.116µs
扩容后 1000 次 Add 平均: 13ns
最终值: 1002
```

4.1µs 是一次性的，之后的 13ns 才是稳态。13ns 比上表的 2.8ns 高，是因为我把 GOMAXPROCS 从 2 直接拉到 64：分片变多、槽位地址分散，procPin 之后要跳的缓存行更多。这是刻意的极端值，只为说明"分片数变了，稳态成本也跟着变"。

慢路径还有一处细节：扩容要先 `runtime_procUnpin()` 再去拿 `s.mu`，拿完锁重新 pin，**pID 可能已经变了**，所以源码里 `continue` 跳回去重新取分片。自己实现分片计数器时漏掉这一步，就会往错误的分片上写。

内存账更容易被忘。1000 个 Counter 的额外分配量：

| GOMAXPROCS | 1000 个 Counter 额外分配 | 每个 Counter 平均 |
| --- | --- | --- |
| 2 | 192,576 B | 192.6 B |
| 8 | 288,576 B | 288.6 B |
| 64 | 1,272,688 B | 1,272.7 B |

按 GOMAXPROCS 线性增长：2 核时一个计数器 192 字节（slice 头 + 2 个指针），64 核时 1272 字节。单个服务几十个计数器无所谓，但如果你按租户、按路由、按上游各建一个计数器（几百上千个），64 核机器上光这块就是 1MB 起——而且这些槽位来自一个**全局共享的 block 池**（`countBlocksActive`），进程里所有 Counter 共用同一批 cache line 分配，不是各建各的。好处是不碎，坏处是一个进程内的计数器数量增长会体现在这块全局池的扩容上，`pprof` 里看到的是它，查起来容易懵。

## 六、六个会咬人的坑

**坑一：拷贝不报警，拷贝后共享同一批分片。** 这是最阴的一个。`sync.Mutex` 被拷贝时 `go vet` 的 copylocks 会拦（"passes lock by value"），但 `sync.Counter` 里没有 `Lock` 方法，`copylocks` 只认 `Locker` 接口，**完全不检查它**。我实测了一把：

```go
var a sync.Counter[int64]
a.Add(10)
b := a // 编译器不拦，vet 也不拦
b.Add(5)
fmt.Println("a:", a.Value(), "b:", b.Value()) // a: 15 b: 15
```

拷贝出来的是 `stripe`（两个 atomic 字段 + 一把 mutex），`block` 指针指向同一批槽位，所以写 `b` 等于写 `a`。文档只说了一句"A Counter must not be copied after first use"，没有任何工具会提醒你。**结构体里放 Counter 时，一律用指针传；map 的 value 别放 Counter 值类型，取出来就是拷贝。**

**坑二：Value 读到的是近似值，而且不是栅栏。** 并发跑 20ms，停下那一刻读到 2,124,626，等 goroutine 全部退出后是 2,124,635，差 9 次。做限流、做配额、做对账，必须自己加同步（等所有写者退出、或用 channel 收口），否则会少算。`Value` 也不会同步它之前的内存写，别拿它当归零信号。

**坑三：单 goroutine 场景纯亏。** 5.80 vs 2.45ns，多出一倍多的开销。如果是串行写的计数器（比如单 worker 里的统计），用 atomic 或干脆裸 int64 更好。

**坑四：分片数受 GOMAXPROCS 限制，不是"写多就无限快"。** 2 核机器上开 32 个 goroutine，Counter 也只分到 2 片，同一时刻最多 2 个 goroutine 真在写，其余在等 P。理论收益的上限就是核数。

**坑五：float64 的累加顺序不定。** 文档明说"additions are accumulated in arbitrary order, so rounding and overflow may differ from sequential addition"。做延迟分位统计、做金额累加，用它就是把误差写进业务。

**坑六：升级 go.mod 到 1.28 之后 `string(int)` 直接编译失败。** 这条和 Counter 无关，但同一批升级里必然撞上：

```bash
# go.mod 里写 go 1.28 时
$ go build ./...
./a.go:3:40: cannot convert n (variable of type int) to type string:
  argument must have type byte or rune with go1.28 or later

# 把 go.mod 降回 go 1.27，同一份代码能编过
$ sed -i 's/go 1.28/go 1.27/' go.mod && go build ./... && echo ok
ok
```

注意报错是按 **文件的语言版本**判的，不是按工具链版本。所以升级顺序应该是：先 `go vet` 扫一遍 `stringintconv`（或者跑新加的 `modernize` analyzer，它会建议改成 `string(rune(x))` 或 `fmt.Sprintf("%c", x)`），把转换全修掉，再动 go.mod 的版本号。反过来做，CI 会在你改版本号那一刻整片红。

## 七、怎么判断该不该换

给一张决策表，照着填就行：

| 场景 | 建议 | 理由 |
| --- | --- | --- |
| QPS/错误码/连接数，多个 goroutine 高频自增 | 换 `sync.Counter` | 写多读少，正是它的设计目标 |
| 每请求读一次计数器 | 不换，用 atomic | Value 代价随 GOMAXPROCS 线性涨 |
| 限流、配额、计费 | 不换 | 近似读 + 非栅栏，数值不可信 |
| 需要"读到就一定是准的" | 不换 | 靠外部同步收口，成本比省下的锁更高 |
| 计数器数量成百上千 | 换之前先算内存 | 64 核上每个约 1.2KB |
| 单线程统计 | 不换 | 单 goroutine 下它比 atomic 慢一倍 |

如果你正在做容器里的指标采集，`Value` 的 GOMAXPROCS 依赖还会和 cgroup 配额打架：容器 CPU limit 变化会自动改 GOMAXPROCS，分片跟着长，读取代价跟着涨。这块和 [gopsutil 读容器指标踩过的坑](/dev/backend/golang/gopsutil-cgroup-v2-container-metrics-calibration-2026)是同一条线的事——采集口径和运行时口径必须对齐，否则你看到的 CPU 数和 Go 看到的 P 数永远对不上。

更多 Go 侧的并发与运行时实测，都在 [Golang 专题](/dev/backend/golang) 里。

## 参考资料

- [Go 1.28 Release Notes（draft，含 sync.Counter 与 string(int) 条目）](https://go.dev/doc/go1.28)
- [pkg.go.dev: sync.Counter](https://pkg.go.dev/sync#Counter)
- [issue #3939: string(int) 转换收紧的讨论](https://github.com/golang/go/issues/3939)
- [Go 1.28rc1 下载页](https://go.dev/dl/#go1.28rc1)
- [源码：src/sync/counter.go 与 counter_stripe.go](https://github.com/golang/go/tree/master/src/sync)
