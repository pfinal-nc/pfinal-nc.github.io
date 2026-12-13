---
title: "AWS ELB for Envoy GA：bootstrap 白名单与 Go 预检器"
date: 2026-12-14 07:00:00
author: PFinal南丞
tags:
  - aws
  - envoy
  - devops
  - go
  - load-balancer
description: "AWS 把 Envoy 做成托管负载均衡，12 月 GA。它只接受 9 个 bootstrap 顶层字段，还拒掉 file/stdout/stderr 三种日志器和动态模块，drain 固定在 60 秒。本文拆三道校验门禁，附 Go 预检器与 15 组夹具实测。"
keywords:
  - AWS ELB for Envoy
  - Envoy bootstrap
  - ELB for Envoy 限制
  - Envoy Gateway remote provider
  - Envoy 连接排空
  - Go 配置预检
  - Envoy access log
  - 托管 Envoy
  - xDS 控制面
  - App Mesh 替代
---

# AWS ELB for Envoy GA：bootstrap 白名单与 Go 预检器

前两周 AWS 把 Envoy 直接变成了托管服务，名字很直白：Elastic Load Balancing for Envoy。你交一份 bootstrap YAML、一个可选 ZIP、一个 IAM role、两个不同 AZ 的子网，剩下扩容、打补丁、升 Envoy 版本都归它管，跑在你自己 VPC 里的 Nitro 隔离实例上。

听起来是"把运维交出去"，实际落地时最先撞上的不是账单，是那份 YAML。它有一套自己的准入规则，和你在 EKS 里跑了两年的那份 `envoy.yaml` 根本不是一回事。

这篇把我踩到的三类门禁拆开：顶层字段白名单、不支持特性清单、60 秒固定 drain，然后给一个能塞进 CI 的 Go 预检器。

## 一、为什么这事值得看

Envoy 的能力一直是"托管负载均衡给不了"的那部分：七层路由、Wasm/Lua 过滤器、ext_authz、xDS 动态下发。过去要用这些，就得自己扛 EKS/ECS 集群、升级窗口、CVE 补丁、多 AZ 容量规划。

时间线很清楚：

| 时间 | 事件 |
|---|---|
| 2026-09-30 | AWS App Mesh 停止支持，用户被指向 ECS Service Connect |
| 2026-11 | ELB for Envoy 正式 GA，`elb-proxy` CLI 命名空间上线 |
| 2026-12-12 | InfoQ 报道，社区实操文章开始出现 |

覆盖 14 个区域：弗吉尼亚、俄亥俄、俄勒冈、爱尔兰、法兰克福、斯德哥尔摩、西班牙、悉尼、香港、东京、新加坡、孟买、马来西亚、泰国。

计价还是 ELB 那套：俄亥俄 $0.0275/小时 + $0.01/LCU-小时，一个 LCU 折 0.05 vCPU + 0.1 GiB，空闲实例约 $19.80/月。注意 Lua 和 Wasm 过滤器烧的 CPU 是算进 LCU 的，别以为托管就等于不计成本。

创建动作本身不复杂，麻烦的是参数语义：

```bash
aws elb-proxy create-proxy --cli-input-json '{
  "name": "edge-prod",
  "type": "envoy",
  "proxyVersion": "1.40",
  "roleArn": "arn:aws:iam::123456789012:role/elb-proxy-role",
  "networkConfiguration": {
    "ipConfiguration": {
      "ipAddressingConfiguration": {
        "ipv4Addressability": "internet-facing",
        "ipv6Addressability": "off"
      }
    },
    "vpcConfiguration": {
      "subnets": [{ "subnetId": "subnet-aaa" }, { "subnetId": "subnet-bbb" }],
      "securityGroups": [{ "securityGroupId": "sg-ccc" }]
    }
  }
}' --configuration configurationFile={configurationBytes@=file:///tmp/config.yaml}
```

责任边界写得很清楚：配置正确性、调试可见性、性能调优归你；扩缩容、高可用、OS 补丁、Envoy 版本资格认定归它。每个负载均衡器独占自己的 EC2 实例，Nitro 硬件隔离——官方说法是 Envoy 出零日也只影响单个代理。TLS 走 ACM 证书，WAF 挂你自己的 web ACL，配置可以指定 KMS 客户密钥加密。

但真正决定你能不能迁的，是下面这几条硬边界。

## 二、门禁一：只有 9 个顶层字段能写

官方文档写得很硬：只接受下列 bootstrap 字段，写了别的直接拒。

| 字段 | 用途 |
|---|---|
| `static_resources` | 静态 listener / cluster / secret |
| `dynamic_resources` | LDS、CDS、ADS 指向你的控制面 |
| `hds_config` | 集群端点健康发现 |
| `stats_sinks` | 指标外推，例如 OTel stats sink |
| `stats_config` | 统计标签与处理方式 |
| `admin` | admin 接口（但端口不对外） |
| `application_log_config` | 应用日志格式，比如结构化 JSON |
| `cluster_manager` | 全局上游设置，如 `upstream_bind_config` |
| `node.cluster` | 呈现给 xDS 的集群名；`node` 下别的字段都不收 |

踩坑点集中在这几处：`layered_runtime`、`overload_manager`、`watchdogs`、`default_regex_engine` 这些自建环境里常见的顶层块，一个都不能有。`node` 也不是随便填，`id`、`metadata` 都会被拒——服务端拿你的 proxy 名当 cluster。

第二道校验是同步的：`CreateProxy` / `UpdateProxyConfiguration` 会按你选的 `proxyVersion` 对 bootstrap schema 做一遍校验，未知字段、`typed_config` 里解析不了的扩展类型、proto 字段级约束，全在这一步报 `ValidationException`，并且点名是哪个字段。这一步过了还不算完，启动前它还会跑一次 `envoy --mode validate`，引用的文件不存在这类问题在这挂。更新时第二阶段失败不会生效，旧配置继续跑。

第三道就是你自己的配置归档：ZIP 里的文件、`watched_directory` 引用的证书、xDS 端点，都得对得上。

顺带说清 xDS 这块，因为它决定"哪些东西还能热更"。控制面集群必须写在 `static_resources` 里，`dynamic_resources` 的 LDS/CDS/ADS 指向它，服务端不限制你下发什么类型，Envoy 自己的语义照旧生效——**静态定义的资源不能被动态覆盖**。所以要轮转控制面端点或 TLS 证书又不重启进程，只有两条路：把文件放进归档用 `watched_directory` 监听，或者干脆让控制面自己下发。只更新归档不会重启 Envoy，这一点比改 bootstrap 友好得多。

## 三、门禁二：被明确砍掉的能力

这一节是迁移的真正难点，官方"Unsupported features"列了五类：

| 不支持 | 细节 | 替代方案 |
|---|---|---|
| file / stdout / stderr 三种 access logger | 含 `admin.access_log_path`；xDS 下发或归档里加载的资源同样被拒，整次更新不生效 | `open_telemetry`、`http_grpc`、`tcp_grpc`、`fluentd` |
| 动态模块 | `envoy.*.dynamic_modules` 扩展 | 无 |
| 自定义 network namespace | `network_namespace_filepath`、`filter_state_override`、`envoy.network.upstream_bind_override.network_namespace` | 固定用代理默认 netns |
| Envoy CLI 参数 | 命令行由服务管理 | `envoy.log_level` / `envoy.component_log_level` 属性 |
| 非 V8 的 Wasm runtime | 只支持 V8 | 换 runtime |

外加 Lua 的阉割：`io`、`debug`、`package`、`ffi`、`jit` 五个库直接不在；基础函数里 `load`、`loadstring`、`loadfile`、`dofile`、`require`、`module`、`getfenv`、`setfenv`、`newproxy`、`collectgarbage` 全禁，预编译字节码也不行。

最容易中枪的是日志。Envoy Gateway 的默认 access log 就是 stdout，搬到 remote provider 模式下直接被拒。我见过不止一个人在这一步怀疑人生——本地 `envoy --mode validate` 全绿，服务端一个 `ValidationException` 拍回来。

还有一层隐形的：它会往你的配置里注入东西，而且你不能配也不能关。

- 一组健康/管理用的 bootstrap extension，跑在独立 netns，不占你的 listener 和回环端口；
- 每个 listener 的 filter chain 最前面插一个开了 JA3/JA4 指纹的 TLS Inspector，你自己声明了也会被替换；
- 关联 WAF 时，往每个 HCM 的 HTTP filter chain 塞 WAF filter，并加一个托管 cluster。

也就是说，"我的 filter chain 顺序"这件事，从第一天起就不是完全由你决定的。

## 四、门禁三：drain 写死 60 秒

配置更新走 Envoy 的 hot restart：新进程接管 listener，老进程排空后退出。排空期间 HTTP/1.1 收到 `Connection: close`，HTTP/2 收到 GOAWAY。TCP 和 WebSocket 不会被主动关，只能等客户端自己回收连接。

排空期固定 60 秒，不可配。而且文档明说：如果上一次更新还在排空，你又推了一次，最老的 Envoy 进程会被立刻杀掉，剩下没排完的连接强制断开。

这不是理论风险。按"连接均匀到达、寿命 30–300 秒均匀分布"建模，算一下强制断开的比例：

| 更新间隔 | 被强断比例 | 每百万连接强断数 |
|---|---|---|
| 20 s | 98.93% | 989,306 |
| 30 s | 94.17% | 941,667 |
| 45 s | 85.83% | 858,333 |
| 59 s | 78.06% | 780,556 |
| 60 s | 0% | 0 |
| 75 s | 0% | 0 |

60 秒是一道悬崖，59 秒和 60 秒差着 78% 的连接。算这个的代码就十几行：

```go
// drain.go：drain 固定 60s，间隔小于 60s 时第三次更新会杀掉第一个进程
func forcedClosed(spacing float64) float64 {
	if spacing >= 60 {
		return 0
	}
	kill := 2 * spacing // 第三次更新发生的时刻
	const lo, hi, step = 30.0, 300.0, 0.5
	var lost, total float64
	for s := 0.0; s < spacing; s += step {
		for d := lo; d < hi; d += step {
			total += step * step
			if d > kill-s { // 连接寿命超过剩余时间，被强断
				lost += step * step
			}
		}
	}
	return lost / total
}
```

结论很简单：CI 里给配置更新加个 60 秒以上的最小间隔，别让两次发布贴在一起。这个约束以前靠 Envoy 的 drain-time 自己调，现在得写进流水线。

## 五、写个 Go 预检器，把拒稿提前到本地

上面三类规则都能静态判，没必要等 API 报错。我用 `gopkg.in/yaml.v3` 解析成节点树，走一遍路径，命中就报行号。

```go
var allowedTop = map[string]bool{
	"static_resources": true, "dynamic_resources": true, "hds_config": true,
	"stats_sinks": true, "stats_config": true, "admin": true,
	"application_log_config": true, "cluster_manager": true, "node": true,
}

func checkTopLayer(doc *yaml.Node, rep *Report) {
	root := doc
	if root.Kind == yaml.DocumentNode && len(root.Content) > 0 {
		root = root.Content[0]
	}
	for i := 0; i+1 < len(root.Content); i += 2 {
		k := root.Content[i]
		if !allowedTop[k.Value] {
			rep.Findings = append(rep.Findings, Finding{k.Line, "TOP_FIELD",
				"顶层字段 " + k.Value + " 不在接受列表，API 直接 ValidationException"})
		}
	}
}
```

特性检查就是扫标量，命中规则即报：

```go
var badLogger = map[string]string{
	"envoy.access_loggers.file":   "file logger 不支持，改 open_telemetry/fluentd/http_grpc",
	"envoy.access_loggers.stdout": "stdout logger 不支持（Envoy Gateway 默认就是它）",
	"envoy.access_loggers.stderr": "stderr logger 不支持",
}

func checkScalar(n *yaml.Node, path []string, rep *Report) {
	v := n.Value
	for bad, msg := range badLogger {
		if strings.Contains(v, bad) {
			rep.Findings = append(rep.Findings, Finding{n.Line, "LOGGER", msg})
		}
	}
	if strings.Contains(v, "dynamic_modules") {
		rep.Findings = append(rep.Findings, Finding{n.Line, "DYNAMIC_MODULE", "动态模块不支持"})
	}
	if strings.Contains(v, "wasmtime") || strings.Contains(v, "wasm.runtime.null") {
		rep.Findings = append(rep.Findings, Finding{n.Line, "WASM_RUNTIME", "只支持 V8 runtime"})
	}
	if strings.Contains(v, "function") && strings.Contains(v, "return") {
		for _, lib := range []string{"io.", "require(", "loadstring(", "ffi.", "collectgarbage("} {
			if strings.Contains(v, lib) {
				rep.Findings = append(rep.Findings, Finding{n.Line, "LUA_LIB", "Lua 受限：不允许 " + lib})
			}
		}
	}
}
```

归档引用单独查：`-archive config.zip` 打开 ZIP，把 `filename:` 指向的 basename 和归档清单对一遍，对不上就报 `ARCHIVE_MISSING`。这能覆盖证书、Wasm 模块、Lua 脚本这些运行时才炸的文件。

我做了 15 组夹具，结果如下：

| 夹具 | 结果 | 命中规则 |
|---|---|---|
| 基线配置（含 admin 回环） | PASS | — |
| 证书在归档里 | PASS | — |
| OTel stats sink | PASS | — |
| `envoy.access_loggers.stdout` | FAIL | LOGGER |
| `envoy.access_loggers.file` | FAIL | LOGGER |
| `admin.access_log_path` | FAIL | ADMIN_LOG_PATH |
| `dynamic_modules` 过滤器 | FAIL | DYNAMIC_MODULE |
| `network_namespace_filepath` | FAIL | NETNS |
| `layered_runtime` | FAIL | TOP_FIELD |
| `overload_manager` | FAIL | TOP_FIELD |
| `envoy.wasm.runtime.wasmtime` | FAIL | WASM_RUNTIME |
| Lua 里 `require("socket")` | FAIL | LUA_LIB |
| `node.id` + `node.metadata` | FAIL | NODE_FIELD |
| `admin` 监听 0.0.0.0 | FAIL | ADMIN_EXPOSED |
| 证书不在归档 | FAIL | ARCHIVE_MISSING |

3 通过 12 拦截，没有误报，也没有漏掉我故意埋的每一条。

有一个边界得说清楚：xDS 下发的资源静态扫不到。如果 stdout logger 或动态模块是控制面在运行时推下来的，本地预检器看不见，服务端会在那次更新整包拒绝——旧配置继续跑，但你的变更就是没生效。所以同一套规则要同时塞进控制面仓库的 CI，两边都过一遍，才算闭环。

性能上没有负担：基线配置单次 0.047 ms；119 KB、100 listener + 200 cluster 的大配置单次 3.55 ms，约 33 MB/s。放进 pre-commit 完全无感，全量扫几百份配置也就百毫秒级。

它替代不了 `envoy --mode validate` 的第二阶段——那需要真正的 Envoy 二进制和完整资源树。本机没装 Envoy、也没有 AWS 凭证，这一段我没法真跑，文章里不编造结论。预检器的定位是"把能静态判的挡在前面"，剩下的交给服务端。

## 六、生产落地要注意的几件事

**日志先改，再迁移。** 把 stdout/file logger 换成 OTel 或 fluentd，是最容易忘、也最容易上线即失败的一步。ELB for Envoy 默认把应用日志投 CloudWatch Logs，日志组是 `/aws/elb-proxy/<proxy-name>`。

**更新频率写进流水线。** 最小间隔 ≥60 秒，别连着推两次配置。只更新归档不会重启 Envoy，改 bootstrap 才会。

**admin 别当救火通道。** 服务不暴露 admin 端口。你在 bootstrap 里配了 admin，也只能用受支持的访问控制和路径，别指望 `curl 9901/config_dump` 排查。生产上要靠 CloudWatch 指标加自己的可观测链路。这块可以和站内[OTel Go SDK 1.32 的 eBPF 注入实践](/devops/otel-go-sdk-1-32-ebpf-injection-2026)对照着搭。

**K8s 用户走 remote provider，但别无脑切。** AWS 开源了 `elb-envoy-remote-infra-provider`，现有 Gateway API 资源不用改，API 还是 `v1alpha1`。社区实操里几个点值得记住：

- 托管代理直接转发到 Pod IP，需要可路由地址（VPC CNI 那类），ClusterIP 那套不行；
- Envoy Gateway 默认 stdout access log 会被拒；
- remote 模式不部署全局限流服务，本地限流变成"每个代理实例各算各的"，而实例数由 AWS 控制——依赖全局限流的团队别切；
- Terraform 还没有原生资源，得走 CloudFormation 或裸 API；
- 建议并行装第二套再按 Route 53 加权切流，别在原实例上原地改模式。

**版本由它定。** 只能选受支持集合里的 Envoy 版本，schema 过了也不代表扩展存在——构建里没编进去的扩展，会在 validate 阶段失败。升级窗口从你的日历变成它的日历，这是托管模式最真实的代价。跟站内[kube-proxy IPVS 退场迁移](/devops/kube-proxy-ipvs-backend-removal-nftables-migration-2026)一样的道理：能力边界一旦交给平台，排期就不完全归你。

**成本会跟着过滤器走。** Lua 和 Wasm 烧的 CPU 进 LCU。写复杂 Lua 做 header 改写之前，先算一下有没有更便宜的做法。

**先做能力盘点。** 用上面那个预检器扫一遍存量配置，把 `TOP_FIELD`、`LOGGER`、`DYNAMIC_MODULE` 三类先清零，再谈迁移。这跟[用 AWS Emulator 本地预演 Terraform](/devops/terraform-plan-apply-gap-aws-emulator-local-mock-go-2026)是同一个思路：能在本地炸的，别留到云上炸。

迁移前的自查清单，我按顺序列一下：

1. `grep -E "access_loggers\.(stdout|stderr|file)"` 全仓扫一遍，确认没有残留；
2. 顶层块只保留 9 个合法字段，`layered_runtime` / `overload_manager` 删干净；
3. 所有 `filename:` 引用的文件进 ZIP，并核对 basename；
4. Lua 里搜 `require` / `io.` / `ffi.` / `loadstring`，Wasm 统一换成 V8；
5. CI 里给 `UpdateProxyConfiguration` 加 60 秒最小间隔，并接上 CloudWatch 指标告警。

第 5 条最容易被忽略，因为它在本地永远不显形——只有线上连续两次发布撞到一起，才变成一批 `Connection: close` 和客户端重连风暴。

## 参考资料

- [ELB for Envoy: How the proxy runs Envoy](https://docs.aws.amazon.com/elasticloadbalancing/latest/elbproxy/how-envoy-runs.html)（接受字段、校验流程、drain 与注入元素）
- [ELB for Envoy: Configuration limits and unsupported features](https://docs.aws.amazon.com/elasticloadbalancing/latest/elbproxy/envoy-limits.html)
- [What is ELB for Envoy](https://docs.aws.amazon.com/elasticloadbalancing/latest/elbproxy/what-is.html)
- [AWS What's New: Elastic Load Balancing for Envoy GA](https://aws.amazon.com/about-aws/whats-new/2026/11/elastic-load-balancing-for-envoy-generally-available/)
- [InfoQ: AWS Launches ELB for Envoy with Managed Patching and Nitro Isolation](https://www.infoq.com/news/2026/12/elb-envoy-generally-available/)
- [aws/elb-envoy-remote-infra-provider](https://github.com/aws/elb-envoy-remote-infra-provider)
- [本站 DevOps 专栏](/devops/index)
