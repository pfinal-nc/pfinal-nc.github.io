---
title: "vLLM Semantic Router v0.5 实测：schema 迁移与决策统一"
date: "2026-12-04 07:00:00"
author: PFinal南丞
tags:
  - ai
  - llm
  - routing
  - inference
  - migration
description: "vLLM Semantic Router 12 月 2 日发布 v0.5 Ariadne，把信号、守卫、评判收给一个决策模型，配置升到 schema v0.5。本文在 macOS 上装 CLI 实测：结构校验能拦什么、migrate 为何失败、8 组坏配置的真实报错，以及 9 类算法与 11 个插件怎么选。"
keywords:
  - vLLM Semantic Router
  - v0.5 Ariadne
  - LLM 路由
  - Mixture of Models
  - schema 迁移
  - escalate 算法
  - 决策模型
  - vllm-sr
---

一个请求进到多模型系统，真正决定成本与质量的动作只有一个：**让哪个模型答、让它想多深、允许它做什么**。vLLM Semantic Router 在 2026 年 12 月 2 日发布 v0.5「Ariadne」，把这三件事收进同一个决策模型，配置也从 v0.4 的旧结构切成 schema v0.5。官方说这一版是 **breaking release**，1,339 个提交、137 位贡献者（其中 89 位是第一次提交）。

我在 macOS（Python 3.14、没有 Docker）上把 CLI 装起来，逐个跑校验、迁移和 schema 发现。结论先说：**结构校验比想象中能拦，也比想象中能放过**；而 `vllm-sr config migrate` 在纯 CLI 环境里根本跑不起来——这两件事都会让“升级很顺利”的预期落空。

## 一、为什么路由被收成“一次判断”

传统做法是训练分类器：意图分类一个模型、PII 检测一个模型、难度打分又一个模型，规则把它们的输出拼起来。问题是每加一个信号就要多一个模型、多一份样本、多一条训练流水线，而且这些模型的标准各不相同，没法互相解释。

Ariadne 的改法是：**你写一个问题，同一个决策模型返回概率，规则在这些概率上做路由**。问题是有类型的——单选、是/否、打分、集合、片段，图片和视频还有框与轨迹。官方明确说，如果一个问题的类型和决策模型的能力不匹配，**配置直接加载失败**，而不是等运行期返回一个错误答案。

这一层设计带来两个直接后果：

- 信号、守卫、评判共用一套模型，参数、成本、推理位置只需要配一次；
- 路由的“错”变成了可归因的：记录里能看到问了什么问题、得了什么概率、选了谁。

决策模型本身也是分级的。默认的 **vela3-fast 跑在 CPU 上**，Vela 3.0/3.1、Decision 3.0 才补上打分与图像视频能力。官方还有个 System One Auto：小模型先答，难题再交给大模型。

## 二、配置长什么样：schema v0.5 的骨架

v0.5 把顶层收敛成七段：`version`、`listeners`、`providers`、`evaluation`、`recipes`、`entrypoints`、`global`。大部分部署只需要前四段加一个 recipe。

```yaml
version: v0.5

listeners:
  - name: "http-8899"
    address: "0.0.0.0"
    port: 8899
    timeout: "300s"

providers:
  defaults:
    model: "replace-with-your-model"
  models:
    - name: "replace-with-your-model"
      backend_refs:
        - name: "primary"
          provider: vllm
          endpoint: "host.docker.internal:8000"
          protocol: "http"
          weight: 100

recipes:
  - name: default
    decisions:
      - name: "default-route"
        description: "Catch-all route for every request while you build out more specific signals and decisions."
        priority: 100
        rules:
          operator: "AND"
          conditions: []
        modelRefs:
          - model: "replace-with-your-model"
            use_reasoning: false
```

这份模板是 `vllm-sr config init --output config.yaml` 直接吐出来的，不是我手写的。它把职责边界划得很清楚：

| 层 | 负责什么 | 常见误用 |
|---|---|---|
| `signals` | 检测事实（关键词、领域、复杂度、agent 身份） | 把判断写进信号里 |
| `projections` | 把多路证据合成一个结论 | 重复计算同一事实 |
| `decisions` | 定义资格与路由策略 | 在 decision 里写 prompt |
| `algorithms` | 选一个候选，或编排多个候选 | 把 executor 当 selector 用 |
| `plugins` | 在路由钩子上加行为 | 把安全策略塞进 decision |
| `providers` | 把逻辑模型名绑到真实端点 | 在 recipe 里写端点 |

这张表不是给架构师看的审美问题，而是排错顺序。路由答错了，先看 `signals` 有没有把事实测出来，再看 `decisions` 的资格条件写得是否过宽，最后才怀疑算法。很多人反过来：一上来调权重，结果信号根本没命中，权重怎么调都是随机。

## 三、在 macOS 上真的能跑多少

官方给的是 `curl -fsSL https://vllm-sr.ai/install.sh | bash`，但那个脚本装的是带容器的一整套。我只想验证配置层，所以直接用 pip：

```bash
python3 -m venv /tmp/srvenv
/tmp/srvenv/bin/pip install vllm-sr==0.5.0
/tmp/srvenv/bin/vllm-sr --version
# vllm-sr version: 0.5.0
```

装完第一件事不是 `serve`，而是校验。因为校验不需要模型、不需要 GPU，也不需要起服务：

```bash
/tmp/srvenv/bin/vllm-sr config init --output /tmp/sr/base.yaml
/tmp/srvenv/bin/vllm-sr config validate --config /tmp/sr/base.yaml
```

输出里有一句很关键的话，官方文档没有放在显眼位置：

```
✓ Configuration is valid
  Only the CLI's structural checks ran: no container runtime (Docker or Podman) is installed.
  The Router checks the model deployments, bindings and its other load-time rules;
  pass --router-binary (or set VLLM_SR_ROUTER_BINARY), --image or --endpoint to ask it.
```

也就是说，**没有容器时 `validate` 只做结构检查**。schema 对不对、引用能不能解析，它能报；模型能不能真的加载、绑定能不能连通，它不报。把 `validate` 通过当成“可以上线”，是这一版最容易踩的坑。

我顺手量了它的开销：同一份配置连跑三次，`real` 分别是 **0.74 / 0.74 / 0.75 秒**。放在 CI 的 pre-commit 里完全可接受，这也意味着没有理由跳过它。

## 四、八组坏配置：校验到底拦什么

光看“通过”没意义，得看它怎么拦。我拿模板当基线，逐项改坏，再跑 `config validate`，把原始报错留下来：

| 场景 | 改法 | 实际结果 |
|---|---|---|
| 引用不存在的信号 | decision 条件指向 `missing_signal` | 拦下：`references unknown signal 'missing_signal'` |
| 引用未声明的模型 | `modelRefs` 写 `ghost-model` | 拦下：`references unknown model 'ghost-model'` |
| 算法类型不存在 | `algorithm.type: quantum` | 拦下：`'quantum' is not one of ['escalate','fusion','multi_factor','random','ratings','remom','static','systemone','workflows']` |
| 插件类型不存在 | `plugins[0].type: telepathy` | 拦下：`'telepathy' is not one of ['context','fast_response','header_mutation','masking','prompt_cache','request_params','response_cache','response_guard','router_replay','system_prompt','tools']` |
| executor 缺配置块 | `type: escalate` 不带 `escalate` | 拦下：`algorithm.type=escalate requires escalate configuration` |
| executor 多写字段 | `escalate.max_attempts` | 拦下：`Additional properties are not allowed` |
| 旧 schema 直接提交 | `version: v0.3` | 拦下：`config schema v0.3 is removed; run vllm-sr config migrate` |
| 两个 decision 同名 | 复制一份 `default-route` | **通过**，结构检查不拦 |

最后一行值得单独说。同名 decision 在结构校验里是合法的，它属于“加载期/运行期”才暴露的问题——而加载期检查恰好需要容器或 Router 二进制。也就是说，**在纯 CLI 环境里，重名决策不会被任何一道关拦住**，只能靠命名规范或自己写脚本查。

反过来，`escalate` 的字段比想象中严格。我原以为 `max_attempts` 是自然写法，实际被 `additionalProperties: false` 直接拒绝。正确的形状要靠 schema 发现来查：

```bash
vllm-sr config schema --surface algorithm:escalate
```

输出里 `EscalateAlgorithmConfig` 只允许 `accept`、`order`（`size` 或 `cost`）、`quality`、`stages` 四个键。改成下面这样才通过：

```yaml
decisions:
  - name: "cheap-first"
    priority: 120
    rules:
      operator: "AND"
      conditions: []
    modelRefs:
      - model: "small-model"
      - model: "big-model"
    algorithm:
      type: escalate
      minimum_candidates: 2
      escalate:
        order: size
```

`minimum_candidates: 2` 是硬性约束：绑定阶段会真的数一遍候选模型，不足就拒绝发布 entrypoint。这一点比 v0.4 的置信度/级联算法清楚得多——老版本你只能靠“跑起来看它有没有升级”，新版本在配置里就把“至少几个模型”写死了。

## 五、算法与插件：9 个选一个，11 个挂上去

v0.5 把算法分成两类，这是理解配置的关键：

| 类别 | 类型 | 用途 |
|---|---|---|
| selector（选一个） | `static`、`random`、`multi_factor`、`latency-aware`（multi_factor 权重特例）、`systemone` | 从候选里挑一个出来答 |
| executor（编排多个） | `escalate`、`fusion`、`ratings`、`remom`、`workflows` | 依次试、并行问、投票、合成 |

插件则从 v0.4 的 15 类收成 11 类：`context`、`fast_response`、`header_mutation`、`masking`、`prompt_cache`、`request_params`、`response_cache`、`response_guard`、`router_replay`、`system_prompt`、`tools`。

其中 `masking` 是新增的，逻辑值得注意：它在请求被编码发给 provider **之前**，把邮箱、电话、姓名替换成 `[EMAIL_ADDRESS_0]` 这类确定性占位符；**检测器缺失时直接拒绝请求**，而不是原样发出去。这个“fail closed”的默认，比很多“检测失败就放行”的实现更接近生产要求。

`tools` 插件的取舍也很实际：让决策模型挑这次请求需要哪些工具，但**保留原有顺序**，这样 prompt cache 还能命中。顺序一乱，缓存全废，省下的 token 反而更贵。

## 六、迁移：`config migrate` 在纯 CLI 上直接失败

官方给的升级路径只有三步：

```bash
pip install vllm-sr==0.5.0
vllm-sr config migrate --config config.yaml   # 写出 config.migrated.yaml
vllm-sr serve --config config.migrated.yaml
```

我在同一台机器上跑第一步没问题，第二步直接翻车：

```
Error: No Router could migrate the configuration: no container runtime (Docker or Podman) is installed
Error: Or set VLLM_SR_ROUTER_BINARY to a Router binary
```

`migrate` 不是纯文本转换，它要把旧文件交给 Router 本体去重写，因此必须有容器或二进制。这对两类人影响很大：**在笔记本上先改配置再同步到集群的人**，和**想用 CI 做一次性迁移的人**。前者只能先装 Docker；后者要么在构建镜像里跑，要么把 Router 二进制塞进流水线。

顺带说清楚 schema 的体量。`vllm-sr config schema --full` 输出 **197,395 字节**的 JSON Schema，这已经不是能用眼睛读的规格了。官方因此提供了分节发现：

```bash
vllm-sr config schema --section recipes.candidate_requirements
```

返回的不是文档，而是可跳转的字段索引（`path`、`type`、`enum`、`href`），适合直接喂给 IDE 补全或自己的配置生成器。配置越复杂，这条命令越该先用。

## 七、内置 recipe 与生产落地的六个注意点

CLI 里还能离线列内置 recipe：

```bash
vllm-sr recipe builtin list      # 输出 JSON
```

本机只有一个 bundle `mom-v1`，包含 **5 个 recipe、23 条 decision**，每个 bundle 固定五个文件：`README.md`、`config.yaml`、`metadata.yaml`、`probes.yaml`、`recipe.dsl`。`probes.yaml` 的存在说明官方把“这个 recipe 该走哪条路”当成了可回归的测试用例，而不是口头约定。

23 条 decision 摊在 5 个 recipe 里，平均每个 recipe 不到 5 条，这个密度是刻意的：decision 越多，命中顺序与 tier 的关系越难预测，线上排查时你面对的不再是一条规则，而是一张优先级网。迁移时如果旧配置里有十几条并列 decision，先合并语义重叠的，再谈算法。

落到生产，我认为这一版有六件事必须先想清楚：

1. **别把 `validate` 当门禁的终点。** 它只跑结构检查。CI 里要额外准备 `--router-binary` 或 `--image`，否则模型绑定、部署可达性全是空白。
2. **决策模型放哪。** vela3-fast 能在 CPU 上跑，意味着路由本身可以进小规格节点；但一旦换成 Vela 3.1 或 Decision 3.0，就该按 GPU 资源重新排布，别默认它还是“零成本”。
3. **`minimum_candidates` 要按真实池子写。** 写大了，entrypoint 发布失败；写小了，escalate 在线上跑着跑着没得升。
4. **重名 decision 要自己查。** 结构校验不拦，加载期才会炸。命名带前缀是最便宜的做法。
5. **成本基线要固定。** 官方默认拿 recipe 池里最贵的模型当基线，这决定了报表里的“节省”是漂亮还是诚实。如果你的池子会换模型，基线也在悄悄漂移。
6. **插件顺序就是安全边界。** `masking` 必须在 provider 之前，`response_guard` 必须等整段流读完再放行。把这两个挂反，配置能过，事故照出。

还有一条不在配置里、但会影响复盘：路由记录**默认不保存 prompt 正文**，只留路由数据。这不是缺陷，是隐私默认值。可一旦线上出现“这次为什么走了贵模型”，你手里只有模型名和概率，没有原文，复现就得靠 session 与外部日志对齐。要么提前开 `verified` 级别的捕获，要么认了这个盲区。

## 八、结论：该不该现在升

如果你的路由还停留在“关键词 + 分类器 + 一堆 if”，v0.5 的价值是**把判断权收归一处**：一个问题、一个模型、一份可归因的记录，信号和守卫不再各养一个模型。代价是配置彻底换代——旧 schema 直接被拒，`migrate` 还要求容器。

如果你只是单模型、单供应商，这一版对你几乎没有收益，跳过即可。

真正该动手的，是那些“已经在多模型上跑，但说不清为什么这次走了贵模型”的团队：先用 `config schema --section` 把候选资格和算法约束对齐，再把 `minimum_candidates` 写实，最后才谈迁移。结构校验能替你挡住拼写和引用，挡不住设计。

同方向可以对照看：[MCP 2.0 无状态重构](/ai/mcp-2-0-stateless-protocol-rewrite-2026)讲的是协议层的收敛，[Gemini Decisions API 实战](/ai/gemini-decisions-api-rag-routing-agent-guardrails-2026)讲的是用打分替代生成做路由，[3000 个工具的检索降本](/ai/agent-tool-scale-deferred-tool-search-go-2026)则是工具规模的另一面。更多 AI 实战都在[人工智能专栏](/ai/)。

## 参考资料

- [vLLM Semantic Router v0.5 Ariadne: Routing the World's Intelligence](https://vllm.ai/blog/2026-12-02-v0.5-vllm-sr-ariadne-release)
- [Configuration（schema v0.5 顶层结构与最小示例）](https://vllm-sr.ai/docs/installation/configuration/)
- [Decisions：选择顺序与 tier 规则](https://vllm-sr.ai/docs/tutorials/decision/overview/)
- [Algorithms：selector 与 executor 清单](https://vllm-sr.ai/docs/tutorials/algorithm/overview/)
- [vllm-sr on PyPI（0.5.0 发布记录）](https://pypi.org/project/vllm-sr/)
- [semantic-router 源码仓库](https://github.com/vllm-project/semantic-router)
