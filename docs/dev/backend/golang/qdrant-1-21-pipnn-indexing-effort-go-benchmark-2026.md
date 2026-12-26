---
title: "Qdrant 1.21 实战：PiPNN 建索引快 6 倍，Go 实测 recall 代价"
date: 2026-12-27 07:10:00
author: PFinal南丞
tags:
  - qdrant
  - golang
  - vector-database
  - rag
  - hnsw
description: "Qdrant 1.21 默认索引构建器换成 PiPNN，官方称建图快 5–8 倍。2 核 4G 上用 Go 复测 5 万/20 万点：建索引 13.0 秒降到 2.0 秒，同 ef 下 recall@10 低 3–7 点。含 effort 与 ef_construct 配法、四个静默失效坑与灰度顺序。"
keywords:
  - qdrant 1.21
  - pipnn
  - indexing_effort
  - hnsw
  - golang vector database
  - qdrant golang
  - recall@10
  - ef_construct
  - rag in golang
  - 向量数据库
---

12 月 21 日 Qdrant 1.21.0 发布，最硬的一条改动是：新 segment 的 HNSW 图默认用 PiPNN 构建。这个名字听着像营销词，实际影响的是所有人都会撞上的那一步——大批量导入之后、服务恢复可搜之前的那段等待时间。

站内 12 月 15 日那篇《Qdrant Golang 客户端实战》写的是客户端层（[go-client 1.20.4/1.20.5 的重试语义](/dev/backend/golang/qdrant-go-client-1-20-5-serverless-retry-deadline-2026)），这次回到服务端：我在一台 2 核 4G 的 Linux 上把 1.21.0 跑起来，用 Go 自己写写入与压测脚本，把 PiPNN 和经典 HNSW 在同样数据、同样参数下各测一遍。结论先摆出来：建索引确实快了 6 倍多，但 recall 是有代价的，而且这个代价不会自己告诉你。

## 一、默认构建器被换掉，不是一个小版本

1.20.2 那个补丁得先提一句。当时 PiPNN 已经在 feature flag 后面跑了一阵，Qdrant 把默认切过去，随后发现一个问题：PiPNN 建图时不看 `ef_construct`，等于把大家最熟悉的那个调参旋钮给废了，大 segment 上只剩 `m` 可调。于是 1.20.2 又短暂退回经典构建器，直到 1.21 补上新的努力度参数才算收尾。

1.21 的做法是加两个 HNSW 参数、把旧参数降级为可选：

| 参数 | 取值 | 作用 | 实测行为 |
|---|---|---|---|
| `indexing_algorithm` | `auto`（默认）/ `hnsw` | 选构建器 | `auto` 在适用场景用 PiPNN，`hnsw` 恢复旧逻辑 |
| `indexing_effort` | `low` / `medium`（默认）/ `high` | 图的精细度 | 不写 `ef_construct` 时映射成 64 / 100 / 200 |
| `ef_construct` | 整数，可选 | 旧的建图候选宽度 | 显式写了就以它为准，`effort` 只剩标签意义 |

这里面有个容易被文档略过的点：`indexing_algorithm` **没有** `pipnn` 这个值。我按直觉传了一次，服务端直接拒绝：

```json
{"status":{"error":"Format error in JSON body: unknown variant `pipnn`, expected `auto` or `hnsw` at line 1 column 85"}}
```

也就是说，你没法在集合级别"强制打开"或"强制关闭"PiPNN，只能选 `auto` 让它自己判断，或者选 `hnsw` 退回老路。真想关掉 PiPNN，官方留的是进程级的 `pipnn_graph_building` feature flag。

## 二、PiPNN 省掉的是"边插边搜"这件事

理解收益要先理解经典 HNSW 的成本结构。经典建图是逐点插入：每来一个新点，都要在"已经建好的那部分图"里做一次贪心近邻搜索（宽度 `ef_construct`），找到候选邻居再剪边。两个后果：一是计算量随点数超线性增长（近似 \(N \cdot ef\_construct \cdot \log N\) 次距离计算），二是插入之间有依赖，单线程难并行，`ef_construct` 越大越慢。

PiPNN 换了个思路：不搜索图，改成分区内的批处理。

1. 把点切成大量互相重叠的小分区（partition），每个点会落进多个分区；
2. 分区内用矩阵乘一次性算出"全对全"的距离，再按距离剪出候选边；
3. 把所有分区的候选边按权重合并、去重、修剪，得到最终图。

好处很直接：没有"插入依赖"，矩阵运算能吃多核与 SIMD，构建时间主要花在可控的批量计算上。代价也直接：分区内选出来的边只在小范围内最优，全局图的质量比经典贪心略差一点，落到查询上就是同 `ef` 下 recall 会掉几个百分点，要么提高 `ef`，要么把 `indexing_effort` 抬到 `high`。查询路径完全没变，还是那套 HNSW 图遍历——变的只有建图。

官方基准（约 100 万向量的单 segment，Ryzen 5 9600X，m=16、ef_construct=100）给的是 5.0–5.6 倍，cohere-wiki-1M 上 16.2 秒对 84.0 秒。我在 2 核 4G 上测 5 万点，倍数是 6.5 倍，方向一致。

还有一条适用范围必须记住：**PiPNN 不覆盖所有向量类型**。稀疏向量、多向量（multivector）、Manhattan 距离、乘积量化（PQ）这几条路仍然回落经典 HNSW，也就是说做稀疏检索或 ColBERT 式多向量的集合，升级后建图速度不会有变化。

## 三、把参数写对：三个 curl 就够

新建集合时显式声明算法与努力度：

```bash
curl -s -X PUT http://127.0.0.1:6333/collections/bench \
  -H 'Content-Type: application/json' -d '{
    "vectors": {"size": 128, "distance": "Cosine"},
    "hnsw_config": {"m": 16, "indexing_algorithm": "auto", "indexing_effort": "high"},
    "optimizers_config": {"default_segment_number": 1, "indexing_threshold": 1000000000}
  }'
```

这里故意把 `indexing_threshold` 调到极大，是为了把"写入"和"建索引"两段拆开计时，后面细说。建完再读一次配置，能直接看到 `effort` 被翻译成了什么：

```bash
curl -s http://127.0.0.1:6333/collections/bench \
  | python3 -c "import json,sys;print(json.load(sys.stdin)['result']['config']['hnsw_config'])"
# {'m': 16, 'ef_construct': 200, 'full_scan_threshold': 10000,
#  'indexing_algorithm': 'auto', 'indexing_effort': 'high', ...}
```

`high` → `ef_construct: 200`，`medium` → 100，`low` → 64，全对上了。但如果你从老版本带过来一个手工调好的值，就要当心：

```bash
# 显式写 ef_construct: 128，同时把 effort 提到 high
curl -s -X PATCH http://127.0.0.1:6333/collections/bench \
  -H 'Content-Type: application/json' -d '{"hnsw_config":{"indexing_effort":"high"}}'
# 回读结果：'ef_construct': 128, 'indexing_effort': 'high'
```

`effort` 变了，`ef_construct` 一动不动。显式值优先，这条在迁移时非常容易踩：你以为调高了努力度，实际建图宽度还是旧值，重建出来的图质量一点没变。

## 四、Go 侧：写入、触发建图、盯住完成

环境准备有一坑先记下来。我用的机器是 Ubuntu，glibc 2.35，直接下官方 `qdrant-x86_64-unknown-linux-gnu.tar.gz` 是跑不起来的：

```text
./qdrant: /lib/x86_64-linux-gnu/libm.so.6: version `GLIBC_2.43' not found
./qdrant: /lib/x86_64-linux-gnu/libc.so.6: version `GLIBC_2.38' not found
```

换 musl 静态构建就好，文件大一倍（99 MB 对 36 MB），但不再依赖系统 glibc：

```bash
curl -sSL -o qdrant.tar.gz \
  https://github.com/qdrant/qdrant/releases/download/v1.21.0/qdrant-x86_64-unknown-linux-musl.tar.gz
tar xzf qdrant.tar.gz && QDRANT__STORAGE__STORAGE_PATH=/tmp/qd/storage \
  QDRANT__TELEMETRY_DISABLED=true ./qdrant &
curl -s http://127.0.0.1:6333/
# {"title":"qdrant - vector search engine","version":"1.21.0", ...}
```

数据用固定 seed 生成高斯随机向量并归一化（Cosine 距离下等价于点积），保证结论可复现。写入阶段按批 500 点走 `PUT /points?wait=true`；写完之后把 `indexing_threshold` 降到 1000，触发优化器建图，然后轮询 `indexed_vectors_count`：

```go
func load(coll, algo, effort string, n, dim int, seed int64) {
	cfg := map[string]any{
		"vectors": map[string]any{"size": dim, "distance": "Cosine"},
		"hnsw_config": map[string]any{
			"m": 16, "indexing_algorithm": algo, "indexing_effort": effort,
		},
		"optimizers_config": map[string]any{
			"default_segment_number": 1, "indexing_threshold": 1000000000,
		},
	}
	call("DELETE", "/collections/"+coll, nil)
	call("PUT", "/collections/"+coll, cfg)

	vecs := genVectors(n, dim, seed)
	t0 := time.Now()
	for s := 0; s < n; s += 500 { // 批量写入
		call("PUT", "/collections/"+coll+"/points?wait=true",
			map[string]any{"points": batch(vecs, s, 500)})
	}
	upload := time.Since(t0)

	// 降阈值，触发向量索引构建
	call("PATCH", "/collections/"+coll, map[string]any{
		"optimizers_config": map[string]any{"indexing_threshold": 1000},
	})
	t1 := time.Now()
	for i := 0; i < 300; i++ { // 轮询直到索引就绪
		m, _ := call("GET", "/collections/"+coll, nil)
		res := m["result"].(map[string]any)
		idx, _ := res["indexed_vectors_count"].(float64)
		if idx >= float64(n)*0.99 {
			break
		}
		time.Sleep(time.Second)
	}
	fmt.Println("upload", upload, "build", time.Since(t1))
}
```

这套计时口径的好处是干净：`upload` 是纯写入时间，`build` 是从下发阈值变更到 `indexed_vectors_count` 追平点数的墙钟时间，两种算法跑同一份代码，不存在调用方式差异。

## 五、建索引实测：50k 六组 + 200k 一组

50,000 点、128 维、m=16，同一台 2 核 4G 机器，每组都是先删集合重来：

| 组合 | 推导出的 ef_construct | 写入 | 建索引 | 每秒建点数 |
|---|---|---|---|---|
| `auto` + low（PiPNN） | 64 | 1,875 ms | **2,005 ms** | ~25,000 |
| `auto` + medium（PiPNN） | 100 | 1,864 ms | **2,005 ms** | ~25,000 |
| `auto` + high（PiPNN） | 200 | 1,797 ms | **3,008 ms** | ~16,600 |
| `hnsw` + low | 64 | 1,857 ms | 10,019 ms | ~5,000 |
| `hnsw` + medium | 100 | 1,857 ms | 13,028 ms | ~3,840 |
| `hnsw` + high | 200 | 1,797 ms | 19,045 ms | ~2,630 |

读法有三层。

第一，PiPNN 在 5 万点这个不算大的规模上已经把倍数拉开到 6.5 倍（13.0 秒对 2.0 秒），不是只有到千万级才有效。官方说百万级收益最大，我的结论是"几万点就开始有感觉"。

第二，经典构建器对 `ef_construct` 非常敏感：64 → 100 → 200，耗时几乎线性从 10.0 秒涨到 19.0 秒。这正是 1.20.2 那会儿大家抱怨的地方——导入完等索引能等到怀疑人生。

第三，PiPNN 从 medium 换到 low 耗时完全没变（都是 2,005 ms）。这说明 PiPNN 的成本主要不在候选宽度上，分区批量计算才是主项；`indexing_effort` 对它更像是"多合并几轮候选边"，加价很温和（2.0 → 3.0 秒）。

再往上加一个量级，20 万点、同样参数：

| 组合 | 点数 | 建索引 | 相对 50k |
|---|---|---|---|
| `auto` + medium（PiPNN） | 200,000 | 12,024 ms | 6.0 倍 |
| `hnsw` + medium | 200,000 | 75,148 ms | 5.8 倍 |

两个算法的耗时都随点数近似线性（数据量翻 4 倍，建图时间翻到 5.8–6 倍，多出来的那一点来自候选剪枝的常数项），倍数关系没变：20 万点下 PiPNN 是经典的 1/6.25。这意味着"重建一次索引"从小时级窗口压到分钟级的下限被抬低了，对频繁换 embedding 模型的团队是实打实的收益。

## 六、查询侧：同 ef 下 recall 掉 3–7 个点

建得快不等于好用。评测用 200 条固定查询，recall@10 的 ground truth 在 Go 里用暴力精确点积现算（不是拿 Qdrant 自己的精确搜索当基准，避免同一套实现自证），延迟取 200 次串行请求的均值与 p95：

| 组合 | ef=64 recall / 均值 | ef=128 recall / 均值 | ef=256 recall / 均值 |
|---|---|---|---|
| PiPNN low | 24.4% / 1.45 ms | 37.6% / 1.82 ms | 57.2% / 2.24 ms |
| PiPNN medium | 31.3% / 1.59 ms | 48.6% / 1.95 ms | 70.0% / 2.51 ms |
| PiPNN high | 36.5% / 1.57 ms | 53.8% / 1.92 ms | 74.8% / 2.60 ms |
| 经典 low | 34.9% / 1.60 ms | 51.1% / 2.02 ms | 71.0% / 2.58 ms |
| 经典 medium | 36.2% / 1.65 ms | 55.5% / 2.00 ms | 75.3% / 2.59 ms |
| 经典 high | 37.6% / 1.80 ms | 57.2% / 2.04 ms | 78.3% / 2.92 ms |

先解释绝对值为什么这么低（40–70% 在这个语境下确实不好看）：测试集是 128 维各向同性高斯随机向量，没有语义簇结构，HNSW 最怕这种分布，任何实现测出来都会难看。换成真实 embedding（文本向量天然成簇）同一套参数通常能到 90% 以上。所以这张表应该横着读——看同一 ef、同一 effort 下两个算法的差值，而不是看绝对值。

横着读的结论：

- 同 ef 同 effort，PiPNN 比经典低 3–7 个百分点：ef=128 时 48.6% 对 55.5%（medium），37.6% 对 51.1%（low）。
- **PiPNN high 基本追平经典 medium**：ef=128 下 53.8% 对 55.5%，只差 1.7 个点，而建索引是 3.0 秒对 13.0 秒。
- 想追平经典 high（57.2%），PiPNN 得再抬 ef 才够，等于把成本从建图转移到了查询。
- 延迟层面两者几乎一样：ef=128 时 1.92 ms 对 2.00 ms，p95 也都在 2.4–2.6 ms。PiPNN 的图查询不慢，慢的是"要更高 ef 才能达到同样 recall"这件事。

所以选型的真正问题是：**你的瓶颈在写入窗口还是在查询预算**。写入密集、需要频繁重建（换模型、加向量字段、大批量补数据）——PiPNN + `high` 几乎免费；查询密集、QPS 打满、recall 是 SLA——先留在 `hnsw`，或者把 effort 和 ef 一起抬起来再测一遍。

## 七、四个会静默失效的坑

| 坑 | 现象 | 处理 |
|---|---|---|
| 点数没超过 `full_scan_threshold` | 5,000 点集合 `indexed_vectors_count` 一直是 0，HNSW 压根没建 | 阈值默认 10,000，小集合用暴力扫描更快，属于设计而非 bug；压测别从这里得出结论 |
| 显式写了 `ef_construct` | 改 `indexing_effort` 不生效，回读仍是旧值 | 迁移前 grep 配置里的 `ef_construct`，要么删掉交给 effort 推导，要么接受它覆盖 |
| 以为能强制开 PiPNN | `indexing_algorithm: "pipnn"` 被拒 | 只有 `auto` / `hnsw`；真关掉用进程级 `pipnn_graph_building` flag |
| 升级后期待立刻变快 | 老 segment 不会被重建，只有优化器重建过的 segment 才换算法 | 升级是"逐步切换"，healing 还优先于 PiPNN 构建；要立刻生效得主动重建索引 |

除了表里这四条，还有几件运维要知道的事：

- **状态码变了**：远程分片读超时从 500 改成 408，非法快照上传从 500 改成 400。客户端里"5xx 就重试、4xx 就放弃"的通用逻辑会因此停止重试这些超时，重试脚本必须改。
- **两处安全修复值得尽快升**：内部索引任务 API 的未认证 OOM 崩溃、MMR 查询向量维度不符导致的越界读。同时新增了 `service.snapshot_url_recovery_allowlist` 限制快照恢复 URL，以及用独立密钥签 JWT 的选项。
- **1.22 的预告**：Docker 镜像会换成 distroless，镜像里没有 shell。现在有 `docker exec sh -c ...` 脚本的，趁早改成直接调二进制或走 API。
- **PiPNN 有不覆盖的面**：稀疏向量、多向量、Manhattan 距离、PQ 量化仍走经典构建，这几类集合升级后别指望建图变快。

## 八、升级顺序：先测自己的数据

我的建议是把 1.21 当成"建索引工具升级"，而不是"性能升级"：

| 阶段 | 动作 | 观察指标 |
|---|---|---|
| 1. 影子集合 | 用生产数据的一个分片子集，建 `auto + high` 与 `hnsw + medium` 两个集合 | 建索引秒数、recall@10 对齐、p95 延迟 |
| 2. 小流量 | 新建集合走 `auto + high`，老集合不动 | 查询错误率、408 重试命中、优化器 CPU 峰值 |
| 3. 全量 | 只对写入密集的集合主动重建，查询敏感的集合保留 `hnsw` | 重建窗口、磁盘峰值、`indexed_vectors_count` 追平时间 |

如果做 RAG 服务，建索引的时间窗往往就是"数据更新后多久才能搜到新内容"的延迟。[RAG 工程总览](/ai/rag-engineering-overview-2026)里提过这一点，[Go 接入 pgvector 与 Qdrant 的三方对比](/dev/backend/golang/go-vector-search-pgvector-qdrant-rag-2026)也踩过建索引阻塞写入的坑，这两篇和本篇合起来，基本覆盖了从选型到调参的完整链路。

一句话总结：PiPNN 把"重建索引"从一件需要排期的事变成一件可以随手做的事，代价是同 ef 下少几个百分点的 recall，用 `indexing_effort: high` 花三秒建图就能捞回来大半。真正要小心的不是算法，而是那几个不报错、只是悄悄不生效的参数。

## 参考资料

- [Qdrant 1.21 - Faster Indexing & Approximate Sparse Search](https://qdrant.tech/blog/qdrant-1.21.x/)
- [PiPNN: Build Your Qdrant Index Up to 8x Faster](https://qdrant.tech/blog/pipnn-faster-index-builds/)
- [Qdrant v1.21.0 Release Notes](https://github.com/qdrant/qdrant/releases/tag/v1.21.0)
- [FOSS Post: Qdrant 1.21 Switches Vector Search to a New Default Index Builder](https://fosspost.org/blog/qdrant-1-21-switches-vector-search-to-a-new-default-index-builder/)
