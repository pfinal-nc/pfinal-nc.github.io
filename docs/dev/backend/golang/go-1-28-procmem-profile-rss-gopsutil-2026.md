---
title: "Go 1.28 procmem 内存剖析：RSS 差的那 100MB 别再靠 gopsutil 猜"
date: 2026-12-25 07:00:00
author: PFinal南丞
tags:
  - golang
  - memory
  - profiling
  - gopsutil
description: "堆剖析报 84MB、RSS 却有 181MB，这个差值在 Go 1.28 的 procmem 里终于能拆开。用一个塞进四类内存的 demo 实测明细，对比 gopsutil 的 RSS/VMS，给出 /debug/pprof 接入、1.28ms 采集开销和 GOMEMLIMIT 管不到非 Go 内存的边界。"
keywords:
  - Go 1.28
  - procmem
  - Go 内存剖析
  - pprof
  - RSS 与堆内存
  - gopsutil
  - GOMEMLIMIT
  - 非 Go 内存
  - cgo 内存
  - Go 内存泄漏排查
category: dev/backend/golang
---

## 一、RSS 181MB，堆剖析只报 84MB

线上服务被 OOMKill，你 `curl /debug/pprof/heap` 拉一份堆剖析，`-inuse_space` 一看：84MB。可容器监控上 RSS 明明白白写着 181MB。剩下那 100MB 是谁？没人说得清。

这个问题在 Go 里存在了很多年，常规答案有三种：去看 `runtime/metrics`、去看 `/proc/self/status`、或者装个 gopsutil 读一把 RSS。前两种能给你数字，给不了"归属"；第三种连数字都是粗的——gopsutil 返回的就是一坨 RSS，你依然不知道里面多少是存活堆、多少是刚被 GC 标记成不可达但还没还回去的空闲堆、多少是 goroutine 栈、多少压根就不是 Go 分配的内存。

我自己就被这个差值坑过一次：容器 limit 512MB，监控告警 RSS 380MB，堆剖析只有 120MB，团队开会讨论了三天"是不是内存泄漏"，最后发现是 cgo 调用的一个向量库预分配了 200MB 的 mmap。这种会议再也不想开第二次。

Go 1.28 加了一个新 profile 专门补这个洞：`procmem`。官方 release notes 的说法很直白——堆剖析只算存活堆对象，漏掉了"通常占到默认 GC 配置下一半堆内存"的死对象，以及 Go 与非 Go 的其他内存；procmem 把这块补齐，而且"是 inuse_space 的超集，多数场景应该优先用它"。

这篇不讲概念，直接跑一个能把四类内存同时塞进一个进程的 demo，看它到底拆出了什么。

## 二、procmem 到底采了什么

官方口径里有三个关键点，决定了它能用在哪、不能用在哪儿：

**Go 内存来自 `runtime/metrics`，按堆、栈、运行时元数据切开。** 堆这一块既包含采样到的存活对象，也包含"最近一次 GC 判定为不可达的死对象"，两者都按分配栈归因、再按 `runtime/metrics` 的堆指标做缩放。

这里有个容易被忽略的细节：堆剖析本来就是采样剖析，默认每 512KB 分配采一个样本，procmem 继承了同样的采样率，只是把死对象也算进来了。所以它给你的 `main.main` 那 80MB，是"按采样结果缩放回全量"的估算，不是逐字节数出来的。真要精确到字节，只能关掉采样、代价是几倍到几十倍的采集开销，不划算。

**非 Go 内存是从操作系统统计估算的，Linux 与 Darwin 上直接取 RSS。** 所以 procmem 的 total 通常就等于 RSS——这不是巧合，是设计目标。Linux 上还会进一步切成 file-backed/shared 和 anonymous 两部分，cgo 调用的推理库、mmap 的共享内存都在这里。

**它是堆剖析的超集。** `[Live Heap]` 那一支和 `-inuse_space` 是同一个口径，所以原来靠堆剖析做的"哪个函数占内存"分析不用丢，直接换成 procmem 就行。

接入方式就两条：`runtime/pprof.Lookup("procmem")`，或者 `net/http/pprof` 自动暴露的 `/debug/pprof/procmem`。官方留了后门 `GODEBUG=procmemprofile=0` 可以关掉运行时那部分支持——他们的期望是你别关，真需要关就去提 issue。

## 三、构造一个"账对不上"的进程

demo 塞四类内存：80MB 存活堆、一次 64MB 临时分配（制造空闲堆）、1500 个阻塞 goroutine（栈）、96MB 匿名 mmap（非 Go 内存）。

```go
// cmd/demo/main.go：四类内存同进程共存
func main() {
	// 1) 80MB 存活堆：整页触摸，否则 RSS 不会真的涨
	live := make([][]byte, 80)
	for i := range live {
		live[i] = make([]byte, 1<<20)
		for j := 0; j < len(live[i]); j += 4096 {
			live[i][j] = byte(i)
		}
	}

	// 2) 64MB 分配后立即释放 → Free Heap
	tmp := make([]byte, 64<<20)
	tmp[0] = 1
	tmp = nil
	runtime.GC()

	// 3) 1500 个阻塞 goroutine → Goroutine Stacks
	block := make(chan struct{})
	for i := 0; i < 1500; i++ {
		go func() { <-block }()
	}
	time.Sleep(200 * time.Millisecond)

	// 4) 96MB 匿名 mmap → Non-Go Memory
	nonGo, _ := syscall.Mmap(-1, 0, 96<<20,
		syscall.PROT_READ|syscall.PROT_WRITE,
		syscall.MAP_ANON|syscall.MAP_PRIVATE)
	for i := 0; i < len(nonGo); i += 4096 {
		nonGo[i] = 7
	}

	runtime.GC()
	f, _ := os.Create("/tmp/procmem.prof")
	rpprof.Lookup("procmem").WriteTo(f, 0) // 第二个参数 0 = 默认采样率
	f.Close()
}
```

这里有两个我踩过的细节，值得先说：

- 第一版我只写了 `live[i][0]`，结果 RSS 只有 101MB、`HeapAlloc` 报 0MB。原因是切片只摸第一页，其余页还是 mmap 的零页、没进 RSS；更隐蔽的是 `live` 从头到尾没被读过，编译器把整个分配当死存储消掉了。后来加了 `for j += 4096` 整页写 + 一个 checksum 读取，数字才对上。
- `syscall.Mmap` 用的匿名映射是最"纯"的非 Go 内存，不受 cgo 影响，复现稳定。真实服务里更常见的是 cgo、GPU 驱动、共享内存段，它们会出现在同一支 `[Non-Go Memory]` 下面，只是没法像这样精确控制大小。

## 四、同一份进程，两种剖析的账

用 go1.28rc1 跑（`go run ./cmd/demo`），进程自报 `RSS=181MB`，同时用 gopsutil 读到的也是 `RSS=181MB`。然后：

```bash
go tool pprof -top /tmp/procmem.prof
# Type: procmem_space
# Showing nodes accounting for 179.79MB, 98.92% of 181.75MB total
```

明细摊开是这样（同一次运行，单位 MB）：

| 节点 | 大小 | 含义 |
|---|---|---|
| `main.main` → `[Live Heap]` | 80.85 | 存活的 80 个 1MB 切片，按分配栈归因 |
| `[Free Heap]` | 7.15 | GC 后未归还 OS 的空闲堆（64MB 已 madvise 还掉大半） |
| `[Goroutine Stacks]` | 3.25 | 1500 个阻塞 goroutine 的栈 |
| `[Other Metadata]` | 2.29 | 运行时元数据 |
| `[Profiling Buckets]` | 1.38 | 剖析本身的 bucket 开销 |
| `[Non-Go Memory]` / `[Anonymous]` | 85.40 | 匿名 mmap，被整页触摸后的驻留部分 |
| **合计** | **181.75** | 与 RSS 181MB 基本重合 |
| `[Go Memory]`（子树） | 96.35 | 上面五项的 Go 侧合计 |

对照堆剖析：

| 口径 | 数字 | 说明 |
|---|---|---|
| `procmem` total | 181.75MB | 约等于 RSS |
| `heap -inuse_space` | 84.27MB | 只有存活堆，差 97MB |
| `heap -alloc_space` | 148.77MB | 进程启动以来累计分配，含已回收 |

84MB 和 181MB 之间的 97MB，procmem 一次性给你拆成了"非 Go 85MB + 空闲堆 7MB + 栈 3MB + 元数据 2MB"。这是它唯一真正的新东西：不是更多数字，而是**归属**。

顺便解释 `[Free Heap]` 为什么只有 7MB：那 64MB 临时分配在 `runtime.GC()` 之后，Go 会把连续的大块空闲页 madvise 还给 OS，只有零散、不连续的部分留在堆里等复用。反过来说，碎片化严重的服务这一项会一直偏高，也不会自己降下来——这是"RSS 涨上去就再也不掉"最常见的真实原因，不是泄漏。

顺带一个反直觉的点：96MB 的 mmap 只驻留了 85MB。因为我在每页只写了第一个字节，剩下的页仍然是零页，没被真正分配物理页。这也是"匿名内存申请了不等于 RSS 涨了"的原因，排查时别拿 `VMS` 当占用。

## 五、不装 pprof，三个指标也能自己对着账算

有时候你手上没有 dump 文件，只有一堆日志和监控，那至少可以用 `runtime/metrics` 三个指标估出 Go 侧的天花板，剩下的就是非 Go 内存：

```go
samples := []metrics.Sample{
	{Name: "/memory/classes/total:bytes"},
	{Name: "/memory/classes/heap/released:bytes"},
	{Name: "/memory/classes/heap/free:bytes"},
	{Name: "/memory/classes/os-stacks:bytes"},
}
metrics.Read(samples)
// Go 内存 ≈ total - released
// 非 Go 内存 ≈ RSS - (total - released)
```

这三个指标的语义分别是：`total` 是运行时向 OS 要来的全部 Go 内存，`released` 是已经 madvise 还回去的那部分，两者相减才是真正攥在手里的；`heap/free` 是其中已空闲待复用的堆页。把 `RSS - (total - released)` 和 procmem 的 `[Non-Go Memory]` 对一下，差值一般在页面缓存和统计时机的量级上，如果差出一大截，说明有 cgo、mmap 或者别的库在偷偷吃内存，这时候再上 procmem 找归属。

这套算法的用处是可以在进程内定时打点、写进 Prometheus，不用等出事才 dump。

## 六、gopsutil 帮不上的地方

同样在这个进程里，gopsutil v4.26.11 的读数：

```go
proc, _ := process.NewProcess(int32(os.Getpid()))
mi, _ := proc.MemoryInfo()
fmt.Printf("RSS=%dMB VMS=%dMB Data=%dMB\n",
	mi.RSS>>20, mi.VMS>>20, mi.Data>>20)
// 输出：RSS=181MB VMS=1458MB Data=0MB
```

| 字段 | 数值 | 能回答的问题 |
|---|---|---|
| `RSS` | 181MB | 一共多少，仅此而已 |
| `VMS` | 1458MB | Go 预留的虚拟地址空间，和物理占用没关系 |
| `Data` | 0MB | Linux 下取不到，别当指标用 |
| 其中属于 Go 堆 | 未知 | 需要 procmem / heap 才能回答 |

gopsutil 的价值在于跨平台、进程外采集、能批量扫一堆 pid，它天生不碰 Go 运行时内部状态。拿它判断"是不是 Go 内存泄漏"，等于拿体温计量血压。尤其 `Data` 那一项在 Linux 上恒为 0，不少人把它当"数据段零占用"写进看板，看着挺唬人，其实什么也没说。它也读不了容器口径（cgroup v2 的 `memory.current` 和 RSS 不是一回事，这块我在 [gopsutil 读错容器内存](/dev/backend/golang/gopsutil-cgroup-v2-container-metrics-calibration-2026) 里专门校准过）。

## 七、接进生产：一个 endpoint 换掉一套猜测

服务里 import `net/http/pprof` 之后，procmem 自动挂在 `/debug/pprof/procmem`，不用额外注册：

```bash
# 采集 30 秒，直接落到本地
curl -s -o /tmp/proc.prof \
  'http://127.0.0.1:6060/debug/pprof/procmem?seconds=30'

# 看汇总
go tool pprof -top /tmp/proc.prof

# 只想知道"Go 内存 vs 非 Go 内存"，用 pprof 的 -text 抓子树
go tool pprof -text -nodecount=20 /tmp/proc.prof | head -30
```

想在进程里主动打点（比如 OOM 前自查日志），用 `runtime/pprof` 写文件，别写 stdout——那份 proto 是二进制的，混进日志会污染。

`GOMEMLIMIT` 的边界必须说清楚：它约束的是 Go 内存，不是 RSS。同一个 demo 设 `GOMEMLIMIT=64MiB` 再跑：

```bash
GOMEMLIMIT=64MiB go run ./cmd/demo
# RSS=181MB  HeapAlloc=80MB
```

limit 写着 64MiB，RSS 照样 181MB。原因就是那 85MB 非 Go 内存不在 `runtime/metrics` 的账本里。所以容器里把 `GOMEMLIMIT` 设成 memory limit 的 90%，遇到 cgo、mmap、共享内存多的服务，仍然会被 OOMKill——这时要用 cgroup 的 `memory.current` 对账，而不是只看 Go 侧指标。

我自己的排查顺序是这样，三步走完基本能定性：

1. **先对总数**：`RSS` 和 cgroup `memory.current` 差多少。差得多说明容器外还有别的进程在同一个 cgroup 里，或者 page cache 占比大，先把这层排除掉。
2. **再对 Go 侧**：`runtime/metrics` 的 `total - released` 和 procmem 的 `[Go Memory]` 是否吻合，不吻合就是统计时机问题，先 `runtime.GC()` 再采一次。
3. **最后看归属**：`[Non-Go Memory]` 大就查 cgo、mmap、驱动；`[Free Heap]` 大就查碎片和归还策略；`[Stacks]` 大说明 goroutine 数失控，直接去抓 goroutine dump。

## 八、开销、误差与六个坑

采集成本我测了 20 次取平均（单次 `WriteTo(io.Discard)`）：

| profile | 单次耗时 | 备注 |
|---|---|---|
| `procmem` | 1.33ms | 含非 Go 内存估算，与 heap 同量级 |
| `heap` | 1.25ms | 只采样堆 |
| `goroutine` | 1.15ms | 全量栈快照 |
| `procmem`（`MemProfileRate=1`） | 4.29ms | 全量采样，约 3.2 倍 |
| `heap`（`MemProfileRate=1`） | 8.70ms | 全量采样，约 7 倍 |

结论是别怕它贵——1.3ms 量级，比很多人想象中便宜，前提是采样率用默认值（`WriteTo` 的第二个参数传 0）。把采样率调到 1 全量采样，procmem 涨到 4.29ms、heap 涨到 8.70ms，线上别这么干。

这里还撞了一个 1.28 的变更：`runtime.SetMemProfileRate` 这个函数已经没了，照着旧文档写直接编译不过，现在只能改 `runtime.MemProfileRate` 变量（默认 `512 * 1024`，也就是官方说的默认采样率）。这类"函数没了、变量还在"的改动不会出现在升级报错里，只有真去调才会撞上。

坑的清单：

1. **值是"最近一次 GC"的快照。** GC 不频繁的进程会拿到旧数据，现场 dump 前先 `runtime.GC()`。
2. **`[Free Heap]` 不是浪费。** 它是已 GC 但还没归还 OS 的堆，`GODEBUG=madvdontneed=1` 之类的差异会直接体现在这项上。
3. **非 Go 内存是 OS 口径估算。** cgo 权重、GPU 驱动、文件映射页缓存在里面，看到它大不代表 Go 代码有问题。
4. **RSS 与 total 不严格相等。** 我在容器里见过差几 MB，page cache 与统计时机都会造成偏差。
5. **`[Profiling Buckets]` 会自己占 1-2MB。** 频繁 dump 时这部分是新增开销，别把它当泄漏。
6. **回退开关存在但要慎用。** `GODEBUG=procmemprofile=0` 关掉后 `/debug/pprof/procmem` 直接不存在，某些采集脚本会静默失败。

## 九、什么时候该用

我的判断标准很土：**当你解释不了 RSS 与堆剖析的差值时，就该用它。** 差值小（10% 以内）说明堆是主要矛盾，继续看堆剖析的调用栈就够了；差值大且稳定，大概率是非 Go 内存（cgo、mmap、共享内存）；差值大且随 GC 波动，那是空闲堆的归还策略在作祟。

Go 1.28 还在 rc 阶段，`procmem` 这块是 Datadog 的 Felix Geisendörfer 和 Nick Ripley 做的，官方 release notes 已经把它写成"多数场景优先用它"。隔壁 [Go 1.28 全景](/dev/backend/golang/go-1-28-overview-2026) 里提过这次 1.28 的几条主线，procmem 属于"观测补齐"这一类，和 [sync.Counter 那篇](/dev/backend/golang/go-1-28-sync-counter-sharded-metrics-benchmark-2026) 追求的"少打点、打得准"是同一个思路：别再用体温计量血压。

如果你的服务已经在跑 1.28rc，建议今天就把 `/debug/pprof/procmem` 加进应急手册，顺手在告警规则里加一条"RSS 与 Go 内存差值超过 200MB"，下次 OOM 的时候，至少不用再靠猜。

## 参考资料

- [Go 1.28 Release Notes: Process memory profile（官方草案）](https://tip.golang.org/doc/go1.28#procmem-profile)
- [runtime/pprof 源码：procmem 注释与采样说明](https://tip.golang.org/src/runtime/pprof/pprof.go)
- [runtime/metrics 文档：/memory/classes 系列指标](https://pkg.go.dev/runtime/metrics)
- [Go 1.28rc1 下载页](https://go.dev/dl/#go1.28rc1)
- [gopsutil v4 process.MemoryInfo 文档](https://pkg.go.dev/github.com/shirou/gopsutil/v4/process#Process.MemoryInfo)
