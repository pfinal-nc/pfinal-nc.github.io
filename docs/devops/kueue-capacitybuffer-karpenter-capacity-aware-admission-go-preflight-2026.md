---
title: "Kueue × Karpenter CapacityBuffer：容量感知准入与 Go 预检器"
date: 2026-12-10 07:00:00
author: PFinal南丞
tags:
  - devops
  - kubernetes
  - kueue
  - karpenter
  - golang
description: "Kueue v0.21 新增 CapacityBuffer 准入检查，让队列等 Karpenter 把节点起来再放行作业。本文拆开等待流程与状态语义，给出 0.21 + 1.14 的可运行配置、8 条 wiring 规则与 600 份清单的 Go 预检实测，并解释「buffer 有位置」不等于「节点已就绪」。"
keywords:
  - Kueue
  - Karpenter
  - CapacityBuffer
  - Kubernetes 调度
  - 容量感知准入
  - 批处理队列
  - GPU 集群
  - Go
  - KEP-5133
---
# Kueue × Karpenter CapacityBuffer：容量感知准入与 Go 预检器

Kueue 管「谁先跑」，Karpenter 管「节点从哪来」。这两件事以前各管各的：Kueue 只看 ClusterQueue 里还剩多少配额，配额够就放行，根本不管这会儿集群里有没有能装下 Pod 的节点。

2026 年 12 月 8 日，Kubernetes 官方博客发了一篇《Kueue Now Works with Karpenter》，介绍 Kueue v0.21 新增的 **CapacityBuffer 准入检查**——让 Kueue 先问自动扩缩器要容量，等到容量就绪再准入。这篇不讲新闻，讲怎么把它配对、怎么验收、以及它现在到底还差什么。

## 一、配额不是容量：一个存在了很多年的错位

Kueue 的准入判断非常朴素：作业要 32 张 GPU，ClusterQueue 的 `nvidia.com/gpu` 配额还剩 32，那就可以跑。问题是配额是**预算**，不是**现货**。

一个团队完全可以有 16 张 GPU 的配额，而集群里一张 GPU 节点都没有——节点是按需才扩出来的。于是 Kueue 一放行，Job 立刻创建 Pod，Pod 进入 `Pending`，等 Karpenter 把机器拉起来。这期间有两笔账同时亏：

- **配额空转**：这 16 张 GPU 的配额已经被这个作业占住，队列里后面的作业明明可以先用别的资源，却只能排队。
- **分布式训练的碎片化启动**：8 个 worker 不会同时就绪，先起来的几个 worker 抱着昂贵的卡干等剩下的 worker。梯度同步的作业只按最慢的那个 worker 推进，先到的部分等于纯烧钱。

对 Cluster Autoscaler，Kueue 早就用 `ProvisioningRequest` 准入检查解决了这个问题：队列向 CA 请求容量，等 CA 报告 provisioned 再准入。但 Karpenter 不实现 `ProvisioningRequest`——它是 sig-autoscaling 体系里的另一套实现，所以用 Karpenter 的集群一直卡在这个缝里。

CapacityBuffer 就是为这道缝补的接口：把「向自动扩缩器申请容量」抽象成一个 sig-autoscaling 的 API，谁实现谁就能接。Cluster Autoscaler、Karpenter、GKE 都能对接，Kueue 侧只需要一个准入检查插件。

## 二、等待流程：五步，以及那一步超时

Kueue v0.21 的 CapacityBuffer 准入检查，走的是这样一条链路：

1. Kueue 照常为作业预留配额（此时作业还没真正跑起来）。
2. Kueue 为该作业的 Pod 创建一份 `CapacityBuffer` 资源，说明「我要 N 个这种形状的 Pod 的位置」。
3. Karpenter 看到这个 buffer，开始按需加节点。
4. Karpenter 报告 buffer 有位置了，Kueue 才准入，Job 才真正启动到这批容量上。
5. 如果容量在 `timeoutSeconds` 之前没到，Kueue 释放配额、把作业退回队列，稍后重试。

第 5 步是整个设计里最容易被忽略的一环。没有它，容量申请失败就会把配额永久吊死；有了它，最坏情况是「排队时间变长」而不是「队列停摆」。但反过来说，超时时间设得太短，正常扩容也会被误判成失败——这一点后面用预检器专门盯。

**关键状态语义**：Kueue 侧看到的是「buffer 有位置」；Karpenter 侧的实际含义是「我已经为这些虚拟 Pod 留出了能装下的节点」。Karpenter 会把持有 buffer Pod 的节点标记为有 buffer（`Node has buffer pods`），这类节点不会被当成空节点回收，替换节点也必须装得下 buffer Pod——这是把「预备容量」真的保住，而不是嘴上说说。

## 三、把 alpha 打开：Kueue 0.21 + Karpenter 1.14

这套东西目前是 alpha，默认关闭，两侧都要手动开。前置条件如下：

| 组件 | 最低版本 | 需要的开关 | 默认 |
|---|---|---|---|
| Kueue | v0.21 | 安装 alpha API + `CapacityBufferACC` feature gate | 关闭 |
| Karpenter | v1.14 | `CapacityBuffer` feature gate | 关闭 |
| 容器运行时 | 任意 | 无要求 | — |
| 云厂商 | AWS provider v1.14 起支持；Azure / AKS NAP 尚不支持 | — | — |

Karpenter 开 gate 的方式（Helm 部署）：

```bash
helm upgrade karpenter oci://public.ecr.aws/karpenter/karpenter -n karpenter \
  --reuse-values \
  --set settings.featureGates.capacityBuffer=true
```

或者直接用启动参数：`--feature-gates CapacityBuffer=true`。注意这个 gate 在 Karpenter 的 settings 表里是 `Alpha / false / since v1.14.x`，也就是说它随时可能改语义，别往生产直接推。

Kueue 侧要三份对象：一份 `CapacityBufferConfig` 说明等什么资源、等多久；一份 `AdmissionCheck` 把控制器指过去；ClusterQueue 里声明使用这个检查。

```yaml
# 1) 等什么、等多久
apiVersion: kueue.x-k8s.io/v1alpha1
kind: CapacityBufferConfig
metadata:
  name: gpu-capacity-buffer
spec:
  managedResources:
  - nvidia.com/gpu
  timeoutSeconds: 600      # 不设就是无限等，配额会被吊住
---
# 2) 谁来等
apiVersion: kueue.x-k8s.io/v1beta1
kind: AdmissionCheck
metadata:
  name: capacity-buffer
spec:
  controllerName: kueue.x-k8s.io/capacity-buffer
  parameters:
    apiVersion: v1
    kind: ConfigMap
    name: gpu-capacity-buffer
---
# 3) 哪个队列用它
apiVersion: kueue.x-k8s.io/v1beta1
kind: ClusterQueue
metadata:
  name: team-a-gpu
spec:
  resourceGroups:
  - coveredResources: ["cpu", "memory", "nvidia.com/gpu"]
    flavors:
    - name: default
      resources:
      - name: "cpu"
        nominalQuota: 96
      - name: "memory"
        nominalQuota: 768Gi
      - name: "nvidia.com/gpu"
        nominalQuota: 32
  admissionChecksStrategy:
    admissionChecks:
    - name: capacity-buffer
```

跑起来之后，验证不是看 Job 有没有 Running，而是看两个对象的 condition：

```bash
# 作业是否卡在准入检查上
kubectl get workloads.kueue.x-k8s.io -A \
  -o custom-columns=NS:.metadata.namespace,NAME:.metadata.name,ADMITTED:.status.conditions[?(@.type=="Admitted")].status

# buffer 是否已经拿到位置；FitsExistingCapacity 说明虚拟 Pod 都装得下
kubectl get capacitybuffers.autoscaling.x-k8s.io -A \
  -o jsonpath='{range .items[*]}{.metadata.namespace}/{.metadata.name}{"\t"}{.status.conditions[?(@.type=="Provisioning")].reason}{"\n"}{end}'
```

如果 `Provisioning` 一直停在别的 reason，而 workload 的 `Admitted` 是 False，那就是在等 Karpenter 加机器，不是 Kueue 卡了。

## 四、六个写错就静默失效的配置点

这套 alpha 最大的坑不是报错，而是**不报错**。下面几条是我在写预检器时逐条对着设计推出来的：

| 字段 | 常见错法 | 后果 |
|---|---|---|
| `AdmissionCheck.spec.controllerName` | 写成 `provisioning-request` | 插件不是 capacity-buffer，队列照旧「有配额就放」，等于没装 |
| `spec.parameters.name` | 指向一个不存在的 CapacityBufferConfig | 检查无法初始化，workload 一直不 admitted，看起来像调度坏了 |
| `CapacityBufferConfig.spec.managedResources` | 留空 | 不知道要等什么资源，buffer 建了也没意义 |
| `managedResources` 的资源名 | 写裸名 `gpu` | 扩展资源必须带域名前缀，`gpu` 不会被识别成 `nvidia.com/gpu` |
| `timeoutSeconds` | 不设 | 容量永远不来时配额无限期被占 |
| `timeoutSeconds` | 设成 120 秒，而节点要 4 分钟才起来 | 每一轮都超时，作业在队列里反复进出，实际吞吐下降 |

第一条尤其危险：`controllerName` 写错时 Kueue 不会拦你，ClusterQueue 里的 `admissionChecks` 也照常能引用，只是那个检查永远不会让作业等待。这类「配置看着对、行为不对」的问题，用 kubectl 肉眼看不出来，只能靠静态规则兜。

## 五、Go 预检器：把 wiring 校验放进 CI

思路和之前写 [Argo CD 3.6 服务端 diff 预检](/devops/argocd-3-6-server-side-diff-otlp-migration-go-preflight-2026)、[K8s 1.38 破坏性变更扫描](/devops/kubernetes-v1-38-breaking-changes-preflight-go-scanner-2026) 一样：把队列和准入检查的 YAML 当输入，跑一遍跨对象引用。工具只依赖 `gopkg.in/yaml.v3`。

```go
// 解析时只留关心的字段，一个文件里可以有多份对象
dec := yaml.NewDecoder(bytes.NewReader(raw))
for {
    var node yaml.Node
    if err := dec.Decode(&node); err != nil {
        if err.Error() == "EOF" {
            break
        }
        return nil
    }
    if node.Kind != yaml.DocumentNode || len(node.Content) == 0 {
        continue
    }
    var kind struct {
        Kind string `yaml:"kind"`
    }
    _ = node.Content[0].Decode(&kind)
    switch kind.Kind {
    case "CapacityBufferConfig":
        // 收进 bufByName，后面按名字解析 parameters 引用
    case "AdmissionCheck":
        // controllerName 必须等于 kueue.x-k8s.io/capacity-buffer
    case "ClusterQueue":
        // 收集 coveredResources 与 admissionChecks 引用
    }
}
```

规则一共 8 条，FAIL 阻断、WARN 提示：

| 规则 | 检查内容 | 级别 |
|---|---|---|
| R1-controller | `controllerName` 是否为 `kueue.x-k8s.io/capacity-buffer` | FAIL |
| R2-param | `parameters.name` 是否命中真实存在的 CapacityBufferConfig | FAIL |
| R3-resource | `managedResources` 是否为空 | FAIL |
| R4-resource | 资源名是否带域名前缀、是否被任一 ClusterQueue 覆盖 | WARN |
| R5-timeout | 是否设置 `timeoutSeconds` | WARN |
| R6-timeout | `timeoutSeconds` 是否小于节点就绪耗时 | WARN |
| R7-check | ClusterQueue 引用的检查是否存在；检查是否被任何队列使用 | FAIL / WARN |
| R8-gate | 两侧 feature gate 是否都为 true | FAIL |

R8 需要读的是运行参数而不是 YAML，所以工具额外接受 `-gates` / `-karpenter-gates` 两个文本参数，把 controller 的启动参数贴进去即可。判决逻辑很简单，纯字符串扫描：

```go
func gateOn(text, name string) bool {
    for _, part := range strings.Split(text, ",") {
        kv := strings.SplitN(strings.TrimSpace(part), "=", 2)
        if len(kv) == 2 && strings.EqualFold(kv[0], name) && strings.EqualFold(kv[1], "true") {
            return true
        }
    }
    return false
}
```

装进 CI 只有一行，失败即阻断合并：

```bash
go run ./cmd/kueuecheck -root manifests/kueue \
  -gates "CapacityBufferACC=true" \
  -karpenter-gates "CapacityBuffer=false" \
  -provision 240
```

上面这条会直接报出「Karpenter 侧未开启 capacityBuffer，buffer 永远停在 Pending」——这是我在本地故意把 gate 关掉跑出来的真实输出，也是把开关写进代码评审的意义。

## 六、实测：10 组夹具、600 份清单、34 纳秒的 gate 解析

夹具是我按第四节那些错法一份份造出来的，每组一个目录，跑完的结果：

| 夹具 | 结果 | 说明 |
|---|---|---|
| good | FAIL=0 WARN=0 | 基准，三份对象完全对齐 |
| bad-controller | FAIL=1 | controllerName 写成 provisioning-request |
| bad-param | FAIL=1 | parameters 指向不存在的 config |
| bad-empty-res | FAIL=1 | managedResources 为空 |
| bad-queue-ref | FAIL=1 WARN=1 | 队列引用了不存在的检查名，同时原检查无人使用 |
| bad-timeout | WARN=1 | timeout 120 秒小于节点就绪 240 秒 |
| no-timeout | WARN=1 | 未设 timeout，配额可能被无限期占住 |
| bad-bare-res | WARN=1 | 资源名写成裸 `gpu` |
| warn-uncovered | WARN=1 | 等的是 `nvidia.com/gpu-a100`，没有任何队列管这个资源 |
| mixed | FAIL=1 | 两个队列，一个引用错名，另一个正常 |

规模化跑法是把 good 复制成 200 个租户目录，共 600 份清单：

```
files=600 queues=200 checks=200 buffers=200 FAIL=0 WARN=0
real  0m0.025s
```

三跑取中位数都在 24–25 ms，单份清单摊下来 40 微秒左右。基准测试里 `loadBundle` 600 份是 18.3 ms/op、9.7 MB 分配、12.7 万次 alloc；分配几乎全在 yaml.v3 解码上，规则判定本身可以忽略。

`gateOn` 那版是 `Split` + `TrimSpace` 的老写法，142.9 ns / 112 B / 3 allocs。改成手写扫描（不切分、不分配、遇 `=` 直接比 `true`）之后是 **34.38 ns / 0 B / 0 allocs**，快 4.2 倍。对一个每份清单要调十几次的函数，这点差别无所谓；但 gate 解析在 Kueue 和 Karpenter 的 reconcile 循环里是要反复跑的，写法上别留坑。

再补一个队列侧的账。用同一份 `CapacityBuffer` 参数做仿真：8 个 worker 一个作业，首台节点 180 秒就绪，之后每 45 秒到一台，全部就绪后跑 900 秒，6 个作业。

| 模式 | 空转 GPU·s / 作业 | 第一个 worker 开始 | 全部 worker 就绪 | 6 个作业合计空转 |
|---|---|---|---|---|
| 不开 buffer | 1260 | 180 s | 495 s | 7560 GPU·s |
| 开 buffer | 0 | 495 s | 495 s | 0 |

不开 buffer 时，495 秒里先起来的 worker 一直在等后面的兄弟，1260 GPU·s 一张卡也没算出来。开了 buffer，这段空转换成「整体晚 315 秒开始」——配额占用时长一样，但没有任何卡在空转。对按时长计费的 GPU 集群，这就是真金白银。反过来说，如果你的作业不是 gang 类型（比如一堆互相独立的小推理任务），buffer 带来的只有「晚开始」，收益接近零，没必要为它付预备节点的钱。

## 七、生产落地：alpha 的真实边界

官方博客自己列了三条待解问题，加上 Karpenter 文档里的两条，落地前必须知道：

- **buffer 只在 Pod 创建前存在**。Kueue 在作业的 Pod 建好之后就会删掉对应的 buffer。也就是说它保的是「起得来」，不是「一直有备用容量」。想让它长期挂着，需要等 capped CapacityBuffer。
- **各扩缩器状态语义不统一**。Karpenter 可以在「节点还在启动」时就报告 buffer 有位置——`Provisioning` 的 `FitsExistingCapacity` 描述的是虚拟 Pod 能装下，不是节点 Ready。把这两者混为一谈，就会以为准入之后 Pod 立刻能跑。
- **没有「这容量根本要不来」的信号**。Karpenter 目前不区分「暂时没有」和「这个实例类型根本开不出来」，所以 Kueue 只能一直等到超时。超时值因此要按最坏情况设，而不是按平均值。
- **buffer 会挡住节点回收**。持有 buffer Pod 的节点不会被 consolidate 掉，替换节点也要装得下 buffer Pod。省下的空转，是拿闲置节点的账单换的，容量规划要算清楚。
- **`CapacityBuffer` 没有 `/scale` 子资源**。`spec.replicas` 存在，但 HPA/KEDA 不能直接伸缩它，buffer 大小得靠人改或者外部脚本 patch——这也是它以 alpha 出现的又一原因。

对应的落地顺序我会这样排：先在 kwok provider 上把整套 flow 跑通（不需要云账号也能伪造节点生命周期），再到测试集群开 gate、把 `timeoutSeconds` 按实际节点启动时长留 1.5 倍余量，最后才考虑让某个 GPU 队列引用这个检查。整个过程都应该有前面那个预检器兜底，至少保证「配置写错」不会以「调度变慢」的面目出现。

Kueue 这套队列能力在 2026 年已经不是新东西，从 1.37 的 [工作负载感知调度](/devops/kubernetes-1-37-release-highlights-2026) 一路演进过来，逻辑很清楚：调度器的职责正在从「把 Pod 塞进现有节点」变成「先确认容量存在，再决定放谁进去」。CapacityBuffer 是这条路上必须补齐的一环——它把「配额」和「现货」之间那道缝，第一次用 API 的方式缝合了起来。

## 八、结论

1. 配额够不等于跑得动。Karpenter 集群里 Kueue 提前准入是长期存在的浪费，CapacityBuffer 准入检查补的是这个洞，不是新功能叠加。
2. 两侧都要手动开 gate，且都是 alpha（Karpenter v1.14 起 `CapacityBuffer` 默认关闭）。写错 `controllerName` 不会报错，只会静默失效，这比崩溃更难查。
3. 8 条静态规则 + 600 份清单 25 ms 的预检成本，足以放进 CI；gate 解析从 142.9 ns 降到 34.38 ns 说明这类小函数值得手写一遍。
4. 仿真里 6 个 gang 作业从空转 7560 GPU·s 降到 0，代价是整体晚开始 315 秒、预备节点持续计费。是不是划算，取决于你的作业形状和计费方式。

## 参考资料

- Kubernetes Blog, *Kueue Now Works with Karpenter: Capacity-Aware Admission with CapacityBuffers*, 2026-12-08：https://kubernetes.io/blog/2026/12/08/kueue-karpenter-capacitybuffers/
- KEP-5133, *CapacityBuffers*：https://github.com/kubernetes/enhancements/tree/master/keps/sig-autoscaling/5133-capacity-buffers
- Karpenter 文档，Feature Gates（`CapacityBuffer` Alpha，since v1.14.x，默认 false）：https://karpenter.sh/docs/reference/settings/
- Karpenter 升级指南（v1.14 起 CapacityBuffer API 升为 v1beta1，独立 karpenter-crd chart 需同步升级）：https://karpenter.sh/docs/upgrading/upgrade-guide/
- Kueue 文档，Admission Checks：https://kueue.sigs.k8s.io/docs/concepts/admission_check/
