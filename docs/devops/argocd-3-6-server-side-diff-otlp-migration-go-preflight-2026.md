---
title: "Argo CD 3.6 升级实战：服务端 diff 默认化与 OTLP 静默失效排查"
date: 2026-12-06 07:00:00
author: PFinal南丞
tags:
  - argocd
  - gitops
  - kubernetes
  - devops
  - opentelemetry
description: "Argo CD 3.6 让启用 SSA 的应用改走服务端 diff，旧的结构化合并 diff 下线；repo-server 的 OTLP headers 变量改名后旧名静默失效。本文拆解两条机制，附 Go 升级前扫描器与实测数据，含 apiserver 压力估算。"
keywords:
  - Argo CD 3.6
  - 服务端 diff
  - Server-Side Apply
  - GitOps 升级
  - OTLP 采样
  - repo-server
  - OpenTelemetry
  - Kubernetes
  - Go 预检工具
  - apiserver 压力
---

Argo CD 3.6 是那种"升级完集群没炸、但你的告警和看板悄悄变了"的版本。它没有大张旗鼓的新 UI，却在两个最不该出错的地方动了刀：一是 Application 的 Sync 判定逻辑，二是 repo-server 的 trace 上报配置。前者影响自动同步、影响谁半夜被叫起来；后者更阴——旧变量名不再被读取，不报错，trace 就这么断了。

这篇文章不讲发布公告，讲两件事：这两处改动在代码路径上到底改了什么，以及升级前怎么用一个小工具把它们提前扫出来。

## 一、3.6 到底改了什么

3.6 于 2026-11-03 发布 GA，3.6.1 第二天跟上；同期 3.3 分支进入不再支持状态。真正会影响生产的行为变化集中在四处：

| 变化点 | 3.5 的行为 | 3.6 的行为 | 出问题时的表现 |
|---|---|---|---|
| 启用 ServerSideApply 的应用用哪种 diff | 结构化合并 diff，本地近似计算 | 服务端 diff，向 apiserver 发 dry-run | 同步状态抖动、apiserver 负载上升 |
| repo-server 的 OTLP headers 变量 | `ARGOCD_REPO_OTLP_HEADERS` | 只认 `ARGOCD_REPO_SERVER_OTLP_HEADERS` | trace 静默消失，无任何报错 |
| trace 采样 | 全量采样（AlwaysSample） | 父采样 + `--otlp-sample-ratio`，默认 1.0 | 上游未采样的请求不再记录 |
| 健康状态变更事件 | 只有 `Healthy -> Degraded` | 追加 `(Caused by ...)`，最多三个资源 | 解析事件文本的正则会失效 |

其中前两条是"无声故障"：没有错误日志，没有启动失败，只有结果不对。剩下的采样与事件文本属于"看得见但容易漏"。

## 二、服务端 diff 为什么能顶替结构化合并 diff

要理解这次改动，得先分清 Argo CD 里三种 diff 策略的关系。官方文档现在把 Structured-Merge Diff 标成了 Discontinued——它不是被优化，是被拿掉了。

| 策略 | 计算方式 | 依据 | 现状 |
|---|---|---|---|
| Legacy（客户端 diff） | 三方对比：live、desired、last-applied-configuration 注解 | 注解 + 清单 | 仍是默认，未启用 SSA 的应用照旧 |
| Structured-Merge Diff | 本地跑 structural-merge-diff 库，模拟 SSA 合并 | 字段归属的本地近似 | 3.6 已下线 |
| Server-Side Diff | 对每个资源发一次 SSA dry-run，拿 apiserver 返回的预测态与 live 比 | apiserver 的 managedFields | 3.1 起 Stable，3.6 起成为 SSA 应用的默认 |

结构化合并 diff 的死因很具体：它靠本地库近似 Kubernetes 的字段归属规则，遇到"CRD 里定义了默认值"的场景就对不上——apiserver 会补默认值、会按 CRD 的 schema 做类型规整，本地模拟不出来，于是应用永远 OutOfSync，运维只能靠 `ignoreDifferences` 一条条打补丁。

一个典型场景是 `IntOrString`：Git 里写 `cpu: 100m`，apiserver 存成 `cpu: 0.1`；再比如 CRD 给 `spec.replicas` 设了默认值 1，desired 里没写这个字段而 live 里有，本地比对就判"多了个字段"。这类误报不会报错，只会让 OutOfSync 变成常态，最后所有人都学会无视它——这才是最危险的失效模式。

服务端 diff 换了个思路：既然猜不准，就别猜。直接把 desired state 以 `--dry-run=server` 的方式提交给 apiserver，让真正的合并逻辑跑一遍，拿回来的对象就是"如果现在 apply 会变成什么样"，再和 live 比。字段归属由 `metadata.managedFields` 决定，默认值、类型规整、准入 webhook 都自动算进去了。

三个容易被忽略的边界：

1. **只在资源已存在时跑**。新建资源不走服务端 diff，因为 dry-run 一个不存在的对象拿不到有意义的预测态，也省一次 API 调用。这意味着"首次同步"和"日常巡检"看到的 diff 精度不同。
2. **变更类 webhook 默认不参与**。校验 webhook 会在 diff 阶段执行（资源不合法提前暴露），但 mutation webhook 的改写默认不算进 diff；要算进去得加注解 `argocd.argoproj.io/compare-options: ServerSideDiff=true,IncludeMutationWebhook=true`。
3. **结果有缓存，但缓存键很敏感**。只有四种情况会重新发 dry-run：手动 refresh/hard-refresh、目标 revision 变化（`manifest-generate-paths` 未命中且清单未变时可复用）、Application spec 变化、资源自身的 resourceVersion 变化。反过来讲，如果集群里有人热改了某个资源，resourceVersion 一变，这个应用下一次比对就会重新打一轮 dry-run。

成本要提前算。设应用数 A、单应用平均资源数 R、控制器刷新周期 T 秒，则 apiserver 承受的 dry-run QPS 近似为：

\[
QPS \approx \frac{A \times R}{T}
\]

100 个应用、每个 30 个资源、3 分钟刷新一轮，约 16.7 req/s；如果换成 500 个应用、50 个资源、1 分钟刷新，就是 416 req/s——这不是小数，尤其是 apiserver 还在给 kubelet、controller 服务的时候。3.6 把原来纯本地 CPU 的开销，换成了对 apiserver 的真实请求，这是升级前必须量的事。

## 三、写个升级前扫描器

升级前要确认的其实就三类事实：还有没有地方用旧变量名、采样率配得对不对、哪些应用会切到服务端 diff。这三件事都能在 GitOps 仓库里静态扫出来，不必等上线。

下面是用 Go 写的核心逻辑（完整版约 300 行，含 ApplicationSet、多文档 YAML 与 JSON 输出）：

```go
type finding struct {
	File, Target, Level, Rule, Message string
}

// 逐文件解码多文档 YAML，按 kind 分流检查
dec := yaml.NewDecoder(fh)
for {
	var m map[string]interface{}
	if err := dec.Decode(&m); err != nil {
		break // io.EOF 或非 map 文档，跳过
	}
	kind, name := str(m["kind"]), metaName(m)

	add := func(target, level, rule, msg string) {
		out = append(out, finding{f, target, level, rule, msg})
	}

	if isWorkload(kind) { // Deployment/StatefulSet/DaemonSet/Job/CronJob
		for _, c := range containers(m) {
			for _, e := range list(c["env"]) {
				em, _ := e.(map[string]interface{})
				n := str(em["name"])
				switch {
				case n == "ARGOCD_REPO_OTLP_HEADERS":
					add(kind+"/"+name, "FAIL", "otlp-headers-renamed", "旧变量名 3.6 起不再被读取")
				case strings.HasSuffix(n, "_OTLP_SAMPLE_RATIO"):
					v, err := strconv.ParseFloat(str(em["value"]), 64)
					if err != nil || v < 0 || v > 1 {
						add(kind+"/"+name, "FAIL", "sample-ratio-invalid", "越界或非数字，会回落 1.0")
					} else {
						ratios[n] = v
					}
				}
			}
		}
	}

	if kind == "Application" {
		ann := annotations(m)
		ssa := contains(syncOptions(m), "ServerSideApply=true")
		switch c := str(ann["argocd.argoproj.io/compare-options"]); {
		case strings.Contains(c, "ServerSideDiff=false"):
			optout++ // 显式刹车，3.6 仍走客户端 diff
		case ssa || strings.Contains(c, "ServerSideDiff=true"):
			ssd++ // 3.6 起会向 apiserver 发 dry-run
		}
	}
}
```

检查规则与处置建议：

| 规则 | 级别 | 命中含义 | 处置 |
|---|---|---|---|
| otlp-headers-renamed | FAIL | 仍在用旧变量 `ARGOCD_REPO_OTLP_HEADERS` | 改成 `ARGOCD_REPO_SERVER_OTLP_HEADERS`，否则 trace 直接断 |
| sample-ratio-invalid | FAIL | 采样率越界或非数字 | flag 越界会启动失败；env 越界被忽略并回落 1.0 |
| sample-ratio-mismatch | WARN | 各组件采样率不一致 | 父采样下会出现半截链路，统一成同一值 |
| otlp-plaintext | WARN | `otlp.insecure=true` 且配了 collector 地址 | 3.6 起该字段完整决定 TLS，配了 CA 也不生效 |
| ssd-trigger | INFO | 将切到服务端 diff 的应用清单 | 统计资源总数，换算 apiserver QPS |
| ssd-optout | INFO | 显式 `ServerSideDiff=false` | 只当临时刹车，别长期留 |

编译与运行：

```bash
go build -o a36-preflight .
./a36-preflight ./gitops-repo          # 退出码 2 表示有 FAIL
```

在本地构造的测试仓库上跑，输出是这样：

```text
[FAIL] otlp-headers-renamed   Deployment/argocd-repo-server   install/argocd-repo-server.yaml
      ARGOCD_REPO_OTLP_HEADERS 在 3.6 已不再被读取，必须改成 ARGOCD_REPO_SERVER_OTLP_HEADERS
[FAIL] sample-ratio-invalid   Deployment/argocd-repo-server   install/argocd-repo-server.yaml
      启动参数 --otlp-sample-ratio=1.2 越界，3.6 会直接启动失败
[FAIL] sample-ratio-invalid   ConfigMap/argocd-cmd-params-cm  install/argocd-cmd-params-cm.yaml
      otlp.sample.ratio="1.5" 越界
[WARN] sample-ratio-mismatch  sampling                       (跨文件)
      ARGOCD_REPO_SERVER_OTLP_SAMPLE_RATIO=0.10 与 cm:otlp.sample.ratio=1.50 不一致

扫描: 502 个文件 / 502 个 YAML 文档 / 500 个 Application
将切服务端 diff: 45，显式关闭: 2
FAIL 3 / WARN 1，耗时 30.053ms
```

## 四、实测：扫 2000 个 Application 要多久

扫描器本身必须是"便宜"的，否则没人会在 CI 里跑。用同一套规则生成两档测试数据（每应用一个文件，含 syncOptions 与 compare-options 变体），go1.23 双核机器上各跑三次：

| 数据规模 | 文件数 | YAML 文档 | Application | 耗时（三次） | 折合单应用 |
|---|---|---|---|---|---|
| 小档 | 502 | 502 | 500 | 30.05 / 28.66 / 30.84 ms | ≈ 60 µs |
| 大档 | 2002 | 2002 | 2000 | 96.07 / 96.17 / 98.63 ms | ≈ 48 µs |

2000 个应用约 96ms，吞吐折合约每秒 2 万个文件，吃满的还只是一个核——瓶颈在磁盘小文件读取，不在 YAML 解析。也就是说这个检查放进 CI 的 pre-merge 阶段，成本可以忽略；放进 Argo CD 的 ApplicationSet 仓库，几千个应用也是毫秒级。

真正贵的是它扫出来的东西：大档里 2000 个应用有 180 个会切到服务端 diff。按平均每个应用 25 个资源、控制器刷新窗口 3 分钟估算，升级后 apiserver 会多接约 \(180 \times 25 / 180 \approx 25\) req/s 的 dry-run；如果这些应用的刷新被 webhook 或自愈策略打得更频繁，数字会成倍上去。

## 五、升级顺序与踩坑

顺序错了会很难查，建议按这个次序走：

| 步骤 | 动作 | 验收标准 |
|---|---|---|
| 1 | 全仓替换 OTLP 变量名 | 扫描器 0 条 `otlp-headers-renamed`；升级后 collector 能看到 repo-server 的 span |
| 2 | 统一采样率并校验范围 | `--otlp-sample-ratio` 在 [0,1]；env 与 flag 取值一致 |
| 3 | 确认 TLS 配置 | `otlp.insecure=false` 时 CA 与客户端证书可读，否则组件起不来 |
| 4 | 评估 apiserver 余量 | 按 \(A \times R / T\) 估算，压测一轮 dry-run |
| 5 | 灰度开启服务端 diff | 先给 3–5 个非核心应用加注解，观察 OutOfSync 次数与 apiserver 延迟 |
| 6 | 全量升级控制器 | 改 `controller.diff.server.side` 后必须重启 `argocd-application-controller` |

几个具体坑：

**坑一：flag 与 env 的容错不对称。** `--otlp-sample-ratio` 越界是启动即失败，属于好事；但通过 `ARGOCD_<COMPONENT>_OTLP_SAMPLE_RATIO` 传越界值，3.6 只是打一条 warning 然后回落 1.0。也就是说写错环境变量不会炸，只会让采样率悄悄变成全量——成本上去了，没人知道。

**坑二：上游未采样的请求不再记录。** 以前是 AlwaysSample，进来就记；现在父采样会尊重上游的 `traceparent` 决策。如果 argocd-server 前面挂了网关或代理注入了 trace context，且上游标了 not sampled，那么即使 ratio=1.0 也不会记录。查"某些请求没有 trace"时先看这条，别怀疑 collector。

**坑三：健康事件文本变了。** 现在会追加 `(Caused by apps/Deployment:default/api)`，最多列三个资源。用正则解析事件做告警的系统会匹配失败——这属于"升级后告警静音"，比报错更难发现。

**坑四：服务端 diff 让校验 webhook 提前介入。** 好处是资源不合法在 diff 阶段就暴露；坏处是某些 webhook 依赖"资源已存在"的语义，dry-run 时可能返回意外结果，表现为应用一直 OutOfSync 但手动 Sync 能成功。定位方法是临时给该应用加 `ServerSideDiff=false` 对照，确认是 diff 阶段的问题。

**坑五：逃生舱要克制。** `argocd.argoproj.io/compare-options: ServerSideDiff=false` 能让单个应用回到客户端 diff，适合灰度期止血。但它是长期技术债：结构化合并 diff 已经没了，退回的是更老的 Legacy 策略，默认值场景的误报又会回来。

**坑六：diff 结果有缓存，别拿旧结论下判断。** 结论只在 refresh、revision 变化、spec 变化、resourceVersion 变化这四个时机才刷新。排查"为什么改了 Git 还是 OutOfSync"时，先 hard-refresh 一次，再对比；否则你看到的可能是上一轮缓存的 diff。

灰度期建议盯两个指标：`apiserver_request_total{verb="PATCH",dry_run="true"}` 的速率，判断新增 dry-run 压力是否落在预算内；`argocd_app_reconcile_bucket` 的尾部分位，判断比对耗时有没有被 apiserver 拖慢。两个指标都没抬升，再放量到全量应用。

验证服务端 diff 是否真的生效，不用翻日志，直接对比两个 dry-run 的结果差异：

```bash
# 1. 看服务端合并后的预测态（与 Argo CD 内部用的是同一条路径）
kubectl apply --server-side --dry-run=server -f deployment.yaml -o yaml \
  | yq '.metadata.managedFields[] | select(.manager=="argocd-controller")'

# 2. 本地 diff 也能走服务端生成，避免本地 helm/kustomize 版本不一致
argocd app diff my-app --local ./path --server-side-generate

# 3. 想看 mutation webhook 的改写是否计入，临时加注解再比一次
kubectl annotate application my-app -n argocd \
  argocd.argoproj.io/compare-options='ServerSideDiff=true,IncludeMutationWebhook=true' --overwrite
```

顺带一个容易踩到的细节：`argocd app diff --local` 默认上传的文件类型已经扩到 `*.yaml`、`*.yml`、`*.json`、`*.tpl`、`Chart.lock`。如果你的 Kustomize 用了 `configMapGenerator` 引用 `*.env`，得显式补 `--local-include`，而且这个参数是**整体替换**默认集合，不是追加。

## 六、小结

Argo CD 3.6 的取舍很清楚：用 apiserver 的真实计算换掉了本地模拟的不确定性，代价是 API 负载和缓存复杂度。对使用 SSA 的团队，这是一次"diff 精度"的升级；对没在用 SSA 的团队，主要是 OTLP 那两个静默改动需要处理。升级前花十分钟跑一遍扫描器，比升级后花两小时查"为什么 trace 没了"划算得多。

## 参考资料

- [Argo CD v3.5 to 3.6 升级说明（官方）](https://argo-cd.readthedocs.io/en/latest/operator-manual/upgrading/3.5-3.6/)
- [Diff Strategies（官方文档，含 Server-Side Diff 触发与缓存条件）](https://argo-cd.readthedocs.io/en/latest/user-guide/diff-strategies/)
- [argocd-cmd-params-cm.yaml 参数参考（官方）](https://argo-cd.readthedocs.io/en/latest/operator-manual/argocd-cmd-params-cm-yaml/)
- [Argo CD 3.6: Server-Side Diff, the OTLP Rename and the End of 3.3 Support](https://dev.to/mango7777/argo-cd-36-server-side-diff-the-otlp-rename-and-the-end-of-33-support-5d26)
- 站内相关：[Helm 3 进入 EOL 倒计时：Helm 4 迁移清单与 Go 体检器实测](/devops/helm-4-migration-v3-eol-checklist-go-preflight-2026)、[Kubernetes v1.38 升级前自检](/devops/kubernetes-v1-38-breaking-changes-preflight-go-scanner-2026)、[OpenTelemetry CNCF 毕业 90 天替代 vendor 老栈完整指南](/devops/opentelemetry-cncf-graduation-replace-vendor-stack-2026)、[云原生与 DevOps 专栏](/devops/)
