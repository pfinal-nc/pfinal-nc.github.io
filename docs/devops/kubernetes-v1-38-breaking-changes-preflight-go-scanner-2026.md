---
title: "Kubernetes v1.38 升级前自检：5 项破坏性变更与 Go 扫描"
date: 2026-11-28 07:00:00
author: PFinal南丞
tags:
  - kubernetes
  - devops
  - golang
  - cgroup
  - upgrade
description: "Kubernetes v1.38 定于 12 月 16 日发布，官方 Sneak Peek 里有几条会直接打断升级：kubelet 拒收 cgroupDriver、运行时必须先于 kubelet 就绪、webhook 收不到授权评审请求。本文逐条拆解，并用 Go 写一个静态扫描器把清单里的雷先排掉。"
keywords:
  - Kubernetes v1.38
  - K8s 升级检查
  - cgroupDriver
  - kubelet 启动失败
  - cgroup v1 移除
  - admission webhook
  - kuberc
  - kubectl WebSocket
  - Go 静态扫描
  - 集群升级清单
---

## 一、先把结论放前面：这次升级的坑不在功能，在启动顺序

Kubernetes v1.38 计划在 **2026 年 12 月 16 日**发布。官方在 11 月 23 日放出的 Sneak Peek 里，功能增强占了大部分篇幅（kuberc 毕业、Pod 级资源毕业、DRA 可分区设备毕业、EvictionRequest API 进 alpha），但真正会让升级失败的是三件"不起眼"的改动：

1. **kubelet 默认拒收配置文件里的 `cgroupDriver` 字段**，改由 CRI 的 `RuntimeConfig` RPC 向容器运行时查询；
2. 因此 **容器运行时必须先于 kubelet 就绪**，否则 kubelet 在注册节点之前就退出；
3. 配套地，**kubeadm 不再默认写 `cgroupDriver: systemd`**，preflight 检查会对不支持该 RPC 的运行时直接报错。

这三条串起来意味着：过去"先起 kubelet 再拉起 containerd"或者"containerd 慢半拍也能自愈"的节点，v1.38 上会变成**节点根本不上线**——不是降级，是掉线。滚动升级时如果第一批节点全军覆没，回滚还得多等一个 kubelet 重启周期。

另外两条属于"静默失效"，不会报错但会让你的安全审计出现空洞：env 变量和 kuberc 的 `name` 字段被移除后不生效；webhook 从 v1.37 起默认收不到认证授权类虚拟资源的写入请求。

把五条变更整理成一张表，先看影响面：

| # | 变更 | 类型 | 谁会被打到 | 失效方式 |
|---|---|---|---|---|
| 1 | kubelet 拒收 `cgroupDriver` | 破坏性 | 手写 kubelet 配置的节点、老 kubeadm 生成的配置 | kubelet 启动失败，节点不注册 |
| 2 | 运行时必须先于 kubelet 报 cgroup driver | 破坏性 | 启动顺序依赖 systemd 并发的节点 | 同上 |
| 3 | cgroup v1 支持收口（`failCgroupV1: false` 只是短期开关） | 渐进移除 | CentOS 7 / 老 Ubuntu / 老 Photon 节点 | 未来版本直接起不来 |
| 4 | webhook 不再收到 TokenReview / SubjectAccessReview 等 | 行为变更 | 靠 webhook 做审计或注入的集群 | 静默失效 |
| 5 | kubectl WebSocket 开关变量、kuberc `name` 字段移除 | 清理 | CI 脚本、kuberc 凭证插件白名单 | 静默失效 |

这也是 [云原生与 DevOps](/devops) 分类里连着第三篇"升级前"的文章——前两篇分别是 IPVS 退场和 Terraform 预演，路子一样：**先在本地把能查的查完，再动生产**。

下面逐条说清楚"为什么"和"怎么查"，然后给一个能批量扫清单的 Go 工具。

## 二、逐条拆解：为什么会打断升级

### 2.1 cgroup driver 从"配置文件"搬到"运行时接口"

kubelet 需要知道容器运行时用 systemd 还是 cgroupfs 来管 cgroup，过去这个值写在 kubelet 配置文件里（`cgroupDriver: systemd`）。问题是它是**运维手填的**，和运行时实际行为没有任何约束关系——填错了就是 kubelet 与 containerd 各管一套 cgroup，pod 资源统计全乱。

v1.38 改成通过 CRI 的 `RuntimeConfig` RPC 问运行时，运行时回报"我建议用 systemd"。这个设计本身是对的，代价是**依赖方向反转**：kubelet 必须先连上运行时才能启动。

结果就是启动顺序从"可以乱"变成"必须对"：

```text
v1.37 及以前：  kubelet 启动 → 读配置里的 cgroupDriver → 连接运行时 → 注册节点
v1.38 及以后：  kubelet 启动 → 连接运行时 → 问 RuntimeConfig 要 cgroup driver → 注册节点
                              ↑ 拿不到就退出，节点永不注册
```

`kubeadm` 的处理方式是 preflight 检查：如果运行时（containerd / CRI-O）版本太老、不支持 `RuntimeConfig`，直接报错拦住你，而不是让你升到一半才发现节点起不来。

### 2.2 webhook 收不到"虚拟资源"的写入

TokenReview、SubjectAccessReview、SelfSubjectRulesReview 这些资源并不真正存在对象，它们是 API server 的 RPC 式端点。过去有集群用 ValidatingWebhook 监听它们做审计或二次授权，v1.37 起 `ExcludeAdmissionWebhookVirtualResources` 默认开启，webhook 就再也收不到了。官方给的两个信号很明确：

- 创建/更新 webhook 配置、rules 里写了这些资源时，API server 返回 **deprecation warning**；
- API server 启动时会把**已存在的受影响配置写进日志**。

所以这条不需要你猜，翻 apiserver 启动日志就能拿到清单：

```bash
kubectl -n kube-system logs deploy/kube-apiserver | grep -i "virtual resource" | head
```

### 2.3 cgroup v1 的"短期开关"不是许可

`failCgroupV1: false` 从 v1.35 起就存在，作用只是让 kubelet 在 cgroup v1 节点上别直接拒绝启动。它从来不是"支持 cgroup v1"，只是"给你时间迁移"。v1.38 里这个开关还在，但官方明确写了"planned to be removed in a future release"。

判断节点是不是 v1 很简单，看 `/sys/fs/cgroup` 挂的是什么：

```bash
stat -fc %T /sys/fs/cgroup    # cgroup2fs = v2，tmpfs = v1
```

顺带说一句，cgroup v2 不只是"新版本"，它直接决定了一批资源语义：memory.max 与 GOMEMLIMIT 的对齐、cpu.weight 与 cpu.max 的区别、pids.current 统计的是线程数而不是进程数。这些我在讲 [GOMAXPROCS 容器感知](/dev/backend/golang/go-1-25-container-aware-gomaxprocs-2026)时踩过一遍，迁 v2 之前值得先读。

### 2.4 Pod 级资源 + LimitedSwap 的隐性变化

这一条容易被忽略，因为它只在"同时满足三个条件"时才出问题：Linux 节点 + cgroup v2 + `LimitedSwap` + 用了 Pod 级资源（v1.38 毕业为 stable）。变化是：kubelet 开始按 **Pod 级**内存设置分配 swap。于是那些"Pod 级 request == Pod 级 limit、但容器级 request 更小"的工作负载，会突然拿不到任何 swap。

这类"毕业即行为变化"的坑，检查方法只能靠清单：把带 `spec.resources`（Pod 级）的 workload 列出来，再对照节点 kubelet 的 `memorySwap` 配置。

### 2.5 两条静默失效

kubectl 从 v1.30 起默认用 WebSocket 跑 exec/attach/cp，v1.31 起 port-forward 也切了；`KUBECTL_REMOTE_COMMAND_WEBSOCKETS` 和 `KUBECTL_PORT_FORWARD_WEBSOCKETS` 是用来关掉这个行为的开关。v1.38 移除后，行为固定为"先试 WebSocket，失败回退 SPDY"，脚本里再设置这两个变量只有心理安慰作用。

kuberc 的 `name` 字段同理：`kubectl.config.k8s.io/v1beta1` 里允许用 `name` 作为 `command` 的别名，v1 稳定版 API 不再保留 `name`。如果你的凭证插件白名单这么写：

```yaml
credentialPlugin:
  allowlist:
    - name: cloud-plugin
      command: kubectl-cloud
```

升到 v1.38 后这条白名单可能整条失效（取决于实现对未知字段的处理），最稳的做法是提前改成只用 `command`。

## 三、用 Go 把"清单里的雷"批量化

上面五条里，有四条是**纯静态可查**的：kubelet 配置字段、webhook 规则、kuberc 字段、CI 脚本变量。这类检查最适合写成一个能在 CI 里跑的扫描器——比人肉 grep 可靠，也比等 kubeadm preflight 报错早得多。

我写了一个零依赖的版本，核心是"按文件类型分流规则"，而不是硬上一套 YAML 解析：

```go
func detectKind(path string, head []string, content string) fileKind {
	base := strings.ToLower(filepath.Base(path))
	switch {
	case base == "kuberc":
		return kindKuberc
	case strings.Contains(content, "ValidatingWebhookConfiguration") ||
		strings.Contains(content, "MutatingWebhookConfiguration"):
		return kindWebhook
	case strings.Contains(content, "KubeletConfiguration") || reCgroupDriver.MatchString(content):
		return kindKubelet
	case strings.HasSuffix(base, ".sh") || strings.Contains(base, "ci"):
		return kindScript
	}
	return kindUnknown
}
```

### 3.1 webhook 那条最容易写错

第一版我把"行里出现 `resources` 且含 `tokenreviews`"当成命中条件，结果一个都没扫到。原因很基础：YAML 的列表项在**下一行**。

```yaml
rules:
  - operations: ["CREATE"]
    apiGroups: ["authentication.k8s.io"]
    resources:
      - tokenreviews        # ← 命中在这一行，不在 resources 那一行
```

改成按 `- ` 前缀的列表项判断，并且只对 webhook 类型文件生效，避免误报：

```go
case kindWebhook:
	trim := strings.TrimSpace(strings.ToLower(ln))
	if strings.HasPrefix(trim, "- ") {
		for _, r := range virtualResources {
			if strings.HasPrefix(strings.TrimPrefix(trim, "- "), r) {
				out = append(out, Finding{path, i + 1, "KUB-5793",
					"webhook 规则命中虚拟资源 " + r + "，v1.37 起默认收不到",
					"从 rules.resources 移除该类条目；依赖它做审计的改用 APF/audit"})
				break
			}
		}
	}
```

### 3.2 另一个我自己踩的坑：Walk 吞掉根目录错误

`filepath.Walk` 在根路径不存在时，会把错误交给回调；我的回调写了"出错就跳过"，于是扫描结果是**0 个文件、0 条命中，退出码 0**——看起来一切正常，实际上是路径写错了。

这种"静默成功"在巡检工具里是最危险的形态，因为它会被接进 CI 当绿灯用。修法是把根目录错误单独提出来，非零就退出：

```go
files, err := walk(root)
if err != nil {
	fmt.Fprintln(os.Stderr, "walk:", err)
	os.Exit(1)
}
if len(files) == 0 {
	fmt.Fprintln(os.Stderr, "扫描到 0 个文件，检查路径是否正确")
	os.Exit(2)
}
```

### 3.3 跑起来长什么样

拿一份典型的"老配置"目录（kubelet 配置 + webhook + kuberc + CI 脚本）实测输出：

```text
demo/kubelet.yaml:3 [KUB-4033] kubelet 显式配置 cgroupDriver，v1.38 默认拒绝该字段
    -> 删掉该字段，让 kubelet 通过 CRI RuntimeConfig 向运行时查询
demo/kubelet.yaml:4 [KUB-5573] failCgroupV1: false，仍在使用 cgroup v1
    -> 排期迁 cgroup v2；这是短期开关，未来版本会移除
demo/webhook.yaml:11 [KUB-5793] webhook 规则命中虚拟资源 tokenreviews，v1.37 起默认收不到
demo/webhook.yaml:12 [KUB-5793] webhook 规则命中虚拟资源 subjectaccessreviews，v1.37 起默认收不到
demo/kuberc:4 [KUB-3104] kuberc 凭证插件允许列表用了 name 字段
demo/ci.sh:2 [KUB-4006] 脚本仍设置 kubectl WebSocket 开关环境变量
扫描 4 个文件，命中 6 条，耗时 10.88 ms
```

## 四、实测数据：准确率与吞吐

为了确认规则不误报，我构造了 10 类样本、每类 5 份共 50 个文件，其中 5 类带问题（kubelet 字段、cgroup v1 开关、webhook 虚拟资源、kuberc name、CI 变量），5 类是对照组（干净 kubelet、只监听 pods 的 webhook、用 command 的 kuberc、普通 apply 脚本、Deployment）：

| 指标 | 结果 |
|---|---|
| 样本量 | 50 个文件（10 模板 × 5） |
| 真阳性 tp | **30 条**（每条规则都被命中，webhook 那类含 2 条） |
| 假阳性 fp | **0** |
| 漏报 fn | **0** |
| 吞吐 | 400 个文件 **94.5 ms**，约 **0.236 ms/文件** |

| 扫描规模 | 预估耗时 |
|---|---|
| 一个仓库（400 文件） | 0.1 秒 |
| 一个中等集群导出（2000 个清单文件） | 约 0.5 秒 |
| 全公司 100 个仓库串行 | 约 10 秒（建议并行到 8 worker 以内） |

需要说明的是：这个准确率是在**我构造的样本**上得到的，不代表真实环境。真实清单里一定有更花哨的写法（Helm 模板渲染后的多文档 YAML、`resources: [tokenreviews]` 的行内数组、kustomize patch），所以我把规则设计成"只报可确认的字段"，宁可漏一点也不要假阳性——巡检工具一旦开始狼来了，就没人看了。

## 五、集群侧怎么查：静态之外的三条命令

清单只能反映"声明"，集群里的实际状态还得单独查。三条命令覆盖剩下的检查点：

```bash
# 1) 节点 kubelet 的实配（configz 会暴露 cgroupDriver 字段是否存在）
kubectl get --raw "/api/v1/nodes/$(kubectl get nodes -o jsonpath='{.items[0].metadata.name}')/proxy/configz" \
  | jq '.kubeletconfig | {cgroupDriver, failCgroupV1, memorySwap}'

# 2) 运行时报告的 cgroup driver（containerd 走 crictl info）
crictl info | jq '.config.cgroupDriver'

# 3) webhook 现状：导出后交给扫描器
kubectl get validatingwebhookconfigurations -o yaml > webhooks.yaml
kubectl get mutatingwebhookconfigurations -o yaml >> webhooks.yaml
```

第 2 条在 v1.38 上是**前置条件**：`crictl info` 拿不到 `config.cgroupDriver` 的运行时，kubelet 升级后一定起不来。这也是升级前唯一必须"卡点验证"的项，其他都可以事后修。

## 六、上线顺序：把 12-16 那天的操作写成清单

| 阶段 | 动作 | 通过标准 | 失败怎么办 |
|---|---|---|---|
| T-7 天 | 扫描清单 + 检查运行时版本 | 扫描 0 命中（或已修完）；运行时支持 `RuntimeConfig` | 先升 containerd / CRI-O，再谈 k8s |
| T-3 天 | 改配置：删 `cgroupDriver`、kuberc 改 `command`、清 CI 变量 | preflight 无告警 | — |
| T-1 天 | 灰度 1 台控制面 + 1 台工作节点 | 节点 Ready，exec 正常，pod 资源统计正常 | 回滚 kubelet 版本，保留运行时 |
| 当天 | 按"控制面 → 工作节点"滚动 | 每批全绿再下一批 | 停批，别继续 |
| T+1 天 | 复查 apiserver 日志的 deprecation warning | 0 条 | 补漏 |
| T+30 天 | 排 cgroup v1 迁移 | 全部 `cgroup2fs` | 这个不排，下个大版本直接爆炸 |

顺序上有一条容易搞反的：**运行时先行**。kubeadm 的 preflight 会替你拦，但如果你用 kubelet 二进制直接替换（很多自建发行版这么干），就没有这层保护了。我建议在替换前手动跑一遍 `crictl info`，把输出里的 `cgroupDriver` 存档，出问题时对比。

## 七、六个实战坑

1. **`cgroupDriver` 删了不等于万事大吉**。kubelet 还得能从运行时拿到 driver。运行时版本太老时，删字段只会把"配置冲突"变成"启动失败"，错误更晚、更难查。
2. **kubeadm 生成的配置会残留**。老集群的 `/var/lib/kubelet/config.yaml` 里几乎肯定有 `cgroupDriver: systemd`，用 kubeadm 升级不会自动删，得手动清。
3. **webhook 的失效是静默的**。审计类 webhook 挂了不会告警，只会少数据。升级后要抽查审计表，确认 TokenReview 类事件还在。
4. **Pod 级资源和 swap 的交互要看容器级 request**。只看 Pod 级 limit 会漏掉"容器 request 更小、仍想用 swap"的情况。
5. **cgroup v1 节点别指望 `failCgroupV1: false` 过期**。它只是把爆炸推后，迁移窗口要按季度排。
6. **扫描器要接进 CI，不要只手动跑一次**。v1.38 之后每升一个版本都有一批新清理项，规则集是可以复用的资产。

最后补一句时间预期：Sneak Peek 明确写了"信息基于当前发布状态，正式发布前可能变化"。12 月 16 日之前，`cgroupDriver` 相关的 KEP-4033 实现细节和 preflight 行为都还有微调空间，所以上面所有命令建议在 RC 阶段先在测试集群跑一遍——尤其是 `configz` 的字段结构，v1.37 → v1.38 之间可能变。

## 参考资料

- [Kubernetes v1.38 Sneak Peek（官方博客，2026-11-23）](https://kubernetes.io/blog/2026/11/23/kubernetes-v1-38-sneak-peek/)
- [KEP-4033: Discover cgroup driver from CRI](https://kep.k8s.io/4033)
- [KEP-5573: Remove cgroup v1 support](https://kep.k8s.io/5573)
- [KEP-5793: Manifest Based Admission Control Config](https://kep.k8s.io/5793)
- [KEP-4006: Transition from SPDY to WebSockets](https://kep.k8s.io/4006)
- [KEP-3104: Separate kubectl user preferences from cluster configs](https://kep.k8s.io/3104)
- [站内：kube-proxy IPVS 后端移除与 nftables 迁移](/devops/kube-proxy-ipvs-backend-removal-nftables-migration-2026)
- [站内：Kubernetes 1.37 正式发布要点](/devops/kubernetes-1-37-release-highlights-2026)
