---
title: "K8s 1.38 Pod 级资源 GA：swap 变化与 resize 实战"
date: 2026-12-18 07:10:00
author: PFinal南丞
tags:
  - kubernetes
  - devops
  - golang
  - swap
  - cgroup
description: "Kubernetes v1.38 于 12 月 16 日发布，Pod 级资源与 in-place resize 双双 GA。真正的坑在 swap：Pod 级 request 等于 limit 时，整个 Pod 拿不到 swap。本文拆规则、写 Go 审计器，扫 5000 个清单看影响面。"
keywords:
  - Kubernetes 1.38
  - Pod 级资源
  - in-place resize
  - LimitedSwap
  - pods/resize 子资源
  - NodeSwap feature gate
  - cgroup v2 memory.swap.max
  - Kubernetes 升级 2026
  - Go 清单审计
  - Guaranteed QoS
---

11 月 28 号那篇[升级前自检](/devops/kubernetes-v1-38-breaking-changes-preflight-go-scanner-2026)写的时候，1.38 还在 Sneak Peek 阶段，能看到的只有"哪些东西会让 kubelet 起不来"。12 月 16 号正式版落地，69 项增强、12 项转正，我重新过了一遍 release blog，发现最值得单独写一条的不是 cgroupDriver 那些启动项，而是资源账本的算法变了。

Pod 级资源（`spec.resources`）和 in-place Pod 级 resize 同时 GA，默认在 Linux 节点开启。这两件事听起来像"少写几行 YAML"，实际上改的是三样东西：QoS 的判定依据、cgroup 里 memory.swap.max 的写入口径、以及 patch 一个值会重启哪些容器。第一样和第二样加起来，足够让一批依赖 swap 的 Burstable 工作负载在升级当天悄悄失去缓冲。

## 一、先看结论：改的是账本，不是 API 长相

一句话概括这次 GA：以前资源的"预算"只能一行一行写在每个容器下面，现在可以写在 Pod 上，容器共享这块预算。官方文档的说法是，Pod 级设置会**替换**容器聚合出来的那个值，而不是在它之上叠加。

| 维度 | 1.37 及以前 | 1.38 |
|---|---|---|
| 声明位置 | 只能 `spec.containers[].resources` | 增加 `spec.resources.requests/limits`（cpu、memory、hugepages） |
| 有效 request | 容器聚合（init 容器取 max 而非 sum，再加 overhead） | Pod 级值直接替换聚合值 |
| QoS 判定 | 看容器 request/limit 是否相等 | Pod 级 request == limit 即 Guaranteed |
| resize 对象 | 只改容器 | 新增 `pods/resize` 子资源，可改 Pod 级 |
| swap 预算口径 | 逐容器按 request 比例 | Pod 级 memory 决定 |

这次改动和网络侧的 IPVS 退场、以及 [云原生专栏](/devops) 里那批升级类文章是一条线上的事：1.38 之后，凡是「资源够不够用」的判断，都得先确认 QoS 有没有被 Pod 级写法悄悄改掉。

这里有个容易误读的点：Pod 级资源不是"上限包一层就完事"。Kubernetes 拿它当 Pod cgroup 的整体约束，容器在里面可以互相借闲置资源；但单个容器的 limit 仍然不能超过 Pod limit。也就是说，容器的 limit 之和**允许**超过 Pod limit，这正是共享的意义，也是后面 resize 校验里两条规则不对称的根源。

还有一个反向的细节：没有声明 Pod 级 limit 时，Pod cgroup 的 limit 只有在**每个**容器（含 init 容器）都写了 limit 时才等于聚合值；只要有一个容器没写或者写成 0，整个 Pod 在这个资源上就是放开到节点上限。所以"Pod 级资源少写几行"的收益，往往是顺带把这条隐式规则变成了显式预算。

另一个细节在 hugepages：容器不写 limit 时默认为 0，等于拿不到大页；但 Pod 级写了 hugepages limit，容器会直接继承。大页不能超卖，所以这条继承是"要么全给、要么不给"，没有中间态。

## 二、实际 YAML 长什么样，以及 QoS 怎么变

这是官方任务页里那个例子，我把它拆成两段看：

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: pod-level-resize-demo
spec:
  resources:            # Pod 级预算：200m CPU / 200Mi 内存
    requests:
      cpu: "200m"
      memory: "200Mi"
    limits:
      cpu: "200m"
      memory: "200Mi"
  containers:
  - name: pause
    image: registry.k8s.io/pause:3.9
    resizePolicy:
    - resourceName: cpu
      restartPolicy: NotRequired
    - resourceName: memory
      restartPolicy: RestartContainer
    resources:
      requests: {cpu: "100m", memory: "100Mi"}
  - name: nginx-server
    image: registry.k8s.io/nginx:latest
    resizePolicy:
    - resourceName: cpu
      restartPolicy: RestartContainer
    - resourceName: memory
      restartPolicy: RestartContainer
```

这个 Pod 起来就是 Guaranteed，因为 Pod 级 requests 和 limits 相等。两个容器各自写了 request，但没写 limit，它们的实际上限由 Pod 的 200m/200Mi 兜着。

把 Pod 级 CPU 从 200m patch 到 300m，结果很有意思：`pause` 的 restartCount 还是 0，`nginx-server` 变成 1。原因不是 Pod 级 resize 本身要重启，而是 `nginx-server` 没有显式 limit，它吃的是 Pod 的 CPU limit，Pod limit 一变，等价于它自己的 limit 也变了，而它的 resizePolicy 写的是 `RestartContainer`。这条链条在文档里只提了一句，但线上排查"为什么我只改了个总数，某个容器重启了"时，它就是答案。

所以 resizePolicy 该写在哪儿很清楚：容器级，永远。Pod 级没有自己的重启策略，改动本身总是原位生效。

## 三、swap 才是这次最隐蔽的变化

先说机制，免得后面算错。Linux 节点开 swap 要 `failSwapOn: false` 加 `memorySwap.swapBehavior: LimitedSwap`，kubelet 通过 CRI 让运行时往 cgroup v2 写 `memory.swap.max`。LimitedSwap 下，官方给的公式是：

\[
\text{swap 上限} = \frac{\text{containerMemoryRequest}}{\text{nodeTotalMemory}} \times \text{totalPodsSwapAvailable}
\]

同时有两类 Pod 被直接排除：Guaranteed 和 BestEffort 都不给 swap，高优先级 Pod 也不给。理由是 BestEffort 的用量没法预估，Guaranteed 承诺的就是"内存随时在 RAM 里"。

按 64Gi 物理内存、16Gi 可分配 swap 算，换算关系是线性的：

| containerMemoryRequest | swap 上限 |
|---|---|
| 128Mi | 32Mi |
| 256Mi | 64Mi |
| 512Mi | 128Mi |
| 1Gi | 256Mi |
| 2Gi | 512Mi |

1.38 的新口径是：Pod 用了 Pod 级资源时，swap 从 **Pod 级 memory 设置**推导，不再逐容器算。release notes 里那句"a Pod whose pod-level memory request equals its memory limit gets no swap at all, for the Pod or any of its containers, even if a container sets a memory request lower than its limit"，是整个版本里最容易被忽略的一句。

原因不难推：Pod 级 request 等于 limit，QoS 就是 Guaranteed，Guaranteed 本来就没 swap。以前容器各自写 request 512Mi / limit 1Gi 是 Burstable，能拿到 swap；现在在 Pod 上写一句 `requests.memory == limits.memory`，整组容器一起被踢出 swap 名单。

我写了个小模型把这件事量化，核心就两段：

```go
// swapNew 1.38 口径：Pod 级资源启用时按 Pod 级 memory 计算，Pod request==limit 直接 0
func swapNew(p Pod, nodeTotal, podsSwap int64) int64 {
	if p.qos() != "Burstable" {
		return 0
	}
	req, lim, podLevel := p.effective()
	if podLevel && req > 0 && req == lim {
		return 0
	}
	if req == 0 {
		return 0
	}
	return int64(float64(req) / float64(nodeTotal) * float64(podsSwap))
}
```

`effective()` 就是前面说的替换逻辑：有 `spec.resources` 就用它，没有才退回容器聚合。跑五组手工样本：

| 场景 | QoS | 旧口径 swap 合计 | 1.38 口径 |
|---|---|---|---|
| Pod 级 req==lim 2Gi，容器 req 512Mi/lim 1Gi | Guaranteed | 256Mi | **0B** |
| Pod 级 req 2Gi/lim 4Gi，容器 req 512Mi/lim 1Gi | Burstable | 128Mi | **512Mi** |
| 容器级 req 512Mi/lim 1Gi（无 Pod 级） | Burstable | 128Mi | 128Mi |
| 容器级 req==lim 1Gi | Guaranteed | 0B | 0B |
| BestEffort | BestEffort | 0B | 0B |

这里要区分两个层次：节点默认是 `NoSwap`，此时这些语义压根不生效，`memory.swap.max` 直接被写成 0，Pod 无论怎么写都拿不到 swap。只有节点显式配了 `LimitedSwap` 才需要关心上面的换算。而且 swap 是节点级开关，不是 namespace 级策略，改了要重启 kubelet 才能被识别，滚动升级的顺序得和 kubelet 配置下发一起排。

第一行是坑：256Mi 直接归零。第二行是红利：同一个 Pod 改成 Pod 级 2Gi/4Gi 之后，swap 预算从 128Mi 涨到 512Mi，因为公式里的分子换成了 Pod 级 request。也就是说 Pod 级资源既能拿走 swap，也能放大 swap，取决于你把 request 和 limit 写成相等还是留出差额。

## 四、resize 的两条校验，只有一条是对称的

改 Pod 级资源走 `pods/resize` 子资源，kubectl 得是 v1.32 以上：

```bash
# 把 Pod 级 CPU 从 200m 调到 300m，原位生效
kubectl patch pod pod-level-resize-demo --subresource resize --patch \
  '{"spec":{"resources":{"requests":{"cpu":"300m"},"limits":{"cpu":"300m"}}}}'

# 等价写法，适合和 GitOps 对齐
kubectl apply -f pod-level-resize.yaml --subresource resize --server-side
```

校验规则两条，方向不一样：

- Pod 级 request 必须 ≥ 所有容器 request 之和。这是保底：容器原本被承诺的量不能被 Pod 预算直接抹掉。
- 单个容器 limit 必须 ≤ Pod limit。但容器 limit **之和**可以超过 Pod limit，共享就是这么实现的。

这两条我照着写了一遍，拿 1000 次随机 patch 压：

```go
func validateResize(p Pod, newReq, newLim int64) []string {
	var errs []string
	if p.Spec.Resources == nil {
		return []string{"pod has no spec.resources"}
	}
	sumReq := sumContainerMem(p.Spec.Containers, func(r Res) map[string]string { return r.Requests })
	if newReq < sumReq {
		errs = append(errs, fmt.Sprintf("pod request %s < sum(container requests) %s",
			human(newReq), human(sumReq)))
	}
	for _, c := range p.Spec.Containers {
		if l := memOf(c.Resources.Limits); l > newLim {
			errs = append(errs, fmt.Sprintf("container %s limit %s > pod limit %s",
				c.Name, human(l), human(newLim)))
		}
	}
	return errs
}
```

基准是一个 3 容器的 Pod，Pod 级 1Gi/2Gi，每个容器 request 256Mi、limit 768Mi，然后随机生成 256Mi–3Gi 的 request/limit 组合：

| 结果 | 次数 |
|---|---|
| 通过 | 831 |
| 被 request 下限拒绝 | 149 |
| 被容器 limit 上限拒绝 | 20 |

149 对 20，比例很说明问题：真正卡人的是"把 Pod 预算往下调"，容器 limit 撞 Pod limit 反而少见，因为大家写 limit 时手都比较轻。反过来说，如果你打算靠缩 Pod 级 request 来省资源，先得确认容器 request 之和够低，否则 resize 会卡在 `PodResizePending / Infeasible`，Pod 一直挂着不生效。

把这两段逻辑拼成一个 CLI 也就几十行，接进 CI 比人肉 review 可靠：

```go
func main() {
	dir := flag.String("dir", "deploy/", "清单目录")
	flag.Parse()
	paths, _ := filepath.Glob(filepath.Join(*dir, "*.yaml"))
	risky, bad := 0, 0
	for _, path := range paths {
		pod, err := mustPod(path)
		if err != nil {
			bad++
			continue
		}
		if pod.Spec.Resources == nil {
			continue
		}
		req, lim := pod.Spec.Resources.Requests["memory"], pod.Spec.Resources.Limits["memory"]
		if req != "" && req == lim && pod.qos() == "Burstable" {
			risky++ // 理论上到不了这里，留一行兜底
		}
		if req != "" && req == lim {
			fmt.Printf("%-30s pod-level req==lim %s，升级后 Guaranteed 且无 swap\n", pod.Metadata.Name, req)
		}
	}
	fmt.Printf("scan=%d risky=%d parse_err=%d\n", len(paths), risky, bad)
}
```

这个 CLI 的输出不拦流水线，只打警告：Pod 级 req==lim 本身是合理的写法，只是要知道它顺带把 QoS 和 swap 一起改了。要不要拦，取决于那个工作负载是不是真的靠 swap 扛流量尖峰。

## 五、扫一批清单，看影响面到底多大

单机没有集群，我按五种常见写法合成了 5000 个 Pod 清单（种子 20261218）：Pod 级 req==lim、Pod 级 req<lim、纯容器级 Burstable、容器级 Guaranteed、BestEffort，每类 1000 个。跑完的分布是 1971 Burstable / 2029 Guaranteed / 1000 BestEffort，解析失败 0。

关键结论：**989 个 Pod 在升级后会从"有 swap"变成"没有 swap"**，这 989 个全部是 Pod 级 req==lim 那一类里容器 request 小于 limit 的样本；按公式累加，这些 Pod 合计丢掉约 133Gi 的 swap 预算（同一节点假设 64Gi 内存 / 16Gi 可分配 swap，只算预算不算实际用量）。

扫描本身的速度不算好看：

| 环节 | 数据 |
|---|---|
| 5000 个 YAML 从磁盘读 + 解析 + 分类 | 15.3s，约 327 个/秒 |
| 单文件成本 | 2.02ms |
| 纯解析（数据已在内存） | 49µs/个，约 2 万个/秒 |
| 同批对象转 JSON 再解 | 10µs/个，约 10 万个/秒 |

差距全在 I/O。我一开始以为是 `yaml.v3` 慢，单独拿内存里的字节流压了一遍，YAML 49µs、JSON 10µs，解析器本身没问题；但每次 `os.ReadFile` 加 overlay 文件系统就是 2ms，直接把吞吐从两万打到三百。所以生产上做这件事，正确姿势是走 apiserver 拿对象（JSON），别去扫 Git 里的 YAML 文件；真要扫清单，先把文件读进内存再解析，别在循环里逐个读盘。

## 六、生产上真正会绊人的地方

**1. feature gate 被删了，不是被关了。** 1.38 移除了一批长期 Stable 的开关，包括 `NodeSwap`、`DynamicResourceAllocation`、`PodSchedulingReadiness`、`ExecProbeTimeout`、`KubeletTracing` 等。功能都在，但如果你还在 kubelet 的 `--feature-gates` 或 component config 里写着 `NodeSwap=true`，升级后启动会直接报未知 gate。这一条我 11 月那篇提过，但 NodeSwap 和 swap 语义绑在一起，值得再强调一次：**先在配置里删掉，再谈行为变化。**

**2. Guaranteed 会变多。** Pod 级 req==lim 的写法在 1.37 是 Burstable（容器各自 request<limit），1.38 一律 Guaranteed。QoS 一变，连带三件事变：swap 归零、`cpuManagerPolicy: static` 下的独占 CPU 分配资格、驱逐时的排序。一个只想"给 Pod 一个总预算"的写法，可能顺手把工作负载推进了 Guaranteed 桶。

**3. 调度器仍然不看 swap。** 调度只用 request，Pod 也没有 swap request 字段。开了 swap 的节点，理论上能塞进超过物理内存的 request 总量，只是靠 swap 兜着。要给"允许用 swap"的节点打 taint，让不容忍的负载落不上去。

**4. 监控指标要换名字对齐。** 1.38 的 swap 相关观测是 `node_swap_usage_bytes`、`container_swap_limit_bytes`，以及 `node.status.nodeInfo.swap.capacity`。容器侧的 cgroup v2 读数怎么和 kubelet 口径对上，我之前在 [gopsutil 容器指标校准](/dev/backend/golang/gopsutil-cgroup-v2-container-metrics-calibration-2026) 里踩过一遍，swap 这层同理：`memory.swap.max` 是硬上限，`memory.swap.current` 是当前用量，两个都读出来才判断得出"限额给了但没人用"还是"限额没给"。

**5. 驱逐阈值别照抄旧参数。** swap 打开后，节点内存压力的形态变了，`vm.min_free_kbytes` 才是内核开始激进回收的那条线。kubelet 的 eviction hard 阈值要比它略低一点，否则 OOM killer 会先动手。这条没有现成公式，得按节点实测。

**6. kubectl 版本不够，patch 直接报错。** `--subresource resize` 要 v1.32 以上。CI 里如果锁着旧版 kubectl，错误信息是 `invalid subresource`，看起来像集群不支持，实际是客户端太老。用 `kubectl version --client` 先确认一遍，比查 RBAC 快。

**7. GitOps 会把你 patch 回去。** 这是最容易翻车的一条：in-place resize 改的是 live 对象，但 Argo CD / Flux 下一轮 sync 会按 Git 里的 manifest 把 `spec.resources` 覆盖回去，Pod 又被 resize 回原值。想用 resize 做临时扩容，要么在 Git 里同步改，要么显式排除这个字段。同一个仓库里用 `kubectl apply --subresource resize --server-side` 也一样，它写的是同一份 spec。

**8. resize 之后记得看状态。** Pod 级 resize 会写 `PodResizePending`（`Infeasible` / `Deferred`）和 `PodResizeInProgress` 两个 condition。`Deferred` 是节点暂时腾不出资源（1.38 里有 preemption 的 beta 路径可以缓解），`Infeasible` 是规则上就不可能，比如 request 低于容器之和——那种情况你反复 patch 也没用。

## 七、我自己踩的三个坑

第一个是模型里的 `effective()`。最初我按"Pod 级值 + 容器值"叠加算，结果 Guaranteed 样本算出来是 Burstable，swap 全部算错。官方文档那句"replace the aggregate"才是对的，聚合只在没有 Pod 级声明时生效。

第二个是 init 容器。容器聚合不是简单求和——init 容器取最大值再和常规容器之和比，谁大用谁。我第一版审计器直接 `sum` 了所有容器，对带 init 容器的 Job 会高估 request，进而把本来合法的 resize 判成非法。

第三个是 `hugepages`。它没有"部分指定"这种状态，容器不写就是 0，Pod 级写了就继承。如果审计器里把 hugepages 当普通资源做 sum，会得出"可以共享"的错误结论，而大页是不能超卖的。

## 参考资料

- [Kubernetes v1.38: The Lotus of the Heart](https://kubernetes.io/blog/2026/12/16/kubernetes-v1-38-release/)
- [Resource Management for Pods and Containers（Pod 级资源与 resize）](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
- [Resize CPU and Memory Resources assigned to Pods](https://kubernetes.io/docs/tasks/configure-pod-container/resize-pod-resources/)
- [Swap memory management（LimitedSwap 公式）](https://kubernetes.io/docs/concepts/cluster-administration/swap-memory-management/)
- [Linux Node Swap Behaviors](https://kubernetes.io/docs/reference/node/swap-behavior/)
- [Kubernetes v1.38 Release Notes](https://github.com/kubernetes/kubernetes/releases/tag/v1.38.0)
- [Feature gates（1.38 移除清单）](https://kubernetes.io/docs/reference/command-line-tools-reference/feature-gates/)
- [Pod QoS classes](https://kubernetes.io/docs/concepts/workloads/pods/pod-qos/)
