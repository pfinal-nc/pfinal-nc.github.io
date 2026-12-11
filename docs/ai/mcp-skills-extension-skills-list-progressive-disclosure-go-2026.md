---
title: "MCP Skills 扩展实战：skills/list 渐进披露，Go 实测说明书瘦 97%"
date: 2026-12-12 07:00:00
author: PFinal南丞
tags: [mcp, skills, go, ai-agent, protocol]
description: "MCP Skills 扩展（SEP-2640）把工作流说明从 tool description 搬到 SKILL.md，用 skills/list 渐进披露、manifest 校验。本文用纯标准库 Go 实现三个方法，实测 40 个工具每轮上下文从 92KB 降到 21.7KB，附五组篡改实验与七个落地坑。"
keywords: ["MCP Skills", "skills/list", "渐进披露", "MCP 扩展", "SEP-2640", "Agent Skills", "Go MCP 服务端", "manifest 校验", "MCP 2026-07-28", "AI Agent 上下文"]
---

11 月 24 日 Anthropic 把 Skills over MCP 推上公开 beta 之后，我盯了两周才动手写它。原因很简单：这功能听起来像"给 MCP 服务器配个说明书"，落到代码里其实是一套带完整性校验的发现协议，而官方客户端目前还没铺开，能验证的只有协议本身。

所以这篇不讲生态意义，只讲三件事：它规定了什么、我怎么用 Go 把它跑起来、跑出来的数字是多少。

## 一、真正贵的是"说明书抄了 40 遍"

先说现状。MCP 的 `tools/list` 每次会话都要把工具名、描述、JSON Schema 塞进模型上下文。工具名和描述能说清"这个服务能干什么"，但说不清"这单活该怎么一步步干"。

于是团队最自然的做法是把流程写进 `description`。我按这个反模式造了一组夹具：40 个工具（10 个名词 × 10 个动词），每个描述后面挂同一段 8 步工作流——先校验权限、按顺序取对象、失败不重试超过两次、涉及金额先确认、回写审计字段、遇到 409 先读冲突处理说明、不要打印敏感字段、超过 100 条拆批。

实测这 40 条描述里纯工作流文字占了 **74,500 字节**，整份 `tools/list` 响应 **92,060 字节**。同一段文字抄了 40 遍，每一轮都重新注入。

把描述换成一句话版本，`tools/list` 掉到 **20,360 字节**。也就是说 71.7KB 全是重复说明，和工具本身的能力无关。

这就是 Skills 扩展要填的洞：给"怎么做"一个可发现、按需加载、可校验的位置，而不是塞进每个工具的描述里。

## 二、协议形状：一个目录、一份 manifest、四个方法

SEP-2640 已经 Final，扩展标识是 `io.modelcontextprotocol/skills`。它的设计很克制——没有新造一套文件系统，而是复用 Resources 原语，只加两个方法。

技能本身的格式并不新：6 月那篇 [Anthropic Agent Skills](/ai/anthropic-agent-skills-2026) 已经把 `SKILL.md` 加 references 的目录约定讲完了。新增的是分发层——谁提供、怎么发现、怎么证明自己没被改过。

服务端必须在 `server/discover` 里同时声明 `resources` 能力和这个扩展：

```json
{
  "capabilities": {
    "resources": {},
    "extensions": {
      "io.modelcontextprotocol/skills": { "directoryRead": true }
    }
  }
}
```

声明之后必须实现 `skills/list` 和 `skills/get`；技能文件本身走 `resources/read` 读。`directoryRead` 是可选项，开了才允许客户端调 `resources/directory/read` 逐层浏览目录。

`skills/list` 的每条记录长这样（真实响应，不是示意）：

```json
{
  "uri": "skill://code-review/SKILL.md",
  "frontmatter": {
    "description": "Review a diff using the team checklist and blocking rules.",
    "name": "code-review"
  },
  "resources": [
    {
      "uri": "skill://code-review/SKILL.md",
      "digest": "sha256:921830e708d4b4ec62606d9c125defc63354233fb2011e0fbe1f07ff3bc6d4f8",
      "size": 347
    },
    {
      "uri": "skill://code-review/references/checklist.md",
      "digest": "sha256:1953ba5f0703aeb36aad1f688cccfac1c7aba9056ad288b9a3b531e67e791c5c",
      "size": 182
    }
  ]
}
```

字段不多，但每个都有约束：

| 字段 | 含义 | 硬性要求 |
|---|---|---|
| `uri` | 技能入口，惯例 `skill://<name>/SKILL.md` | 名字只是标签，身份是「服务器 + URI」 |
| `frontmatter` | SKILL.md 的 YAML 原样保留 | 必须含 `name`、`description`，目录名要等于 `name` |
| `resources` | 全部文件的 manifest | 每个文件都要给 SHA-256 与字节数，或整体标 `"dynamic"` |
| `resultType` | 结果类型 | `list`、`get` 都必须返回 `"complete"` |
| `ttlMs` / `cacheScope` | 新鲜度与共享范围 | 必填，但不提供内容完整性保证 |

三条容易忽略的规则，直接决定了实现难不难：

1. **读 `SKILL.md` 不等于激活技能**。host 要把读请求路由到自己的技能加载路径，校验内容、走用户批准，才允许进模型上下文。
2. **批准绑定 manifest**。文件改了、加了、删了，批准立即失效，必须重新批准。这意味着技能不能当"热更新配置"用。
3. **不许提前取文件**。连接时、列表时、批准时都不许预取内容——渐进披露是硬要求，不是优化建议。

## 三、用 Go 写一个最小实现

我没用官方 SDK，直接拿 `net/http` 加 `encoding/json` 手搓，这样每个字段为什么这么填是清楚的。目录结构就是 Agent Skills 的约定：

```text
skills/
├── code-review/
│   ├── SKILL.md
│   └── references/checklist.md
├── incident-triage/
│   ├── SKILL.md
│   └── references/severity.md
└── invoice-approval/
    └── SKILL.md
```

第一步是扫描目录、生成 manifest。核心就三件事：解析 frontmatter、校验目录名、给每个文件算摘要：

```go
func ScanSkills(root string) ([]Skill, error) {
	var skills []Skill
	dirs, _ := os.ReadDir(root)
	for _, d := range dirs {
		if !d.IsDir() {
			continue
		}
		name := d.Name()
		raw, err := os.ReadFile(filepath.Join(root, name, "SKILL.md"))
		if err != nil {
			continue
		}
		fm, err := parseFrontmatter(raw) // 只取 name / description
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		if fm["name"] != name { // 规范要求：目录名 == name
			return nil, fmt.Errorf("%s: name 不匹配", name)
		}
		var res []Resource
		filepath.WalkDir(filepath.Join(root, name), func(p string, e fs.DirEntry, err error) error {
			if err != nil || e.IsDir() {
				return err
			}
			rel, _ := filepath.Rel(root, p)
			b, _ := os.ReadFile(p)
			res = append(res, Resource{
				URI:    "skill://" + filepath.ToSlash(rel),
				Digest: digestOf(b), // "sha256:" + hex
				Size:   len(b),
			})
			return nil
		})
		skills = append(skills, Skill{Entry: Entry{
			URI:         "skill://" + name + "/SKILL.md",
			Frontmatter: fm,
			Resources:   res,
		}})
	}
	return skills, nil
}
```

第二步是两个方法的处理。`skills/list` 直接把条目全量返回，带上 `ttlMs` 和 `cacheScope`；`skills/get` 按 URI 查表，查不到必须回 `-32602`，不能回空列表：

```go
case "skills/list":
	return map[string]any{
		"resultType": "complete",
		"skills":     s.skills,
		"ttlMs":      300000,   // 5 分钟
		"cacheScope": "public",
	}, nil

case "skills/get":
	var p struct{ URI string `json:"uri"` }
	json.Unmarshal(params, &p)
	sk, ok := s.byURI[p.URI]
	if !ok {
		return nil, &rpcError{-32602, "unknown skill uri: " + p.URI}
	}
	return map[string]any{"resultType": "complete", "skill": sk.Entry,
		"ttlMs": 300000, "cacheScope": "public"}, nil
```

`resources/read` 我加了一道 manifest 白名单：URI 必须在条目的 `resources` 里，否则直接拒绝。这样 `skill://code-review/../../etc/passwd` 连文件系统都碰不到（实测返回 `-32602`，而不是去读 `/etc/passwd`）。

跑起来之后用 curl 验一遍，注意每个请求都要带协议版本，header 和工作流对不上服务端要回 400：

```bash
# 声明能力
curl -s -X POST 127.0.0.1:18801 \
  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{}}'

# 列出技能（返回 frontmatter + manifest）
curl -s -X POST 127.0.0.1:18801 \
  -d '{"jsonrpc":"2.0","id":2,"method":"skills/list","params":{}}'

# 按需读正文
curl -s -X POST 127.0.0.1:18801 \
  -d '{"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":"skill://code-review/SKILL.md"}}'

# 旧版本号会被 400 挡掉
curl -s -o /dev/null -w '%{http_code}\n' -X POST 127.0.0.1:18801 \
  -H 'MCP-Protocol-Version: 2025-03-26' \
  -d '{"jsonrpc":"2.0","id":4,"method":"skills/list","params":{}}'
```

## 四、实测：每轮省 71.7KB，激活只花 1.8KB

环境是 M 系列 Mac、go1.27.2、`httptest` 起服务、每项 300 次请求取分位值。40 个工具、3 个技能、`tools/list` 在两种描述模式下各测一遍。

| 方案 | 每轮注入 | 说明写在哪 |
|---|---|---|
| 胖 `tools/list`（40 条各带流程） | 92,060 B | 每个工具的描述里 |
| 瘦 `tools/list` + `skills/list` | 20,360 + 1,329 = 21,689 B | 描述一句话，流程在 SKILL.md |

每轮少 **70,371 字节**，降幅 76.4%。按 20 轮会话算，累计省 **1,407,420 字节**，差不多 1.34 MiB。

单看"说明书"这部分更直观：74,500 字节的重复流程，收成一份 347 字节的 `SKILL.md`，差 **214.7 倍**。而且技能是按需加载的——不触发就不用付这 347 字节。

首轮激活的一次性成本也量了：`skills/list` 1,329 B 加 `resources/read` 返回的 544 B，合计 **1,873 字节**，之后靠 `ttlMs` 缓存。

延迟上，`skills/list` 是纯内存查表加序列化，`p50` 65µs、`p95` 83µs；`resources/read` 多一次读盘，`p50` 70µs。相比之下胖 `tools/list` 光序列化就 `p50` 316µs、`p95` 769µs——上下文体积省下来的不只是 token，还有服务端每轮的 CPU。

| 接口 | p50 | p95 |
|---|---|---|
| `tools/list`（胖） | 316 µs | 769 µs |
| `tools/list`（瘦） | 201 µs | 448 µs |
| `skills/list` | 65 µs | 83 µs |
| `resources/read` | 70 µs | 134 µs |

需要说明的是，这些数字来自本机进程内 `httptest`，没有跨机房网络开销，绝对值的意义有限；有意义的是量级差和体积差。

## 五、完整性校验：五组篡改实验

规范对 host 的要求很硬：读文件前必须校验**原始字节数**和 **SHA-256**，`SKILL.md` 还要把 frontmatter 逐字段跟条目比对；任何一项不过，内容就不许用。

我在 host 侧复刻了这套 `Verify`，拿真文件做了五组实验：

| 改动 | 结果 | 被哪条拦住 |
|---|---|---|
| 原样（347 B） | 通过 | — |
| 尾部加一个空格（348 B） | 拒绝 | size 不符 |
| 同长度改一个字符（`Review` → `RevieW`） | 拒绝 | digest 不符 |
| LF 换 CRLF（358 B） | 拒绝 | size 不符 |
| 条目 metadata 被改（字节没动） | 拒绝 | frontmatter 不一致 |

第四行是真实世界里最容易踩的：Windows 上编辑一下、`core.autocrlf` 一开，文件就多出 11 个 `\r`，字节数和摘要全变，host 直接拒绝加载。所以 `SKILL.md` 要当成构建产物对待——在 CI 里生成、算摘要、发版，而不是让谁在本地随手改。

第五行更值得注意：字节没变、摘要对得上，但条目里的 `description` 被改过。这种情况靠 digest 拦不住，必须靠 frontmatter 逐字段比对。规范把这条单独列出来，就是因为"内容完整"和"元数据可信"是两件事。

校验成本可以忽略：`Verify` 一份 347 字节的 `SKILL.md` 平均 1.25µs（2000 次取中位），单独算 40KB 的 SHA-256 约 96µs。扫描 200 个技能、600 个文件生成全量 manifest 一共 16ms，摊到每个技能 0.08ms——放进服务启动路径完全没问题。

## 六、生产落地：七个必须提前想清楚的坑

**一、manifest 必须按"实际吐出去的字节"算。** 不是按仓库里的文件算。构建时若做了换行归一化、模板替换、BOM 处理，摘要就得在产物上重算。我们线上做法是构建阶段生成 manifest 一起打包，运行期只读不算，否则每次请求都要重扫目录。

**二、`skills/list` 不是免费的。** 200 个技能、每个 3 个文件的清单，实测 **110,598 字节**，单条 656 字节。那个"1.3KB 的清单"只在 3 个技能的规模成立。上规模必须用分页（每页 20 条约 11KB）加 `ttlMs` 缓存，并且按服务器拆——不要把所有技能塞进一个 MCP server。

**三、批准绑定 manifest，别把 playbook 当热配置。** 改一个字节，用户此前的批准就作废。想让流程常改常新，要么接受反复批准，要么用 `"resources": "dynamic"`——但 dynamic 意味着放弃摘要校验这道防线，host 可以合法拒绝这类技能。

**四、缓存必须只读或每次校验。** 规范要求磁盘缓存要么防篡改（模型、工具、其他用户都不能改），要么每次访问都校验字节；而且缓存文件不能混进本地文件系统的技能发现路径，重启后还要保留 MCP 来源。换句话说，`~/.cache/skills/` 里那堆文件不能被当成"用户自己装的技能"。

**五、它和 [2026-07-28 的无状态协议](/ai/mcp-2026-07-28-spec-stateless-oauth-migration-2026)是一套的。** 每个请求自带协议版本和客户端能力，服务端不记会话。我用两个进程做了对照：无状态模式下两副本轮询 100 次全部成功；同样的代码打开 session 校验，100 次里只有 50 次成功，另一半是 `404 unknown session`。技能这种"发现—读取"的短请求如果再依赖粘性会话，横向扩容就没法做。

**六、技能是内容，不是代码，但仍要按代码 review。** 它最终会进模型上下文，等于一段会被执行的指令。别把用户输入、工单正文直接拼进 `SKILL.md`；也别让技能的 `description` 决定它能不能被自动选中——那是个提示注入面。这块的攻击面我在[另一篇](/security/offensive/ai-agent-skills-mcp-attack-surface-2026)里拆过。

**七、Skills 不替代 tool search。** 两者解决的不是一个问题：tool search（[这篇实测](/ai/agent-tool-scale-deferred-tool-search-go-2026)）压的是"工具太多、定义太长"，管的是 what；Skills 压的是"流程太长、说明重复"，管的是 how。三千个工具的场面还是得先检索工具，再谈技能。

还有一个协议层的细节容易漏：Streamable HTTP 会把协议版本镜像进 `MCP-Protocol-Version` header，body 才是真相，两者不一致服务端必须回 400。我第一版把 header 当可选，压测时被一条 `2025-03-26` 的旧客户端打穿，加了校验才干净。

## 七、现在要不要上

如果你维护的 MCP 服务器有"多步流程、需要 read 参考资料、失败要按规则处理"这类内容，值得现在就按扩展做一版：协议已经 Final，实现只多两个方法和一次摘要计算，客户端没铺开也不影响服务端先就位——`server/discover` 里不声明，老客户端的行为完全不变。

反过来，如果服务器只是几个无状态的查改接口，硬塞技能只会多一层发现成本，收益是负的。

我这套实现是 700 行左右的纯标准库代码，跑通了 `skills/list`、`skills/get`、`resources/read`、目录读取、摘要校验和两个篡改用例，`go test` 全过。数字都在上面，复现路径也不长。

## 参考资料

- [Skills extension spec（modelcontextprotocol.io）](https://modelcontextprotocol.io/extensions/skills/overview)
- [SEP-2640: Skills Extension（Final）](https://modelcontextprotocol.io/seps/2640-skills-extension)
- [Anthropic: MCP servers can now ship skills, run tasks, and more](https://claude.com/resources/articles/skills-over-mcp-tasks-and-more)
- [modelcontextprotocol/ext-skills 规范仓库](https://github.com/modelcontextprotocol/ext-skills)
- [Agent Skills specification](https://agentskills.io/specification)
- [MCP 2026-07-28 Transports（version header 与请求元数据）](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)
