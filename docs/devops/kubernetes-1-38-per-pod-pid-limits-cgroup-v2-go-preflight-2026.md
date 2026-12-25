---
title: K8s 1.38 limits.pids 实战：单 Pod PID 上限怎么落到 pids.max
date: 2026-12-26 07:30:00
author: PFinal南丞
tags: [kubernetes, cgroup, pids, golang, devops]
description: K8s 1.38 把 PID 预算下放到单 Pod，limits.pids 即可给 agent 沙箱限额。本文拆清与 kubelet podPidsLimit 的取小逻辑、128–16384 区间来历，用实测说明 pids 数的是线程而非进程，并附本地预检器把错误配置挡在 admission 前。
keywords:
  - kubernetes 1.38
  - limits.pids
  - podPidsLimit
  - cgroup v2 pids.max
  - fork bomb
  - per-pod pid limit
  - kubernetes alpha feature
  - golang cgroup
  - PIDLimitCapped
  - 容器进程数限制
---

# K8s 1.38 limits.pids 实战：单 Pod PID 上限怎么落到 pids.max

2026 年 12 月 23 日，SIG Node 在官方博客发了 **Per-Pod PID Limits 进入 Alpha**（KEP-6063），12 月 16 日发布的 1.38 里已经带上这个 gate。一句话概括：以前 PID 预算只在 kubelet 的 `podPidsLimit` 上有一档，全节点一刀切；现在可以给单个 Pod 写 `spec.resources.limits.pids`，让不可信的 agent 沙箱被卡死在 512，让 Fluent Bit 继续吃节点的 4096。

功能本身不复杂，真正会让人踩坑的是两个地方：一是 `pids` 这个 cgroup 计数单元数的**是线程，不是进程**；二是有四种情况限制会被悄悄吞掉，你在 `kubectl get pod` 里完全看不出来。这篇按实测讲。

---

## 一、一个 PID 预算管全节点，问题出在哪

从 1.14 起 kubelet 就有 `--pod-pids-limit`（默认 `-1`，不设上限）。它写进每个 Pod cgroup 的 `pids.max`，防止 fork 炸弹把节点拖垮。但这个值对节点上所有 Pod 一视同仁。

我手上这类集群的典型分布：一侧是跑用户提交代码的 agent 沙箱、CI runner，另一侧是日志采集、mesh sidecar、监控 exporter。前者希望限制越紧越好，后者天生要几百上千个 task。把 `podPidsLimit` 调高去满足后者，等于把前者也放了；调低去收紧前者，又会让 Fluent Bit 直接 fork 失败。这就是官方说的"安全与功能二选一"。

单 Pod 上限出来之后，这层矛盾可以就地解决：节点留一个安全天花板，Pod 自己往下收。

---

## 二、limits.pids 的语义边界

这一段是全文最该背下来的部分，因为这四条里任意踩到一条，结果都是"配置被拒绝"或者"限制不生效"。

| 写法 | 结果 | 说明 |
|---|---|---|
| `spec.resources.limits.pids: "512"` | ✅ 生效 | Pod 级，唯一合法位置 |
| `spec.resources.requests.pids` | ❌ API server 直接拒绝 | pids 是 limit-only 资源，和 swap 类似 |
| 容器级 `containers[].resources.limits.pids` | ❌ 拒绝 | 只能 Pod 级，Pod 内所有容器共享同一个池 |
| 不写 | ✅ 沿用节点 `podPidsLimit` | 老行为完全不变 |

取值区间是 **128–16384**，超界直接被 API 校验挡下。下界 128 不是拍的，官方说按多容器 Pod 跑 exec 探针、PreStop hook 时的实测占用算的；上界 16384 来自托管环境的观测上限，再大就该回到节点级去管。

生效值取两者较小：

| 节点 `podPidsLimit` | Pod `limits.pids` | 最终 `pids.max` | 事件 |
|---|---|---|---|
| 4096 | 512 | 512 | 无 |
| 4096 | 8192 | 4096 | `PIDLimitCapped` 警告事件 |
| -1（不限） | 512 | 512 | 无 |
| 4096 | 不写 | 4096 | 无 |

注意第三行：节点不限时 Pod 的上限才真正等于自己写的值。只要节点有天花板，Pod 永远只能往下收，不可能往上顶——这个方向是故意的。

为什么只做 limit 不做 request？因为 request 在 Kubernetes 里的含义是"预留、参与调度"，而 PID 不是可分配容量：调度器不会因为一个 Pod 声明 512 个 PID 就去计算节点剩余 PID 空间，那会把 bin-packing 的语义彻底搞乱。跟 KEP-5359 引入 swap 的处理一样，`pids` 只作为上限存在，写入 `requests.pids` 会被 API server 当作非法字段拒掉。这也顺带保证了 QoS 不受影响：Pod 的 QoS 仍由 CPU/内存的 request 与 limit 关系推导，只加一个 `limits.pids` 不会把 Burstable 变成 Guaranteed，反之也不会。

---

## 三、实测：pids 数的是线程

这是我在 2 vCPU / 4G 的 Linux 机器上做的实验。`/sys/fs/cgroup/pids.current` 是当前 cgroup 里的 task 数，先看它到底在数什么。

| 场景 | pids.current 变化 | 说明 |
|---|---|---|
| 基线（空跑容器） | 172 | 库里所有进程 + 线程 |
| 100 个只在 channel 上等待的 goroutine | 172 → 172 | goroutine 不是内核 task，不计数 |
| 120 个 `LockOSThread` + 阻塞 read 的 goroutine | 172 → 292（+120） | 每个阻塞 syscall 独占一个线程，1:1 计入 |
| 起一个最小 Go HTTP 服务 | 进程 5 个线程 | 常驻服务本身开销很小 |

结论很直接：**cgroup 的 pids 统计口径是 task（线程）级别**。所以给 Go 服务估 PID 预算时，盯着 `ps aux | wc -l` 会严重低估——一个用了 `runtime.LockOSThread`、大量阻塞在 `read`/`accept` 上的服务，或者配了固定线程池的 JVM，线程数才是真实占用。反过来，如果你的服务只在 channel、mutex 上等待，goroutine 再多也不吃 PID 预算。

顺带把内核的宏观上限也拉出来对照：这台机器 `kernel.pid_max=65536`、`threads-max=3536`，容器自己的 `pids.max=max`。这几个数字说明节点级天花板首先撞的是线程总量，而不是 PID 号段。

再来一个：**别想着用 `RLIMIT_NPROC` 在容器里模拟 pids.max**。我把自身 uid 的上限设为 64，然后循环 `fork`：

```bash
$ RLIMIT_NPROC=64 → fork 成功 0 次，失败 200 次，首个错误: resource temporarily unavailable
$ RLIMIT_NPROC=128 → fork 成功 12 次，失败 188 次，首个错误: resource temporarily unavailable
  两次实验里，线程/goroutine 依然可以正常创建（NumGoroutine 43~52）
```

`RLIMIT_NPROC` 按真实 uid 计进程，同组线程不计入，所以它既拦不住线程膨胀，也管不到"这个容器"这个范围。真要在节点上做 PID 隔离，只有 cgroup `pids` 控制器这一个可靠口径。这也解释了为什么 1.38 这个特性硬性要求 **cgroup v2**：v1 上 kubelet 直接拒绝带 `limits.pids` 的 Pod。

---

## 四、跑起来是什么样

开启方式：`PerPodPIDLimit` gate 要在 **kube-apiserver 和 kubelet 两边都开**，并挂到 `TechPreviewNoUpgrade` 或自己的 featuregate 配置里。gate 一开，kubelet 会在 `node.status.declaredFeatures` 里声明 `PerPodPIDLimit`，调度器据此只把这类 Pod 放到支持的节点上。

一个同节点混跑的典型配置：

```yaml
# 不可信：agent 沙箱，卡死 512
apiVersion: v1
kind: Pod
metadata:
  name: agent-sandbox
spec:
  resources:
    limits:
      pids: "512"
  containers:
    - name: agent
      image: sandbox-agent:latest
---
# 可信基础设施：不写 limits.pids，吃满节点的 4096
apiVersion: v1
kind: Pod
metadata:
  name: log-collector
spec:
  containers:
    - name: fluent-bit
      image: fluent/fluent-bit:latest
```

Pod 起来之后，验证要落到节点的 cgroup 上，而不是看 Pod spec——spec 里写的是请求值，cgroup 里才是实际生效值：

```bash
# 1. 拿到 pod uid 和节点
kubectl get pod agent-sandbox -o jsonpath='{.metadata.uid}{"\n"}{.spec.nodeName}{"\n"}'

# 2. 到那个节点上读 pids.max
POD_UID=<pod-uid>
find /sys/fs/cgroup -type d \
  \( -name "*pod${POD_UID}*" -o -name "*pod${POD_UID//-/_}*" \) \
  -exec cat {}/pids.max \; -quit
# 期望输出：512

# 3. 被节点截断的话，看事件
kubectl get events --field-selector \
  involvedObject.name=agent-sandbox,reason=PIDLimitCapped
# Warning  PIDLimitCapped  Requested PID limit 8192 exceeds node podPidsLimit; capped to 4096
```

超过预算时，内核返回的就是那句熟悉的 `fork: retry: Resource temporarily unavailable`，只影响这个 Pod 的 cgroup，邻居不受牵连。

---

## 五、预检器：把错误挡在 admission 之前

这个 Alpha 有个现实麻烦：`LimitRange` 还不支持 `pids`，命名空间级别没法给默认值和上限，而 `status.resources` 也不回显生效值。也就是说配置写错了，你只能靠 events 和节点上的 `pids.max` 才发现。

所以我写了个本地预检器（`gopkg.in/yaml.v3` 解析 + 规则校验，不连集群），把上面那四条语义和取小逻辑编成代码，在 CI 里扫一遍待提交的 manifest：

```go
func check(p pod, nodeLimit int, cgroupV1, cgroupsPerQOS bool) result {
	if v, ok := p.Spec.Resources.Requests["pids"]; ok {
		return result{p.Metadata.Name, v, "-", "REJECT",
			"requests.pids 不被支持，API server 直接拒绝"}
	}
	for _, c := range p.Spec.Containers { // 容器级写法一律拒绝
		if lim, ok := c.Resources["limits"].(map[string]any); ok {
			if _, has := lim["pids"]; has {
				return result{p.Metadata.Name, "容器级", "-", "REJECT",
					"limits.pids 只能写在 Pod 级，容器级会被拒绝"}
			}
		}
	}
	raw, has := p.Spec.Resources.Limits["pids"]
	if !has { // 不写就沿用节点口径
		return result{p.Metadata.Name, "unset", fmtNode(nodeLimit), "OK", "沿用节点口径"}
	}
	n, err := strconv.Atoi(strings.ReplaceAll(raw, "\"", ""))
	if err != nil || n < 128 || n > 16384 {
		return result{p.Metadata.Name, raw, "-", "REJECT", "超出合法区间 128–16384"}
	}
	if cgroupV1 {
		return result{p.Metadata.Name, raw, "-", "REJECT", "cgroup v1 节点 admission 拒绝"}
	}
	if !cgroupsPerQOS { // 最阴的一种：被接受，但不生效
		return result{p.Metadata.Name, raw, "-", "SILENT",
			"cgroupsPerQOS=false，Pod 级 cgroup 不建，限制静默不生效"}
	}
	if nodeLimit < 0 {
		return result{p.Metadata.Name, raw, raw, "OK", "节点不限，直接采用请求值"}
	}
	if n > nodeLimit {
		return result{p.Metadata.Name, raw, strconv.Itoa(nodeLimit), "CAPPED",
			"高于节点上限，kubelet 截断并回写 PIDLimitCapped 事件"}
	}
	return result{p.Metadata.Name, raw, raw, "OK", "低于节点上限，按请求值生效"}
}
```

拿 8 个样本跑一遍（节点 `podPidsLimit=4096`）：

| Pod | 请求值 | 生效值 | 判定 |
|---|---|---|---|
| agent-sandbox | 512 | 512 | OK |
| log-collector | unset | 4096 | OK |
| hostpid-1024 | 1024 | 1024 | OK |
| capped-8192 | 8192 | 4096 | CAPPED（带事件） |
| too-small | 100 | - | REJECT（低于 128） |
| too-big | 20000 | - | REJECT（高于 16384） |
| bad-requests | 512 | - | REJECT（写了 requests.pids） |
| bad-container-level | 容器级 | - | REJECT（写在容器上） |

再切两个场景，输出会变：`-cgroup-v1` 时 `agent-sandbox` 与 `hostpid-1024` 全部转 REJECT；`-cgroups-per-qos=false` 时 `agent-sandbox` 变成 SILENT——Pod 被接受、跑得好好的，限制一点没生效。这个 SILENT 是最容易在灰度里漏掉的状态。

---

## 六、fork 风暴：4096 的预算撑不过两秒

限制值定多少，取决于预算被吃掉的速度。我拉了个 fork 风暴实验：循环 `exec.Command("/bin/sleep", "8").Start()`，记录耗时和 `pids.current`。

```bash
$ ./forkstorm
拉起 300 个 sleep 子进程耗时 167ms，pids.current: 172 -> 472
```

300 个 task 用了 167 毫秒，约 1800 个/秒。换算一下：

| 场景 | 预算 | 理论耗尽时间 |
|---|---|---|
| 节点 podPidsLimit=4096，无单 Pod 限制 | 4096 | ≈2.3 秒 |
| 单 Pod limits.pids=512 | 512 | ≈0.3 秒 |
| 单 Pod limits.pids=128（下界） | 128 | ≈0.07 秒 |

所以单 Pod 限制的价值不在"能挡多少"，而在于**把爆炸半径从节点缩到一个 cgroup**：同样两秒钟，以前是整个节点所有 Pod 一起 fork 失败，现在只有那个沙箱自己的 `fork` 报 EAGAIN，Fluent Bit 和 mesh sidecar 照常跑。这也是为什么给 agent 沙箱定 256–512 这种值就够了：它不需要跑完，只需要不扩散。

顺带算一笔预算余量，免得把限制卡到正好。假设一个 512 的沙箱 Pod：常驻 Go 服务占 5 个线程（实测），每 8 秒一次的 exec 探针在执行瞬间大约再起 2–3 个进程，一次 PreStop hook 起 1–2 个，`kubectl exec` 进个 shell 又要 1–2 个。按最坏情况叠加，稳态 5 + 探针 3 + hook 2 + 手工调试 2 ≈ 12 个 task，占 512 的 2.3%。也就是说真正留给"失控进程"的空间是那剩下的 97.7%——限制值定得太小（比如贴着 128 下界写）反而会先把探针打挂，Pod 表现是 `exec probe failed` 而不是 fork 报错，排查起来更绕。

| limits.pids | 稳态占用（假设） | 留给突发进程 | 观察到的症状 |
|---|---|---|---|
| 128 | 12 | 116 | 探针/调试挤兑时先失败 |
| 512 | 12 | 500 | 只有真 fork 风暴才撞墙 |
| 4096 | 12 | 4084 | 基本挡不住扩散，只剩节点兜底 |

第三行就是"写了但没用"的典型：值太大等于没设，该收紧的地方还得收紧。

---

## 七、六个会让限制失效的坑

按踩到的概率排序：

1. **`cgroupsPerQOS: false`**：kubelet 不建 Pod 级 cgroup，Pod 照样被接受，`pids.max` 根本没人写。静默失效，最坑。
2. **cgroup v1 混合集群**：调度器只认 `declaredFeatures` 里的 gate 声明，**不看 cgroup 版本**。所以 Pod 可能被调到一台 cgroup v1 节点，然后 kubelet 在 admission 阶段把它拒掉、Pod 直接 Failed。灰度期务必给 v1 节点打标签隔离；这类混合版本问题在[1.38 升级自检](/devops/kubernetes-v1-38-breaking-changes-preflight-go-scanner-2026)里也踩过一次。
3. **gate 回滚会打挂运行中的 Pod**：`TechPreviewNoUpgrade` 一关、kubelet 重启，会重新 admit 所有在跑的 Pod；带 `limits.pids` 的那些因为字段不再被识别，会被标记 Failed。已经上生产的话，回滚窗口要算进去。
4. **不能 in-place 改**：`limits.pids` 在运行中的 Pod 上是 immutable，CPU/内存能 resize，它不能。要调只能重建。
5. **下界 128 别硬压**：多容器 Pod 里每个 exec 探针、每个 PreStop hook 都会临时 fork 进程，压到 128 以下的写法 API 本来也不收。真需要更紧的隔离，靠 seccomp 和用户命名空间，别指望 PID 数。
6. **hostPID 也拦得住**：`hostPID: true` + `limits.pids: 1024`，PID 命名空间共享，但 cgroup 的 `pids.max` 独立生效，照样卡在 1024。这点反直觉，但是对的。

另外两个"不算坑但要知道"：`pids` 不参与调度，调度器不会因为 `limits.pids` 做 bin-packing；设了 `limits.pids` 也不影响 QoS 分级，只设 pids + Guaranteed 的 CPU/内存，QoS 依然是 Guaranteed。

---

## 八、现在该不该上

| 你的集群情况 | 建议 |
|---|---|
| cgroup v2 + 1.38 + 有跑不可信代码的 Pod | 开 gate 试用，先给沙箱类工作负载上 256–512 |
| 还在 cgroup v1 | 别开，先去把节点升到 v2，顺便确认 `systemd.unified_cgroup_hierarchy=1` |
| 托管 K8s（云厂商控制面） | 看厂商是否已开 `PerPodPIDLimit`，控制面 gate 你改不了 |
| 依赖 LimitRange 统一兜底 | 现在还没有，等 Beta（1.39 计划），中间用 admission policy 填 |

这张表背后其实是个成本问题：Alpha 的代价不是一个 gate 开关，而是三件事同时做对——控制面与 kubelet 双开 gate、混合 cgroup 版本的节点池隔离、以及回滚前先确认没有生产 Pod 带着 `limits.pids` 在跑。任何一条漏了，结果都是"Pod 直接 Failed"或者"限制静默不生效"，两者都不好排查。

我自己的灰度顺序是三段：先只在沙箱节点池（cgroup v2、gate 已开）给单个非关键沙箱上 512（沙箱本身用什么姿势跑，可参考[Agent Sandbox CRD 那篇](/devops/kubernetes-agent-sandbox-crd-2026)），观察 24 小时的 `pids.events`、探针失败率和一个故意压测的 fork 用例；稳定后扩到该节点池所有不可信工作负载；最后再考虑把 `podPidsLimit` 整体调高、让可信 Pod 吃满节点预算。中间任何一步出现 `PIDLimitCapped` 事件，都说明 Pod 请求值和节点值的关系没对齐，先停在那一步查。

如果你的集群还在 1.37 或更早，这个特性根本不存在，`limits.pids` 会被 API server 当成未知字段拒掉——这也意味着同一份 manifest 在 1.37 和 1.38 上的表现不同，滚动升级期间要留意 CI 里 kubectl 和 API server 的版本差。

Beta 的路线图里明确写了：默认开启 gate、LimitRange 支持 pids、在 `status.resources` 回显生效值、以及考虑把 cgroup v2 变成 Node Declared Features 的硬性要求。前三项都是"能用得舒服"的事，第四项才是真正解决问题的那一条——一旦 cgroup 版本进入调度过滤，第 2 个坑就不存在了。

在那之前，我的做法是：gate 只在专门的沙箱节点池开，manifest 侧用预检器拦错误配置，节点侧用 `pids.max` 做真实核对，三者缺一不可。毕竟这个特性最大的特点就是——**写错了不会报错，只是不生效**。

## 参考资料

- [Kubernetes v1.38: Per-Pod PID Limits in Alpha（官方博客，2026-12-23）](https://kubernetes.io/blog/2026/12/23/kubernetes-v1-38-per-pod-pid-limits/)
- [KEP-6063: Per-Pod PID Limits](https://github.com/kubernetes/enhancements/issues/6063)
- [Kubernetes v1.38 Release Notes](https://kubernetes.io/blog/2026/12/16/kubernetes-v1-38-release/)
- [Linux cgroup v2 pids controller 文档](https://docs.kernel.org/admin-guide/cgroup-v2.html#pid)

顺带一提，上一篇拆的是 1.38 的 [Pod 级资源 GA 与 in-place resize](/devops/kubernetes-1-38-pod-level-resources-swap-inplace-resize-go-audit-2026)，两者共用同一套 Pod 级 resources 机制；如果你的服务是用 Go 读 cgroup 指标做自监控的，[gopsutil 在 cgroup v2 下的口径校准](/dev/backend/golang/gopsutil-cgroup-v2-container-metrics-calibration-2026) 也得一起改，`pids.current` 的线程口径和它读的 `pids` 是一回事。
