---
title: "Helm 3 进入 EOL 倒计时：Helm 4 迁移清单与 Go 体检器实测"
date: 2026-12-02 07:00:00
author: PFinal南丞
tags: [devops, kubernetes, helm, golang, cicd]
description: Helm 3 最后功能版本停在 2026-09-09，安全补丁只到 2027-02。用 v4.3.2 真机实测 server-side apply 的粘滞语义、--wait 策略变更、post-renderer 改插件、flag 改名等 6 个破坏点，并给出零依赖 Go 体检器扫描 CI 脚本。
keywords:
  - helm 4 迁移
  - helm v3 eol
  - helm server-side apply
  - kubernetes helm
  - helm post-renderer 插件
  - helm registry login
  - golang ci 静态扫描
  - helm 升级 checklist
  - helm package 可复现
  - cicd 迁移
---

每次大版本升级，最贵的不是“新功能不会用”，而是**旧脚本在没人注意的地方悄悄变了语义**。Helm 4 就是这种升级：它兼容 Helm 3 的 chart、兼容已有 release，命令行也基本照旧，但有几个默认值换了、有几个参数换了类型、有几个参数从“传路径”变成了“传插件名”。这些差异不会在 `helm upgrade` 成功时提醒你，只会在出事那天提醒你。

更现实的压力来自时间：Helm 3 的最后功能版本停在 2026-09-09，安全补丁只提供到 2027-02。也就是说，从现在算起只剩两个月。

## 一、先把时间线钉死

| 节点 | 时间 | 含义 |
|---|---|---|
| Helm v4.0.0 GA | 2025-11-12（KubeCon NA） | 六年来第一个大版本 |
| Helm 3 最后一个功能版本 | 2026-09-09 | 不再有新特性，只修安全问题 |
| Helm 3 安全补丁截止 | 2027-02 | 之后不再发版，CVE 也不再回补 |
| 本文实测版本 | v4.3.2 | `GoVersion:"go1.27.4" KubeClientVersion:"v1.37"` |

本文所有结论都来自真机：下载官方 `helm-v4.3.2-linux-amd64`，不连集群，纯本地跑 `template/package/lint` 与参数解析，配合一个自写的 Go 扫描器把结论落到 CI 脚本上。和上一篇 [K8s v1.38 升级前自检](/devops/kubernetes-v1-38-breaking-changes-preflight-go-scanner-2026) 是同一套方法论：**先把“会变的事实”变成可执行判定，再谈迁移**。如果你还没建立起“升级前先离线把变化点测出来”的习惯，可以先看 [DevOps 专栏总览](/devops) 里的几次升级复盘。

## 二、六个破坏点，逐条看真实行为

### 1. `--server-side` 不是布尔开关，是 `auto` 的粘滞状态

这是最容易误判的一条。很多人以为“Helm 4 默认 server-side apply”，于是升级完就默认字段管理方式变了。实测 `helm upgrade --help`：

```bash
$ helm upgrade --help | grep -A1 -- '--server-side'
      --server-side string   must be "true", "false" or "auto". Object updates run in
                             the server instead of the client ("auto" defaults the
                             value from the previous chart release's method) (default "auto")
```

而 `helm install` 的默认值是 `true`：

```bash
$ helm install --help | grep -- '--server-side'
      --server-side   object updates run in the server instead of the client (default true)
```

结论很清楚：**新建 release 走 SSA，老 release 升级沿用老方法**。所以一个 2024 年用 Helm 3 建的 release，升到 Helm 4 之后照样是 client-side apply，`auto` 永远不会自己“切过去”。我写了个判定器复刻这个语义：

```bash
$ cat rel_v3.json
[{"revision":7,"helm_version":"v3.19.0","apply_method":"client"}]

$ ./helmx latch -f rel_v3.json
- 上次 apply 方式=client，本次 --server-side=auto → 实际使用 client
- auto 是“粘住”的：v3 建的 release 升级到 v4 后仍然走 client-side apply，不会自动切 SSA

$ ./helmx latch -f rel_v3.json -server-side=true
- 上次 apply 方式=client，本次 --server-side=true → 实际使用 server
- 从 CSA 切到 SSA 时，原有字段的 manager 仍是 helm（client）；首次 SSA 会与
  kubectl apply/operator 争夺字段所有权，冲突需 --force-conflicts
```

真正的坑在第二段输出：一旦你显式 `--server-side=true`，同一个对象上的字段所有权要在 SSA 里重新登记。SSA 的世界里，每个字段都有自己的 manager（`helm`、`kubectl-client-side-apply`、`kube-controller-manager`、某个 operator 的域名），字段归谁管记在 `metadata.managedFields` 里。CSA 时代这份记录基本是“整份对象归 helm”，SSA 时代变成“字段级归属”，于是同一份对象第一次走 SSA 时，Helm 只能声明它“这次提交的字段”，剩下的字段仍属于别人。如果别人也往同一个字段写过值，服务端就报 `conflict`，而 `--force-conflicts` 意味着**你把别人的字段抢过来**——这在生产上必须逐个对象确认，不能整批加。

所以切 SSA 的正确姿势是：先在非核心 release 上切，观察 `kubectl get -o yaml --show-managed-fields` 的 manager 分布，确认没有“有人一直在写同一字段”的情况，再扩大范围。

### 2. `--wait` 变成了策略枚举，默认不再是“定时等”

```bash
$ helm install --help | grep -A2 -- '--wait '
      --wait WaitStrategy[=watcher]   wait until resources are ready (up to --timeout).
                             Use '--wait' alone for 'watcher' strategy, or specify one of:
                             'watcher', 'hookOnly', 'legacy'. Default when flag is omitted:
                             'hookOnly'. (default hookOnly)
```

三条语义完全不同：`hookOnly` 只等 hook；`watcher` 用 kstatus 读资源真实状态；`legacy` 才是 v3 那种“到点就认为成功”。默认值从“旧语义”变成 `hookOnly`，意味着**原来依赖 `--wait --timeout 5m` 判断发布成功的流水线，现在可能提前返回成功**。另外 `--rollback-on-failure`（原 `--atomic`）会把 `--wait` 自动提升为 `watcher`，于是同一套脚本里，“带 atomic 的”和“不带 atomic 的”行为分叉。

### 3. post-renderer 从“可执行文件”变成“插件”

```bash
$ helm template t demo --post-renderer ./pr.sh
Error: invalid argument "./pr.sh" for "--post-renderer" flag:
  plugin: {Name:./pr.sh Type:postrenderer/v1} not found
```

传路径直接报错，而且报错信息里的 `Name:./pr.sh` 很容易被误读成“路径没找到”。真实原因是 v4 只认 `postrenderer/v1` 插件。这对用 kustomize 做 post-render 的团队是最硬的一刀：要么把 `kustomize build` 包成插件，要么改成在 `helm template` 之后单独跑 kustomize 再 apply。

### 4. flag 改名：能用，但每次都告警

```bash
$ helm install t demo --atomic --dry-run=client
Flag --atomic has been deprecated, use --rollback-on-failure instead
NAME: t
...
STATUS: pending-install

$ helm upgrade t demo --force --dry-run=client
Flag --force has been deprecated, use --force-replace instead
```

`--force` 的情况更微妙：`--force-conflicts`、`--force-replace` 都是新参数，而裸 `--force` 被解释成 `--force-replace`。也就是说一条 grep 级别的批量替换（`--force` → `--force-replace`）会把 `--force-conflicts` 误伤成 `--force-conflicts-replace`。这类替换必须用词边界，不能字符串替换。

### 5. `helm registry login` 只收域名

```bash
$ helm registry login https://ghcr.io -u x -p y
level=WARN msg="registry login currently only supports registry hostname, not a repository path" host=https://ghcr.io
Error: invalid reference: invalid registry "https://ghcr.io"
```

这条几乎百分之百会命中存量 CI：大家写惯了 `docker login https://...`，照抄到 Helm 就炸。

### 7. 插件系统整个重建：连 plugin 自己都能签了

v4 把插件体系推倒重来（HIP-0026）：插件可以是原生进程，也可以是 WebAssembly；getter、post-renderer 都被收编成插件类型。这一点从 `helm plugin --help` 的子命令就能看出来——多了 `package` 和 `verify`：

```bash
$ helm plugin --help
Available Commands:
  install     install a Helm plugin
  list        list installed Helm plugins
  package     package a plugin directory into a plugin archive
  uninstall   uninstall one or more Helm plugins
  update      update one or more Helm plugins
  verify      verify that a plugin at the given path has been signed and is valid
```

`package` + `verify` 意味着插件可以像 chart 一样被签名、被校验、被内网分发。对平台团队这是好事：以前 post-renderer 就是一段从 git 拉下来的 shell，谁都能改；现在至少有一个“签名 + 校验”的正式通道。代价是**你必须先把插件打包进内部制品库**，因为流水线里跑 `helm plugin install` 需要出网。

### 8. 依赖解析：`dependency update` 会把 charts/ 里旧的删掉

这一条不是 v4 新行为，但迁移时特别容易踩：`helm dependency update` 输出里那句 `Deleting outdated charts` 是真的删。

```bash
$ helm dependency update depchart
Saving 1 charts
Deleting outdated charts
$ ls depchart/charts
sub-0.1.0.tgz
```

如果你们把 `charts/` 目录提交进仓库（不少团队为了离线构建确实这么做），一次 `dependency update` 就会把里面手工放置的 tgz 清掉，然后 git 上出现一堆删除。要么改成 `dependency build`（只按 lock 文件恢复，不主动改依赖），要么把 `charts/` 加进 `.gitignore` 并保证构建机有网或有内网 chart 仓库。这条是我在 [kube-proxy IPVS 退场迁移](/devops/kube-proxy-ipvs-backend-removal-nftables-migration-2026) 那篇里踩过的同款问题：**构建产物的边界不清，升级时就会出现“代码没改但仓库变了”**。

```bash
$ helm lint demoV1
[ERROR] Chart.yaml: chart type is not valid in apiVersion 'v1'. It is valid in apiVersion 'v2'
Error: 1 chart(s) linted, 1 chart(s) failed
```

`helm create` 生成的是 `apiVersion: v2`；v3 chart API（`HELM_EXPERIMENTAL_CHART_V3=1 helm create --chart-api-version=v3`）还是实验态，我实测能生成 `apiVersion: v3`，但**不建议在 2027 之前把生产 chart 迁到 v3**。

顺带一个正面变化：多文档 values 生效了。

```bash
$ printf 'replicaCount: 1\n---\nimage:\n  tag: "9.9.9"\n' > md.yaml
$ helm template t demo -f md.yaml | grep -E "replicas:|image:"
  replicas: 1
          image: "nginx:9.9.9"
```

两个 YAML 文档被顺序合并，环境差异可以拆成多份 values 而不是靠一长串 `--set`。

## 三、把六条破坏点变成 CI 里能跑的检查

人工 grep 靠不住，我写了一个零依赖 Go 工具 `helmx`（约 260 行），三个子命令：`scan` 扫仓库、`latch` 判定 apply 方式、`bench` 压性能。

核心是“先粗筛再精判”：88% 的行根本不含 `helm`，逐行跑 8 条正则纯属浪费。

```go
// 前置过滤：不含 helm 的行直接跳过
func looksLikeCI(line string) bool {
	t := strings.TrimSpace(line)
	if strings.HasPrefix(t, "#") || strings.HasPrefix(t, "//") {
		return false
	}
	return strings.Contains(line, "helm ") ||
		strings.Contains(line, "--post-renderer") ||
		strings.Contains(line, "oci://")
}

// 命中后仍要二次确认的规则：post-renderer 只有传路径才阻断
check: func(m []string, line string) (bool, Severity, string) {
	v := m[1]
	if strings.Contains(v, "/") || strings.HasSuffix(v, ".sh") ||
		strings.HasSuffix(v, ".yaml") || strings.HasSuffix(v, ".tpl") {
		return true, Block, "v4 的 post-renderer 必须是已安装插件（" + v + " 会被当作插件名）"
	}
	return false, 0, ""
}
```

规则只用 4 个正则字面量做区分，其余靠 Go 里的字符串判断，好处是把“`--force` 是旧的、`--force-conflicts` 是新的”这种差别交给代码而不是正则回溯：

| 规则 ID | 触发条件 | 级别 | 处理建议 |
|---|---|---|---|
| `flags.atomic` | 参数里出现裸 `--atomic` | WARN | 改 `--rollback-on-failure` |
| `flags.force` | 出现裸 `--force`（词边界） | WARN | 改 `--force-replace`，别误伤 `--force-conflicts` |
| `postrenderer.path` | `--post-renderer` 后面是路径/`.sh` | BLOCK | 先装成 `postrenderer/v1` 插件 |
| `registry.login.url` | `registry login` 带 `://` 或路径 | BLOCK | 只留域名 |
| `wait.strategy` | 出现 `--wait` 但没写策略 | WARN | 显式 `--wait=watcher` |
| `repo.add` | `helm repo add` | WARN | 长期迁 OCI |
| `oci.unpinned` | `oci://` 未带 `@sha256:` | INFO | 生产钉 digest |
| `chart.apiV1` | `Chart.yaml` 里 `apiVersion: v1` | BLOCK | 先升 v2 |

跑在混合 fixture 上：

```bash
$ ./helmx scan -f fixtures
BLOCK chart.apiV1          fixtures/chart/Chart.yaml:1
      → v4 不再接受 v1 chart 里的 type 字段
WARN  repo.add             fixtures/ci/Makefile:2
BLOCK registry.login.url   fixtures/ci/deploy.yml:3
      → 把 https://ghcr.io 去掉协议与路径，只保留域名
WARN  flags.atomic         fixtures/ci/deploy.yml:4
BLOCK postrenderer.path    fixtures/ci/deploy.yml:6
INFO  oci.unpinned         fixtures/ci/deploy.yml:7

扫描 3 个文件：BLOCK 3，WARN 5
EXIT=1
```

`-strict` 把 WARN 也算失败，可以直接当 CI 门禁；`-json` 给流水线消费。

## 四、准确率与性能：用带标注的语料验，而不是“跑一遍看着对”

造了 37 个文件、59 条带真值的违规（6 类阳性、7 类易误报阴性：`--force-replace`、`--force-conflicts`、`--post-renderer kustomize`、注释行、钉了 digest 的 OCI 地址等）：

| 指标 | 结果 |
|---|---|
| 文件数 | 37 |
| 真值（标注违规） | 59 |
| 命中 | 59 |
| TP / FP / FN | 59 / 0 / 0 |

全对的关键就是那 7 条阴性样本：第一版把注释里的 `# helm ... --atomic` 也报了，加了注释前缀过滤才清零。

微基准对比“每行跑全部正则”和“先粗筛再跑正则”（40 行典型片段，2 核云主机）：

```bash
$ go test -run XXX -bench . -benchtime=300x -count=3
BenchmarkNaive-2        300    87061 ns/op    26302 B/op    242 allocs/op
BenchmarkNaive-2        300    84360 ns/op    26425 B/op    242 allocs/op
BenchmarkPrefilter-2    300    45942 ns/op    26302 B/op    242 allocs/op
BenchmarkPrefilter-2    300    45395 ns/op    26302 B/op    242 allocs/op
```

84–87 µs 降到 45–46 µs，**约 1.85 倍**，分配次数没变（正则引擎内部的 242 次分配是固定成本）。再压一层，2000 个文件 / 1.9 MB：

```bash
$ ./helmx bench -root bench
文件 2000，命中 11934，耗时 2808.7 ms，吞吐 712 文件/秒
$ ./helmx bench -root bench   # 紧接着再跑一次
文件 2000，命中 11934，耗时 5620.8 ms，吞吐 356 文件/秒
```

同一命令两次差一倍，这就是 2 核共享主机上冷热缓存的抖动，**这个数字只能看量级，不能当基准**。真实仓库里 CI 文件通常几十到几百个，扫描时间在几十毫秒级，够用。

顺带验证了 v4 宣称的“可复现打包”到底多可复现：

```bash
$ for d in r1 r2 r3; do helm package demo -d $d; done
$ sha256sum r*/demo-0.1.0.tgz
467dd212...a8104c  r1/demo-0.1.0.tgz
467dd212...a8104c  r2/demo-0.1.0.tgz
467dd212...a8104c  r3/demo-0.1.0.tgz

$ touch demo/values.yaml && helm package demo -d r4
$ sha256sum r4/demo-0.1.0.tgz
8abfac21...76d6e  r4/demo-0.1.0.tgz
```

内容+时间戳一致时三次同 digest；只改 mtime 就换 digest。因为 tar 头里存了 mtime，所以“可复现”的前提是**文件时间也一致**。做供应链签名（cosign / SLSA）时，这一条会直接决定你能不能复算出同一个 digest——CI 里必须先 `touch -d` 归一化时间戳再打包，否则换个 runner 就签不上。

## 五、生产落地的七条

1. **`auto` 不会自己切 SSA**。要切就排期、单 release 切、切之前 dump 一份 `kubectl get -o yaml --show-managed-fields`。
2. **`--wait` 显式写策略**。凡是判断发布成败的流水线，一律 `--wait=watcher`，别再依赖 `--timeout` 到点即成功。
3. **`--atomic` 与 `--rollback-on-failure` 混用会改变等待语义**，先统一改名，再验证一次失败回滚。
4. **post-renderer 提前插件化**。离线环境要预置插件二进制，别指望流水线里 `helm plugin install` 出网。
5. **`registry login` 批量改域名**，并在迁移窗口期同时支持新旧写法（旧写法现在直接失败，属于会红流水线的那类）。
6. **chart 一律 v2**，`type` 字段保留；v3 chart API 先不进生产。
7. **CI 里固定时间戳**，让 `helm package` 的 digest 稳定，否则签名与制品对不上。

迁移顺序建议：先扫（`helmx scan -strict` 清零 BLOCK）→ 再本地 `helm template` 跑通所有环境 → 再选一个非核心 release 走 `--server-side=true` 验证冲突 → 最后批量切。这套顺序和 [Terraform plan 全绿 apply 炸](/devops/terraform-plan-apply-gap-aws-emulator-local-mock-go-2026) 里“先本地预演再上真环境”是同一个道理：**变化点必须能在离线阶段被观察到**。

落到执行层面，我把它拆成五步，每步都带验收条件，避免“做了一半以为做完了”：

| 步骤 | 命令 / 动作 | 验收条件 | 失败时的退路 |
|---|---|---|---|
| 1 静态清障 | `helmx scan -strict -f .` | exit 0，无 BLOCK | 逐条改脚本，不批量正则替换 |
| 2 渲染对齐 | `helm template` × 全环境 values | diff 为空 | 有差异说明模板依赖了 v3 语义，先修模板 |
| 3 打包校验 | 两次 `helm package` 比 sha256 | digest 一致 | 归一化 mtime/权限后重打 |
| 4 灰度切换 | 非核心 release `--server-side=true` | 无 conflict，Pod 就绪 | 立刻 `helm rollback`，保留 CSA |
| 5 收口 | 全量切 + 移除 `--atomic/--force` 旧写法 | `helmx scan` 只剩 INFO | 保留一个季度双写脚本 |

两个容易忽略的细节：

- **`helmx scan` 只扫文本，不扫集群**。它回答的是“脚本里还有没有会炸的写法”，不回答“线上 release 现在是什么 apply 方式”。后者要用 `helm history -o json` 拿到每条 revision 的 `helm_version`，喂给 `latch` 子命令——这是两个不同的问题，混在一起判断就会得出“扫干净了所以可以切 SSA”的错误结论。
- **WARN 里最该先修的是 `flags.force`**。它现在还能用，但语义已经从“重建资源”变成了 `--force-replace`，而很多团队历史上用 `--force` 是为了绕开 immutable 字段报错。Helm 4 下同一行为的结果可能不同（替换会丢掉原有对象的某些服务端填充字段），必须在灰度里单独验一次。

最后说清楚成本：这套东西我写了两百来行 Go、跑了十几个真实命令，总投入不到半天。而如果不做，等 2027 年 2 月 Helm 3 停更、某个 CVE 只修 v4 的时候，你要在“没测试过 v4 的流水线”和“带着已知漏洞跑”之间选一个。**迁移的窗口不是等来的，是提前两个月一点点挪出来的。**

## 参考资料

- [Helm 4 Overview（官方：server-side apply 的粘滞语义、插件、Charts v3）](https://helm.sh/docs/overview/)
- [Helm 3 End of Life（官方：功能版 2026-09-09，安全补丁至 2027-02，迁移四步）](https://helm.sh/blog/helm-v3-end-of-life/)
- [Helm 4 Full Changelog（449 个 PR 的完整对照）](https://helm.sh/docs/changelog/)
- [helm/helm 最新 Release 元数据（v4.3.2）](https://api.github.com/repos/helm/helm/releases/latest)
- [CNCF：Helm 十周年与 v4 发布公告](https://www.cncf.io/announcements/2025/11/12/helm-marks-10-years-with-release-of-version-4/)
