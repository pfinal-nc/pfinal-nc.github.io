---
title: "Claude Ship Approvals 实测：Go 复刻 approvals.yml 审批门"
date: "2026-11-30 07:00:00"
author: PFinal南丞
tags:
  - ai
  - agent
  - golang
  - code-review
  - governance
description: "Anthropic 11 月 23 日发布 Claude Ship，Claude 可以在 approvals.yml 允许的范围内自己批准 PR。本文拆解这份策略的事实模型，用 Go 从零复刻一个离线审批门，并用 24 条真实提交与 1000 文件级 PR 实测判定矩阵与性能。"
keywords:
  - Claude Ship
  - Claude Approvals
  - approvals.yml
  - AI 代码审查
  - PR 审批策略
  - branch protection
  - Go 策略引擎
  - agent 治理
  - GitHub Actions
  - 自动合并风险
---

# Claude Ship Approvals 实测：Go 复刻 approvals.yml 审批门

11 月 23 日，Anthropic 上线了 Claude Ship：三个 agent 串起「开 PR → 评审 → 修 CI → 审批」的后半段流程。其中真正改变工程组织权力结构的是第三个 —— **Claude Approvals**：团队在仓库里放一份 `.claude/approvals.yml`，Claude 就能在策略允许的范围内**自己给 PR 打 approving review**。

> 先说清楚边界：Anthropic 官方没有公开 policy 的完整 schema 与实现细节，本文的判定语义是我按公开发布信息与文档口径复刻的，只用于「上线前先在本地把策略跑一遍」这类离线验证，不代表官方实现。

为什么值得花力气做这件事：一旦 Claude 的绿勾被 GitHub 认作 required approval，**策略文件就变成了生产基础设施**。它和 CI 配置同级 —— 改错一行，等于给所有 PR 开后门；而它又会随业务漂移，没人 review 的 YAML 迟早会腐烂。上线前能离线跑、能量化「这份策略到底放行了什么」，比事后翻 audit log 便宜得多。

## 一、为什么审批权会落在一个 agent 手里

这个产品不是凭空冒出来的，它是被代码产量逼出来的。

| 角色 | 现状（Anthropic 官方口径） | 瓶颈位置 |
|---|---|---|
| Code Review | 已 GA，多 agent 评审 + 结论校验，按 Important / Nit / Pre-existing 分级 | 评审能并行，但结论要人消化 |
| PR Steward | 公测，盯失败的 CI、合并冲突、评审意见并推修复 | 修复循环仍要人等 |
| Claude Approvals | 公测，读策略文件决定「还差谁批准」 | 审批是最后一道人工闸门 |
| `/ship` | Claude Code 2.1.330+ 的本地命令，开 PR 并持续 watch | 开发者本人仍是合并者 |

Anthropic 自己给的内部数据是：6 月到 9 月，合并的 PR 数量翻倍，被 revert 的比例下降四成以上。这是厂商数据，未经独立验证，但方向很清楚 —— 评审和修复的速度上去了，**审批就成了唯一还按人头计速的环节**。所以他们的解法不是「让 Claude 更聪明」，而是「把审批规则写成文件」。

从治理角度看，这一步其实很克制：交付给 agent 的不是合并权限，而是**一份可 review、可 diff、可回滚的策略**。这也是我在 [MCP 治理面成型那篇](/ai/mcp-governance-firewall-enterprise-enforcement-2026) 里反复强调的思路 —— 治理不该藏在 prompt 里，得落在版本控制里。区别是那次治理的是「agent 能调哪些工具」，这次治理的是「agent 能替谁签字」。

## 二、这份策略的事实模型：能读什么，读不到什么

搞懂 `approvals.yml` 的关键不在 YAML 语法，而在**事实集（facts）**。策略只能对「PR 元数据」做判断，不能读 CI 结果。

| 事实 | 含义 | 备注 |
|---|---|---|
| `pr/files_changed` | 改动文件数 | 用于控制爆炸半径 |
| `pr/diff_lines` | 增删总行数 | 最常用的风险代理指标 |
| `pr/authors` | 作者 | 用于「作者自己不能批自己」 |
| `pr/base` | 目标分支 | 区分 main / release |
| `claude/code_review` | 评审结论（pass 等） | **计费点**：读它就要跑一次评审 |
| CI 状态 | —— | **读不到**，必须留成独立的 required check |

规则本身的结构，按官方 guide 与文档口径：

| 键 | 取值 | 我实现时的处理 |
|---|---|---|
| `mode` | `enforce` / `observe` | observe 只出结论不生效，灰度必备 |
| `verdict.claude` | `approves` / `comments` / `blocks` | 多规则命中取最严 |
| `verdict.seats` | `2` 或 `{count, from}` | 多规则命中取最大 |
| `override[].if` | 表达式或 `{fact: value}` | **按书写顺序，首个命中生效** |
| `advisory` | 只提示不参与判定 | 需要「Claude 的意见仅供参考」时用 |
| `paths` | glob，`**` 跨目录 | 大小写敏感 |
| `nested` | `inherit` / `ignore` | 保护子目录策略 |

一个容易被忽略的默认值：**PR 作者默认占一个席位**。所以 `seats: 2` 不是「两个评审人」，而是「作者 + 一位真人」。这条默认值直接决定了后面所有的人数推导，写策略时如果按「两人批准」直觉去理解，会少要一个人。

## 三、用 Go 复刻一个离线评估器

目标很具体：给一份策略 + 一个 PR 的元数据，输出「谁还要批、Claude 能不能自己批、要不要花钱跑评审」。整个工具零依赖 `go get` 之外的东西，单文件 400 行。

### 3.1 策略结构体与严格校验

```go
type Policy struct {
	Version int    `yaml:"version"`
	Mode    string `yaml:"mode"` // 空 = enforce
	Rules   []Rule `yaml:"rules"`
}

type Rule struct {
	Purpose  string   `yaml:"purpose"`
	Paths    []string `yaml:"paths"`
	Nested   string   `yaml:"nested"`
	Verdict  Verdict  `yaml:"verdict"`
	Override []Cond   `yaml:"override"`
	Advisory []string `yaml:"advisory"`
}

// seats 既可能是标量 2，也可能是 {count: 1, from: [humans, "!pr/authors"]}
func (s *Seats) UnmarshalYAML(node *yaml.Node) error {
	switch node.Kind {
	case yaml.ScalarNode:
		n, err := strconv.Atoi(node.Value)
		if err != nil {
			return fmt.Errorf("seats: 需要整数或 {count, from}: %w", err)
		}
		s.Count = n
		return nil
	case yaml.MappingNode:
		type raw Seats
		var r raw
		if err := node.Decode(&r); err != nil {
			return err
		}
		*s = Seats(r)
		return nil
	}
	return fmt.Errorf("seats: 不支持的类型 %v", node.Kind)
}
```

加载时我把「缺 `paths`、缺 `purpose`、`version != 1`、`mode` 拼错」全部当硬错误。理由很实际：策略文件一旦进 main 分支就会影响所有 PR，**语法错误的策略比没有策略更危险**，因为它会静默地不匹配任何文件。

### 3.2 glob：`**` 跨段、大小写敏感

```go
func glob(pattern, name string) bool {
	if pattern == "**" {
		return true
	}
	pp, np := strings.Split(pattern, "/"), strings.Split(name, "/")
	var walk func(i, j int) bool
	walk = func(i, j int) bool {
		for i < len(pp) {
			if pp[i] == "**" {
				for k := j; k <= len(np); k++ {
					if walk(i+1, k) {
						return true
					}
				}
				return false
			}
			if j >= len(np) || !segmentMatch(pp[i], np[j]) {
				return false
			}
			i, j = i+1, j+1
		}
		return j == len(np)
	}
	return walk(0, 0)
}
```

`segmentMatch` 只支持 `*` 与 `?`，够用且可预测。这里刻意不做大小写折叠 —— Linux 上 `internal/Auth` 和 `internal/auth` 是两个目录，策略要是跟着开发机的 macOS 习惯忽略大小写，上线就是一条绕过路径。

### 3.3 判定聚合：严格者胜 + override 顺序即优先级

```go
func Evaluate(p *Policy, pr *PR) Decision {
	d := Decision{Mode: p.Mode, Verdict: "approves"}
	needsReview := false
	for _, r := range p.Rules {
		ok, hit := ruleMatches(r, pr)
		if !ok {
			continue
		}
		v := r.Verdict
		// override 按书写顺序取首个命中项，命中即替换该规则的判定
		for _, c := range r.Override {
			if !evalExpr(c.If, pr) {
				continue
			}
			v = c.Verdict
			if strings.Contains(c.If.Fact, "code_review") {
				needsReview = true // 条件要读评审结论 = 要计费跑一次
			}
			break
		}
		d.Verdict = stricter(d.Verdict, v.Claude) // blocks > comments > approves
		if v.Seats.Count > d.RequiredSeats {
			d.RequiredSeats = v.Seats.Count
		}
		if v.Claude == "approves" {
			d.ClaudeApproves = true
		}
	}
	// 作者默认占一个席位；Claude 只有在「可自行批准」时才真的占席位
	have := 1 + len(pr.Reviewers)
	if d.Verdict == "approves" && d.ClaudeApproves {
		have++
	}
	...
}
```

两处细节值得单独说：

- **Claude 只有在最终判定是 `approves` 时才算一个席位。** 如果它只能 `comments`，那它占的席位是假的 —— 这是最容易写出「看起来还差一人、实际已经满足」的地方。
- **`override` 的顺序就是优先级。** 我把「大 PR 直接 blocks」放在「评审通过就放行」前面，就是为了让 800 行以上永远拿不到自动批准。反过来写，一个 3000 行的 PR 会因为 `code_review = pass` 被直接批准 —— 这是本工具里唯一一个「改一行 YAML 就出安全事故」的地方。

### 3.4 审计链：每条决策串前一条的摘要

```go
func appendHash(prev string, num int, d Decision) string {
	b, _ := json.Marshal(d)
	h := sha256.New()
	h.Write([]byte(prev))
	h.Write([]byte(fmt.Sprintf("%d|", num)))
	h.Write(b)
	return hex.EncodeToString(h.Sum(nil))[:16]
}
```

每条决策记录带上「前一条的摘要」，中间改任何一条历史都会断链。agent 审批最怕的不是判错，而是**判错了没人能证明当时用的是什么策略、什么输入**。哈希链是成本最低的取证手段：不需要外部存储，一条 JSONL 就能自证完整性。

## 四、11 条判定矩阵：把「语义理解」变成断言

策略单元测试的价值在于把「我以为它会批」变成「它必须批」。下面 11 条覆盖了默认值、阈值边界、override 顺序、嵌套路径和大小写。

| # | 场景 | 期望判定 | 席位需求 | 剩余 | 计费 |
|---|---|---|---|---|---|
| 1 | 小改动 + 评审通过 | approves | 1 | 0 | 是 |
| 2 | 小改动 + 评审不通过 | comments | 2 | 1 | 否 |
| 3 | 801 行 | blocks | 2 | 1 | 否 |
| 4 | 正好 800 行 | approves | 1 | 0 | 是 |
| 5 | 改 `.claude/approvals.yml` | comments | 2 | 1 | 是 |
| 6 | 改 `.github/workflows/` | comments | 2 | 1 | 是 |
| 7 | 计费路径 + 一位真人 | comments | 2 | 0 | 是 |
| 8 | 计费路径、无真人 | comments | 2 | 1 | 是 |
| 9 | `services/pay/internal/auth/jwt.go` | comments | 2 | 1 | 否 |
| 10 | `INTERNAL/Auth/JWT.go`（大小写） | comments | 2 | 1 | 否 |
| 11 | 纯文档 + 图片 | approves | 1 | 0 | 是 |

三条最反直觉的结论：

1. **第 7 条判定是 `comments` 而不是 `approves`。** 计费路径那条规则要求「一位真人且作者不算」，Claude 只能评论，所以即使人数已满足，最终判定仍是「要人看」。人数够了 ≠ Claude 能签字，这两件事在实现里必须分开。
2. **第 5、6 条照样计费。** 策略文件和 CI 配置被强制两人、Claude 只提示，但默认规则的 override 仍然要读 `claude/code_review` 才能判断 —— 只要条件里出现评审结论，这一轮评审就得跑。想省钱就得让高保护路径**不参与**默认规则的 override。
3. **第 10 条是安全项不是功能项。** 如果实现里对路径做了 `strings.ToLower`，第 10 条会命中鉴权规则；Linux CI 上它不会。两边不一致时，永远是「本地通过、线上绕过」这种形态。

`go test ./...` 结果 11/11 通过，另加 9 条 glob 用例。

## 五、拿真实提交跑一遍：14 条会被自动批准

光有矩阵不够，还得看真实分布。我把本站仓库最近 24 个非合并提交（902 个文件变更）转成 PR 元数据，用同一份策略跑了一遍：

| 判定 | 数量 | 说明 |
|---|---|---|
| `observe:approves` | 14 | 小改动 + 评审通过，Claude 可独自放行 |
| `observe:comments` | 8 | 需一位真人 |
| `observe:blocks` | 2 | 单次超 800 行的大提交 |

这个 58% 的自动批准率值得警惕，但更值得警惕的是那 2 条 blocks —— 它们恰好是万字长文和合并补丁那类「看起来无害、实际一次动了三十几个文件」的提交。**行数阈值是有用的，但它会漏掉「少量文件、大量语义变更」的提交**；反过来，生成代码的格式化提交又会因为行数虚高被误拦。所以 `diff_lines` 只能当第一层筛子，敏感路径白名单才是第二层。

性能上，评估是纯内存的规则匹配，成本可以忽略：

| 场景 | 优化前 p50 | 优化前 p99 | 优化后 p50 | 优化后 p99 |
|---|---|---|---|---|
| 20 文件 PR（2000 次） | 9.875 µs | 50.0 µs | 5.138 µs | 34.2 µs |
| 200 文件 PR（500 次） | 108.7 µs | 480.3 µs | 54.8 µs | 323.0 µs |
| 1000 文件 PR（100 次） | 592.6 µs | 2302.1 µs | 309.4 µs | 1654.6 µs |

优化只有一行：给每个 glob 预计算「第一个通配符之前的最长字面前缀」，文件路径不以该前缀开头就直接跳过匹配。

```go
func literalPrefix(pattern string) string {
	i := strings.IndexAny(pattern, "*?[")
	if i < 0 {
		return pattern
	}
	if j := strings.LastIndex(pattern[:i], "/"); j >= 0 {
		return pattern[:j+1]
	}
	return ""
}

// 在 ruleMatches 里：
if pre := literalPrefix(p); pre != "" && !strings.HasPrefix(f, pre) {
	continue
}
```

半速提升来自「绝大多数文件根本不可能命中」这个事实 —— 1000 个文件 × 3 条规则 × 若干个模式，绝大部分比较在第一层前缀就返回了。p99 掉得比 p50 更明显，说明长尾主要是被无谓的 glob 递归撑起来的。

把这两项加起来，单 PR 评估是微秒级，**真正的成本在评审调用（token）而不是判定**。这也是为什么「决策日志」这一层可以做得足够细：多记几十个字段，代价仍然可以忽略。

## 六、生产落地：七个会咬人的点

1. **`seats: 0` + auto-merge = 无人合并。** 官方明确提示过：策略不需要任何人批准，又开了 auto-merge 或 merge queue，PR 会自己合进去。main 分支上永远不要出现 0 席位。
2. **required check 要绑来源。** 只在分支保护里勾一个叫 `Claude Approvals` 的 check 是不够的，任何 app 都能发同名 status。要用 API 把 check 的来源绑到 Claude 的 GitHub App（app ID 1236702）。
3. **`override` 顺序写反。** 上面第 3.3 节已经踩过一次，这是本工具最贵的坑：放松条件写在前面，风控条件就永远不生效。
4. **策略文件自身要受保护。** `**/.claude/**`、`.github/**` 必须命中「两人 + Claude 只提示」；官方也把 policy、`.claude/classifiers/`、`REVIEW.md`、`CODEOWNERS` 列为自动保护对象。
5. **单一写权限的组织用不了。** 分支保护要求两位有写权限的人，只有一个人的组织里这个 check 永远过不去 —— 这不是 bug，是设计约束，上线前先确认团队规模。
6. **`/ship` 的 watch 用你的凭证跑你的代码。** 它会跑测试、钩子、基分支脚本，还会处理别人推上来的内容；只在你信任所有能 push 这条分支的人时开。PR Steward 读的是别人写的 PR 文本，prompt injection 面也在那儿，凭证范围要收窄。
7. **关停顺序不能乱。** 先关 Approvals，再关 PR Steward，最后关 Code Review —— 因为策略存在时，即使 Code Review 已关，也可能触发计费评审。

灰度路径只有一条值得走：`mode: observe` 跑两周，把它的判定和真人评审逐条对照，等分歧收敛到可接受范围，再删掉 `mode` 那行进 enforce，并把它设为 required check。observe 阶段照样计费，这些额度要算进预算，别等月度账单才发现。

```bash
# 观察期：看判定不生效
grep -n "^mode:" .claude/approvals.yml   # mode: observe

# 转 enforce 后，确认分支保护确实要求这个 check
gh api repos/{owner}/{repo}/branches/main/protection \
  --jq '.required_status_checks.contexts'

# 单 PR 预演：先离线跑，再让 Claude 说话
go run ./appr -policy .claude/approvals.yml -pr pr.json
```

## 七、这套东西的真正价值在哪

跑完这一轮，我对「agent 审批」的判断比看新闻时更保守：**它不是一个信任问题，而是一个策略工程问题**。同样的模型、同样的评审能力，判定结果完全由那份 YAML 和它的事实模型决定。也就是说，风险的大头不在「Claude 会不会看错」，而在「团队有没有能力写出一份不会随时间腐烂的规则文件」。

这和我之前写 [coding agent 凭证隔离](/ai/coding-agent-credential-isolation-broker-2026) 时的结论是同一个：把权限从 prompt 里搬出来，放进可 review 的配置里，然后给这份配置本身配上测试、审计和回滚路径。区别在于这次搬出来的是「签字权」，比凭证更抽象，因此更需要可执行的验证 —— 一个能离线跑策略、能把「我以为」变成断言的小工具，比任何一份治理 PPT 都有用。

顺带说，Claude Ship 只覆盖 GitHub（含 Enterprise Cloud），不支持 GitLab / Bitbucket，也不对 Pro / Max 开放。自建平台想复用这套思路，唯一可迁移的就是策略语义本身 —— 这也正是我选择自己复刻一遍而不是直接上产品的原因：**语义是可以带走的，托管产品不行**。

## 参考资料

- [Claude Ship 产品页（claude.com）](https://claude.com/product/claude-ship)
- [Claude Code 文档：Claude Ship / `/ship` / Claude Approvals policy（code.claude.com）](https://code.claude.com/docs)
- [Anthropic 发布公告（2026-11-23）报道与完整配置指南](https://freakyjolly.com/claude-ship-guide/)
- [Claude Ship 审批策略详解：`approvals.yml` 字段与 branch protection 前置检查](https://codedtx.com/insights/claude-ship-approval-policy-before-agents-merge)
- [PR Steward / Code Review / Approvals 三段式与安全边界（官方口径整理）](https://ai-news.ikangai.com/story/claude-ship-adds-code-review-pr-steward-and-claude-approvals-for-team-policies/)
- 相关站内文章：[MCP 治理面成型](/ai/mcp-governance-firewall-enterprise-enforcement-2026)、[coding agent 凭证隔离](/ai/coding-agent-credential-isolation-broker-2026)、[Agent 工具规模化](/ai/agent-tool-scale-deferred-tool-search-go-2026)
