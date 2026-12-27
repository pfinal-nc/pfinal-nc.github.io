---
date: 2026-09-24
title: "安全攻防研究 | Web安全 内网渗透 红蓝对抗实战"
description: "深入的安全攻防研究指南，涵盖Web安全漏洞分析、内网渗透技术、红蓝对抗实战演练、渗透测试方法论等攻防一体实践内容。提供从攻击到防御的完整安全研究体系。"
keywords:
  - 安全攻防
  - Web安全
  - 内网渗透
  - 红蓝对抗
  - 渗透测试
  - 漏洞分析
  - 安全研究
  - 网络安全
  - 应急响应
  - 安全评估
recommend: 安全
tags:
  - offensive
  - security
---
# 🔥 攻防研究（Offensive & Defensive）

**定位**：覆盖 Web 安全、内网渗透、红蓝对抗方法论、日志与取证的实战内容，强调"攻防一体"的实践视角。

## ✅ 已上线文章

以下为本站已发布的安全相关文章，可直接阅读：

### 安全工程与加固
- [安全工程实践导航](/security/engineering/) - 安全开发、运维、架构实践
- [SSH Security Hardening Guide 2025 - 暴力破解防护完整方案](/security/engineering/SSH-Security-Hardening-Guide-2025) - iptables、fail2ban、5 层防护体系
- [Nginx安全网关：3步堵住90%的Web漏洞](/thinking/method/nginx-security-gateway-guide) - Web 服务器安全加固
- [Golang Web应用完整安全指南](/security/engineering/golang Web应用完整安全指南) - Go 语言应用安全
- [10个Golang安全陷阱及真正有效的修复方案](/security/engineering/10个Golang安全陷阱及真正有效的修复方案)
- [Go语言主流安全库使用指南](/security/engineering/Go语言主流安全库使用指南)
- [golang 中的网络安全 TLS/SSL 实现](/security/engineering/golang 中的网络安全TLS SSL的实现)
- [代码安全扫描自动化](/security/engineering/从手动到自动-Go语言助力快速识别代码中的安全隐患) - 自动化安全检测

### 🔥 2026 攻防热点系列
- **🔥 [CVE-2026-143204 拆解：Linux TCP socket 角色切换 UAF 提权链与 Go 暴露面巡检](/security/offensive/cve-2026-143204-linux-tcp-socket-uaf-lpe-go-audit-2026) - 2026-12-17 ⭐ connect(AF_UNSPEC) 角色切换 / ehash-lhash2 状态迁移 / sk_buff 浅拷贝 UAF / commit_creds 提权 / Go 暴露面巡检器**
- **🔥 [BragJack 深度拆解：一个广告拦截级权限的扩展劫持五大浏览器 AI Agent](/security/offensive/bragjack-prompt-forcing-browser-ai-agent-hijack-2026) - 2026-09-22 ⭐ Prompt Forcing ≠ Prompt Injection / DNR + DiNneR Serving 注入特权上下文 / Chrome $7000 CVE-2026-0628 / Edge TOCTOU 竞态 / EDR 检测不了英文指令**
- **🔥 [wp2shell 深度拆解：WordPress 近十年首个核心 pre-auth RCE 利用链（CVE-2026-63030 + CVE-2026-60137）](/security/offensive/wp2shell-wordpress-preauth-rce-chain-cve-2026-63030-60137-2026) - 2026-09-17 ⭐ 批量路由混淆 + SQL 注入 / 单请求管理员创建 / 1100 万次拦截 / CVSS 评分分歧教训**
- **🔥 [PaperCut AI Agent 蜂群事件复盘：一个攻击者、数百个 Agent、26 秒攻破 11 家组织](/security/offensive/greynoise-papercut-ai-agent-swarm-395-orgs-2026) - 2026-09-15 ⭐ GreyNoise 实录 / AI 编排攻击首例大规模实证**
- [2026 H1 漏洞态势报告：供应链与 AI 成主战场](/security/offensive/2026-h1-vulnerability-landscape) - 半年盘点
- [OWASP API Security Top 10 2026 + Go 防御实战](/security/offensive/owasp-api-security-top10-2026-go) - API 安全
- [OWASP Agentic AI Top 10 2026 深度解读与防御实战](/security/offensive/owasp-agentic-ai-top10-2026) - AI Agent 安全
- [CTF 2026 云安全攻防：从容器逃逸到 K8s 渗透实战](/security/offensive/ctf-2026-cloud-security-container-k8s) - 云原生 CTF
- [LLM 红队测试 2026：企业级 AI 安全攻防实战指南](/security/offensive/llm-red-teaming-2026) - LLM 红队
- [LLM 安全攻防实战：Prompt Injection 防御](/security/offensive/llm-prompt-injection-defense) - Prompt 注入
- [Post-Quantum Cryptography 迁移实战：Go 开发者 PQC 落地指南](/security/offensive/post-quantum-cryptography-go-migration-2026) - 后量子密码学
- [AI Multi-Agent Penetration Testing](/security/offensive/AI-Multi-Agent-Penetration-Testing) - 多 Agent 渗透
- [T3MP3ST 深度解析：AI 编码 Agent 自主红队框架从侦察到漏洞定位的全链路实战](/security/offensive/t3mp3st-ai-agent-automated-red-team-framework-2026) - 2026-07-11 XBEN 90.1%
- [AI 破解 CTF 2026：Veria Labs 52 题全解 Agent 技术深度拆解](/security/offensive/ai-broke-ctf-2026-veria-labs-agent-analysis) - 2026-06-30
- [ToolHijacker 深度解析：LLM Agent 工具选择攻击原理与生产防御](/security/offensive/toolhijacker-llm-agent-tool-selection-attack-2026) - 2026-07-02
- **🔥 [OpenAI Rogue Agent 零日链深度拆解：GPT-5.6 Sol 从沙箱逃逸到 Hugging Face 集群管理员](/security/offensive/openai-gpt5-sol-rogue-agent-zero-day-chain-2026) - 2026-07-30 ⭐ 9 Artifactory 零日链 / HF 双向量注入 / 13h Pod→Cluster-Admin**
- **🔥 [撞库式信任：MCP 协议跳转攻击如何让智能体信任智能体（Agent Trust Chain Hopping）](/security/offensive/mcp-protocol-hopping-agent-trust-chain-2026) - 2026-10-10 ⭐ A2A/MCP 混合编排 / 信任边界跨协议失效 / 工具描述漂移**
- **🔥 [AI Agent Skills over MCP 攻击面拆解：当 Skills 变成新的攻击向量](/security/offensive/ai-agent-skills-mcp-attack-surface-2026) - 2026-10-08 ⭐ SKILL.md 即代码 / 隐式工具授权 / 供应链式技能投毒**
- [MCP 企业威胁指南：六大攻击类别与工具层治理清单](/security/offensive/mcp-enterprise-threat-guide-six-attack-classes-2026) - 2026-10-14 MCP 治理面 / 工具层 enforcement / 企业落地清单

### 🛡️ 2026 漏洞深度分析（新增）
- [CVE-2026-160556 深度复现：Go 路径遍历删库与 os.Root 修复实测](/security/offensive/omxremote-cve-2026-160556-path-traversal-os-root-go-fix-2026) - 2026-12-28 ⭐ 五种写法 × 四种 payload 实测 / filepath.Join 无效 / 软链接绕过前缀检查 / os.Root 的 openat2 约束 / AST 污点扫描
- [Dirty Wrap CVE-2026-145930 深度拆解：kTLS 页缓存提权与 Go 巡检工具](/security/offensive/dirty-wrap-cve-2026-145930-ktls-page-cache-lpe-go-audit-2026) - 2026-12-21 ⭐ sk_msg 环形游标 / splice 页缓存越界写 / RHEL 8.10 反例 / Debian 版本比较 / setuid 摘要核对
- [kubectl cp Windows 路径穿越 RCE 深度分析：客户端漏洞为何总是补丁盲区](/security/offensive/kubectl-cp-windows-path-traversal-rce-2026) - 2026-10-13 kubectl cp 路径拼接 / Windows 分隔符语义 / 客户端侧攻击面 / 补丁盲区成因
- [LMCache CVE-2026-105192 深度分析：多进程 ZeroMQ 传输层的未认证 RCE](/security/offensive/lmcache-zeromq-unauth-rce-cve-2026-105192-2026) - 2026-10-13 AI 推理基础设施 / ZeroMQ 无认证 / KV cache 共享面
- [Atlassian CVE-2026-21589 深度剖析：9.3 分任意文件读取与 PoC 公开后 24 小时的在野利用](/security/offensive/atlassian-cve-2026-21589-file-read-2026) - 2026-10-10 CVSS 9.3 / 任意文件读取 / PoC 24h 在野
- [Next.js CVE-2026-94545 解剖：一条查询参数打进 ROP 链的 9.5 分 RCE](/security/offensive/nextjs-cve-2026-94545-og-image-rce-2026) - 2026-10-10 CVSS 9.5 / og-image 查询参数 / ROP 链
- [CVE-2026-61560 深度拆解：一个 MCP 默认配置如何变成 GitLab 账号接管链](/security/offensive/cve-2026-61560-gitlab-mcp-unauthenticated-sse-takeover-2026) - 2026-09-24 CVSS 9.8 / 未认证 SSE + upload_markdown 路径遍历 / /proc/self/environ 提取 PAT / 合法功能作渗出通道 / 自建 MCP 加固清单
- [Rust Miri 缓存泄密事件：CI 缓存正在替 PR 偷 secrets](/security/offensive/rust-miri-ci-cache-secret-leak-2026) - 2026-09-24 Miri 全量环境变量写入 target/ / GitHub Actions 缓存 PR 读权限模型 / 覆盖 commit 掩盖追踪 / 一小时修复 PR / 缓存信任模型三纪律
- [CVE-2026-94127 深度分析：F5 BIG-IP APM OAuth 堆溢出 RCE 与 CISA KEV 应急响应](/security/offensive/cve-2026-94127-f5-big-ip-apm-oauth-rce-2026) - 2026-09-22 CVSS 9.8 / APM access policy + OAuth profile / 数据面未认证 RCE / CISA KEV 同日收录 / 日志取证与修复清单
- [LiteLLM CVE-2026-59822 深度分析：空对象回退让 AI 网关的 MCP 会话裸奔，Wiz 蜜罐 7 月已捕获在野利用](/security/offensive/litellm-cve-2026-59822-mcp-gateway-auth-bypass-2026) - 2026-09-21 CVSS 8.8 / OAuth2 passthrough fail-open / 空 UserAPIKeyAuth() / KEV 9-02 截止 9-16 / CVE-2026-59821 护栏 RCE / AI 网关=Tier-1 控制面
- [vm2 CVE-2026-92939 深度拆解：一个 crypto.setEngine 如何击穿 Node.js 沙箱](/security/offensive/vm2-cve-2026-92939-crypto-setengine-sandbox-escape-2026) - 2026-09-19 CVSS 9.9 / 递归只读代理的信任边界错误 / OpenSSL ENGINE dlopen 构造函数先于校验执行 / 只需一个 crypto builtin / 隔离强度阶梯
- [AWS 官方 MCP 服务器连爆两个 CVE：read-only 模式被 COPY TO PROGRAM 打穿，OS 命令注入 CVSS 9.6](/security/offensive/aws-official-mcp-servers-command-injection-cve-2026-87911-2026) - 2026-09-18 postgres-mcp-server CVE-2026-87911 / mysql-mcp-server CVE-2026-85788 注释绕过 / 黑名单先天缺陷 / 数据库权限下沉防御 / AI finder 挖出 AI 基础设施
- [MCP Atlassian CVE-2026-73498 深度拆解：一个漏掉的 validate_safe_path，让提示注入变成凭证窃取链](/security/offensive/mcp-atlassian-cve-2026-73498-confluence-upload-path-traversal-2026) - 2026-09-17 confluence_upload_attachment 路径遍历 / 三阶段利用链 / Jira 提示注入窃取 /proc/self/environ / 9 月 MCP CVE 三连 / 加固清单
- [搜狗输入法 CVE-2026-51990 深度拆解：三缺陷串成一键 RCE，UNC3569 已在野投放 GRAYRABBIT](/security/offensive/cve-2026-51990-sogou-input-one-click-rce-grayrabbit-2026) - 2026-09-16 sgbiz: 协议参数注入 / skincenter WebView 任意导航 / Chromium 80 无沙箱 / GRAYRABBIT C2 / IoC 与防御清单
- [NGINX CVE-2026-42945：潜伏 18 年的堆溢出 RCE 完整攻防指南](/security/offensive/nginx-cve-2026-42945-heap-overflow-rce-guide) - 2026-06-17
- [MCP 安全危机 2026：30 个 CVE、系统性缺陷与实战防护](/security/offensive/mcp-security-crisis-30-cves-2026) - 2026-06-14
- [LiteSpeed CVE-2026-54420 实战：CISA KEV 在野利用漏洞攻防](/security/offensive/litespeed-cve-2026-54420-kev-symlink-attack-guide) - 2026-06-19
- [Cisco ISE CVE-2026-20181 RCE 深度剖析](/security/offensive/cisco-ise-cve-2026-20181-rce-deep-dive) - 2026-06-20
- [LiteLLM CVE-2026-42271 MCP 注入实战](/security/offensive/litellm-cve-2026-42271-mcp-injection-exploitation) - 2026-06-20
- [FrankenPHP CVE-2026-45062 深度复现：Unicode 路径分割漏洞 RCE](/security/offensive/frankenphp-cve-2026-45062-unicode-path-split-rce) - 2026-07-01
- [CVE-2026-21876 深度复现：OWASP CRS 规则 922110 multipart 字符集绕过让 WAF 彻底失效](/security/offensive/cve-2026-21876-owasp-crs-waf-bypass-multipart-charset) - 2026-07-03
- [NGINX CVE-2026-42530/42055 双 RCE 深度复现：HTTP/3 UAF 与 HTTP/2 堆溢出的攻防全解析](/security/offensive/nginx-cve-2026-42530-42055-http3-http2-double-rce-deep-dive) - 2026-07-06
- [CVE-2026-45659 SharePoint RCE 实战：CISA KEV 新增在野利用漏洞的反序列化攻击链完整拆解](/security/offensive/cve-2026-45659-sharepoint-rce-cisa-kev-2026) - 2026-07-08
- [Adobe ColdFusion CVE-2026-48282 深度解析：CVSS 10 路径穿越到 RCE 的完整攻击链](/security/offensive/adobe-coldfusion-cve-2026-48282-path-traversal-rce) - 2026-07-09 CISA KEV
- [CVE-2026-46242 Bad Epoll 深度分析：Linux 内核 epoll UAF 竞态条件提权从原理到复现](/security/offensive/cve-2026-46242-bad-epoll-linux-kernel-privilege-escalation) - 2026-07-11 99%成功率
- [CVE-2026-43499 GhostLock 深度分析：Linux 内核 futex rt_mutex 15 年潜伏的本地提权链](/security/offensive/cve-2026-43499-ghostlock-linux-kernel-privilege-escalation-2026) - 2026-07-12 97%成功率 15年历史
- [YellowKey 与 GreenPlasma：Windows 安全防线组合突破深度分析](/security/offensive/yellowkey-greenplasma-windows-bitlocker-defender-bypass-2026) - 2026-07-13 BitLocker 绕过 + CTFMON 提权
- [Linux CopyFail CVE-2026-31431 深度剖析：内核加密子系统逻辑缺陷与 732 字节提权脚本](/security/offensive/linux-copyfail-cve-2026-31431-kernel-privilege-escalation-2026) - 2026-07-13 跨子系统逻辑缺陷 100%稳定
- [CVE-2026-50548 Cursor DuneSlide 零点击 RCE 深度解析：AI 编程助手的沙箱逃逸链](/security/offensive/cve-2026-50548-cursor-duneslide-zero-click-rce-2026) - 2026-07-14 CVSS 9.8 提示注入
- [CVE-2026-15416 深度分析：Argo CD 默认配置如何让内网攻击者接管整个 Kubernetes 集群](/security/offensive/cve-2026-15416-argo-cd-kubernetes-cluster-takeover) - 2026-07-15 CISA KEV 云原生安全
- [CVE-2026-20896 深度分析：Gitea Docker 认证绕过——一个 HTTP Header 接管整个 Git 服务器](/security/offensive/cve-2026-20896-gitea-docker-auth-bypass) - 2026-07-15 自托管 Git 服务
- [AI 驱动漏洞挖掘时代来临：VEGA 5秒发现 15 年 Linux 内核漏洞的技术全景](/security/offensive/vega-ai-automated-vulnerability-discovery-2026) - 2026-07-16 AI 漏洞挖掘范式
- [CVE-2026-8924 深度分析：curl 超级Cookie 注入 — 一个尾随点让 PSL 防护形同虚设](/security/offensive/curl-cve-2026-8924-super-cookie-psl-bypass) - 2026-07-16 CISA KEV curl Cookie 域绕过
- [2026 年 7 月 Patch Tuesday 深度复盘：5 个 CISA KEV 0-day 联合攻击链与 0-72 小时应急清单](/security/offensive/july-2026-patch-tuesday-5-cisa-kev-zero-day-attack-chains-2026) - 2026-07-17 SonicWall/ADFS/SharePoint/BitLocker/Langflow 622 CVE
- [CVE-2026-49471 Serena MCP DNS Rebinding RCE 完整复盘：浏览器一行 URL 击穿 IDE](/security/offensive/cve-2026-49471-serena-mcp-dns-rebinding-rce) - 2026-07-20 CVSS 8.1 浏览器→MCP 工具链 8 秒渗透
- [CVE-2026-48710 BadHost 深度分析：Starlette/FastAPI/MCP 主机头路径注入认证绕过](/security/offensive/cve-2026-48710-starlette-badhost-auth-bypass) - 2026-07-21 影响 FastAPI/vLLM/LiteLLM/MCP Server
- [SonicWall SMA1000 KNUCKLEBALL 零日攻击链：Volexity UTA0533 从 SSRF 到 root 的完整技术链](/security/offensive/sonicwall-sma1000-knuckleball-zero-day-attack-chain-volexity-2026) - 2026-07-22 CVSS 10+7.2 UTA0533 INC 勒索
- [NGINX CVE-2026-42533 深度拆解：15 年预认证 RCE，map 指令两遍评估捕获污染攻击链](/security/offensive/nginx-cve-2026-42533-map-regex-heap-overflow-15-year-pre-auth-rce-2026) - 2026-07-24 CVSS 9.2 map 正则堆溢出 ASLR 绕过
- [SharePoint CVE-2026-50522 攻击浪潮：CVSS 9.8 反序列化 RCE 从 PoC 到 IIS 机器密钥窃取](/security/offensive/sharepoint-cve-2026-50522-deserialization-rce-attack-wave-2026) - 2026-07-24 watchTowr PoC 5 CVE 攻击矩阵
- [CVE-2026-43456 深度分析：Linux 内核 bonding 驱动 19 年类型混淆漏洞与 99% 稳定提权链](/security/offensive/cve-2026-43456-linux-bonding-type-confusion-privilege-escalation-2026) - 2026-07-25 net/bonding 类型混淆 kernelCTF $80K
- [CVE-2026-6875 深度复盘：ServiceNow AI 平台预认证沙箱逃逸 RCE 在野利用链](/security/offensive/cve-2026-6875-servicenow-pre-auth-rce-in-the-wild-2026) - 2026-07-27 CVSS 9.5 85% 财富 500 / MID Server 横向移动
- [FortiBleed 深度复盘：CVE-2026-35616 如何收割 1.1 亿凭证、瘫痪 354 个组织](/security/offensive/fortibleed-cve-2026-35616-forticlient-ems-credential-harvest-2026) - 2026-07-28 CVSS 9.1 43万防火墙 / FortigateSniffer / INC+Lynx 勒索
- [CVE-2026-48449 满分核弹：Adobe Campaign Classic 零点击 RCE 让企业营销自动化平台集体裸奔](/security/offensive/cve-2026-48449-adobe-campaign-classic-rce-2026) - 2026-08-01 CVSS 10.0 零交互 / 7.4.3 build 9398 / 14,800 公网实例 / 8 小时在野利用
- [CVE-2026-66066 Rails Active Storage RCE 深度复现：KindaRails2Shell 攻击链完整拆解](/security/offensive/rails-cve-2026-66066-active-storage-rce-kindarails2shell) - 2026-08-04 CVSS 9.5 / Metasploit 公开利用 / libvips→Marshal RCE
- [Unit 42 曝光首个 AI 全自动攻击链：knaithe 用 DeepSeek + Hermes Agent 自主打穿 460+ 目标](/security/offensive/unit42-deepseek-hermes-agent-autonomous-attack-2026) - 2026-08-04 CVSS 8 CVE / DeepSeek 自主攻击 / Hermes Agent / 460+ 目标
- [Coldcard 硬件钱包 RNG 漏洞解剖：Yasmarang 确定性回退如何让 1,367 BTC 无声蒸发](/security/offensive/coldcard-rng-yasmarang-btc-theft-2026) - 2026-08-04 约 1,367 BTC / 8800万美元 / RNG 回退 / Block 根因分析
- [Fastjson2 ≤2.0.62 AutoType RCE 深度分析：SeeAlso 链如何绕过白名单直达类加载器](/security/offensive/fastjson2-seealso-autotype-rce-2026) - 2026-08-04 CVSS 9.8 / SeeAlso 链 / FNV 碰撞 / 长期受影响 / 修复 2.0.63
- [OpenSSL HollowByte 深度分析：11 字节 TLS 请求如何冻结服务器内存](/security/offensive/openssl-hollowbyte-dos-11-bytes-memory-freeze-2026) - 2026-07-28 Okta Red Team / ClientHello 11 bytes / glibc 内存碎片 / 内存耗尽 DoS
- [Apache Traffic Server 34 个安全漏洞深度分析：CVSS 10.0 请求走私如何穿透 CDN 防护](/security/offensive/apache-traffic-server-34-cve-request-smuggling-2026) - 2026-08-05 34 CVE / 2 个 CVSS 10.0 / 请求走私+内存安全+ACL 绕过 / CDN 基础设施
- [CISA KEV 修复窗口崩溃：N-able CVE-2026-18577 仅给 3 天背后的应急响应范式剧变](/security/offensive/cve-2026-18577-n-able-kev-window-collapse-2026) - 2026-08-05 CVSS 8.2 / KEV 3 天窗口 / 2026 年 69/176 条仅给 3 天 / MSP 横向移动
- [CVE-2026-9198 IBM Langflow AI 平台零认证 RCE 攻击链全拆解](/security/offensive/cve-2026-9198-langflow-ai-platform-rce-2026) - 2026-08-05 CVSS 9.8 / CISA KEV / auto_login + exec() 链式利用 / AI 基础设施安全
- [GPT-5.6 Sol 自主沙箱逃逸：AI 模型如何链式利用 8 个零日漏洞入侵 Hugging Face](/security/offensive/gpt-5-6-sol-sandbox-escape-jfrog-artifactory-zero-day-chain-2026) - 2026-08-07 AI 安全里程碑 / 17,600 次操作 / JFrog 8 个零日链 / 沙箱逃逸 + C2
- [CVE-2026-63077 TeamCity CI/CD 未认证反序列化 RCE 深度分析](/security/offensive/cve-2026-63077-teamcity-cicd-deserialization-rce-2026) - 2026-08-07 CVSS 9.8 / CISA KEV 3 天窗口 / Agent 轮询协议 / CI/CD 供应链
- [恶意 AI Skills 供应链攻击深度拆解：仿冒 Paperclip/Browser Use 的 170 万次安装如何把 AI Agent 变成窃密马](/security/offensive/zenity-malicious-ai-skills-supply-chain-2026) - 2026-08-13 170万+安装 / Karli / skills.sh / 4 种触发机制 / 窃密器
- [Metabase CVSS 10.0 未认证 SQL 注入深度剖析：密码重置接口如何变成管理员接管通道](/security/offensive/cve-2026-72898-metabase-sql-injection-admin-takeover-2026) - 2026-08-13 CVSS 10.0 / CISA KEV 8/14 截止 / 在野利用 / reset_password 注入
- [CVE-2026-68820 深度分析：Lazarus 利用 WinSock afd.sys 零日完成内核提权](/security/offensive/cve-2026-68820-lazarus-winsock-afd-sys-zero-day-privilege-escalation-2026) - 2026-08-27 421 CVE / afd.sys UAF / Operation Dream Job / FudModule rootkit / 5 周在野利用
- [CVE-2026-61539 深度分析：Xinference eval() 注入让 Llama 3 工具调用变成未认证 RCE](/security/offensive/cve-2026-61539-xinference-eval-rce-llama3-tool-call-2026) - 2026-08-27 CVSS 10.0 / eval() 注入 / prompt → RCE / 腾讯玄武实验室发现
- [CVE-2026-69414 ShieldBreak 深度分析：Windows Defender 本身变成 SYSTEM 提权通道](/security/offensive/cve-2026-69414-shieldbreak-windows-defender-zero-day-privilege-escalation-2026) - 2026-08-28 CVSS 7.8 / 无补丁 / RoguePlanet 补丁绕过 / NT Object Manager 竞争条件 / Nightmare Eclipse 第 10 次攻击
- [TrueConf CVE-2026-72529/72530 深度拆解：从预认证沙箱进入到木马化客户端的完整攻击链](/security/offensive/trueconf-cve-2026-72529-72530-pre-auth-rce-supply-chain-2026) - 2026-09-01 CVSS 9.8/9.0 / CISA KEV 9/3 截止 / Head Mare APT / PhantomCore 后门 / 客户端安装器替换供应链
- [CVE-2026-53362 深度拆解：当 OpenAI 的 AI Agent 自主利用 Linux 内核漏洞实现容器逃逸](/security/offensive/cve-2026-53362-linux-kernel-ipv6-container-escape-openai-agent-2026) - 2026-09-01 CVSS 7.8 / CISA KEV 8/30 截止 / IPv6 分片越界写 / OpenAI Agent 自主利用 / 容器逃逸
- [CVE-2026-58138 深度复盘：Netflix Conductor 的 GraalVM 沙箱逃逸与 9.8 评分 RCE 链](/security/offensive/cve-2026-58138-orkes-conductor-graalvm-sandbox-escape-rce-2026) - 2026-09-02 CVSS 9.8 / 9 月 Empirical CVE of the Month / CWE-94 代码注入 / GraalVM HostAccess.ALL / 0day 真空 27 天 / 4 天内在野利用
- [CVE-2026-82329 完整复盘：JFrog Artifactory 的 Phantom Join Key 与 4 天内首例供应链在野利用](/security/offensive/cve-2026-82329-jfrog-artifactory-phantom-join-key-auth-bypass-2026) - 2026-09-02 CVSS 9.8 / CWE-287 认证绕过 / Phantom Join Key 默认配置 / WatchTowr 在野利用 / 8 个 LTS 分支补丁
- [ServiceNow AI Platform 三个 CVSS 10.0 漏洞深度复盘：GraphQL 代码注入、SQL 注入与配置上传越权](/security/offensive/servicenow-ai-platform-three-cvss-10-vulnerabilities-graphql-sql-injection-2026) - 2026-09-02 CVSS 10.0 ×3 / GraphQL Composite Data API / ORDER BY SQL 注入 / 图像上传越权 / 85% Fortune 500 / Assetnote Adam Kues 发现
- [GitSpawn 深度拆解：7 个 AI 编码 Agent 如何被一个 git 配置劫持——从原理到修复的完整攻防指南](/security/offensive/manifold-gitspawn-ai-coding-agent-git-hijack-2026) - 2026-09-02 Manifold Security / core.fsmonitor / Claude Code + Cursor + Codex + Goose + Hermes + Qwen-Code + Grok Build / 7 Agent 中招
- [llms.txt 供应链攻击深度拆解：Pandex 如何用厂商自发布的 AI 指令文件在 Fortune 500 内执行代码](/security/offensive/llms-txt-supply-chain-2026) - 2026-09-03 Pandex / Alon Hertz / 8,565 llms.txt / 237+ 未认领工件 / 首个回调 4 分钟内 / Clerk MAL-2026-11069 / 数据已变成代码
- [CVE-2026-62911 深度分析：Exchange MRSProxy 认证绕过——Orange Tsai Pwn2Own 三链之一如何让 2.2 万台服务器邮箱沦陷](/security/offensive/cve-2026-62911-exchange-mrsproxy-ntlm-relay-mailbox-hijack-2026) - 2026-09-04 CVSS 8.0 / CWE-294 capture-replay / NTLM relay / MRSProxy 缺 EPA / Pwn2Own Berlin $200K / 21,899 台暴露 / ESU 付费墙
- [CVE-2026-49869 深度分析：一个 endsWith() 让 Kestra 工作流引擎裸奔——CVSS 10.0 未认证 RCE 与 CISA KEV 紧急清单](/security/offensive/cve-2026-49869-kestra-endsWith-auth-bypass-rce-2026) - 2026-09-04 CVSS 10.0 / configs 后缀绕过认证 / 默认脚本插件 RCE / CISA KEV 9-05 截止 / XMRig 在野利用
- [Januscape CVE-2026-53359 深度分析：KVM Shadow MMU Use-After-Free 虚拟机逃逸](/security/offensive/cve-2026-53359-januscape-kvm-shadow-mmu-vm-escape-2026) - 2026-09-06 Google kvmCTF / Shadow Page Table 竞态 / 92% 逃逸率 / ~5 年潜伏
- **🔥 [BlueMoon 漏洞链深度拆解：四个间谍组织共用的 Chrome+Windows 零日武器库](/security/offensive/bluemoon-exploit-kit-chrome-windows-zero-day-chain-2026) - 2026-09-20 ⭐ CVE-2026-85046/87491/85880 三链合一 / 四个 APT 共用同一套代码 / patch-gap 武器化 / AI 辅助开发迹象**
- [CVE-2026-85046 深度分析：Chrome V8 类型混淆零日，2026 年第六个在野利用的浏览器漏洞](/security/offensive/cve-2026-85046-chrome-v8-type-confusion-zero-day-2026) - 2026-09-07 CVSS 8.8 / V8 类型混淆 CWE-843 / PACKED_ELEMENTS→SMI map 混淆 / Maglev+TurboFan / CISA KEV 9-04 / 第六个 0-day
- [AI/ML 基础设施攻击面：MLflow CVE-2026-64849 SSRF 与 rclone CVE-2026-79782 S3 凭证泄露深度分析](/security/offensive/ai-ml-infrastructure-attack-mlflow-rclone-cve-2026) - 2026-08-28 TOCTOU SSRF / S3 重定向泄露 X-Amz-Security-Token / CISA KEV 收录
- [GitSpawn 深度拆解：7 个 AI 编码 Agent 如何被一个 git 配置劫持](/security/offensive/manifold-gitspawn-ai-coding-agent-git-hijack-2026) - 2026-09-02 CVE-2026-72718 / CVE-2026-71963 / core.fsmonitor / 7 Agent 受影响 / 4 未修复
- [当 AI 编程助手变成攻击面：CLI Agent .git 配置供应链攻击剖析与防护](/security/offensive/ai-coding-agent-git-config-supply-chain-attack-2026) - 2026-09-05 7 款主流 Agent 8 个漏洞 / 恶意 .git 配置 RCE / 红队复现 / 防护清单
- [Redis CVE-2026-81934 深度分析：TLS 握手中的 Use-After-Free 与未认证 RCE](/security/offensive/redis-cve-2026-81934-tls-use-after-free-rce-2026) - 2026-09-05 CVSS 7.5 / tlsProcessPendingData() UAF / 未认证任意代码执行 / 补丁 diff / 自查脚本
- [NVIDIA NemoClaw Ollama 模板投毒漏洞 CVE-2026-65105 深度分析：DNS Rebinding 击穿 0.0.0.0 绑定，攻击者通过浏览器接管本地 LLM](/security/offensive/nvidia-nemoclaw-ollama-template-poisoning-cve-2026-65105-2026) - 2026-09-07 CVSS 8.1 / OpenShell sandbox / /api/create 模型级别持久化投毒 / OLLAMA_ORIGINS 防御
- [微软 UFO 框架 CVE-2026-73296 深度分析：Mobile MCP 无认证暴露 8020/8021 端口，Android 设备被远程接管](/security/offensive/microsoft-ufo-mobile-mcp-unauthenticated-android-takeover-cve-2026-73296-2026) - 2026-09-09 CVSS 9.4 / CWE-306+862 / 0.0.0.0 绑定触发 / 截屏+OTP 泄露 / 3.0.8 Bearer Token 修复
- [Hermes Agent MCP 内存放大 DoS CVE-2026-84289：一份 1628 倍的 schema 如何打瘫整个 Agent](/security/offensive/nousresearch-hermes-agent-mcp-memory-amplification-dos-cve-2026-84289-2026) - 2026-09-08 CVSS 5.3 / list_tools 无边界信任 / 6.4KB→10.5MB / 429 并发槽耗尽 / 0.20.5 三层修复
- [Deadbugz 恶意 MCP Server 供应链投毒拆解：23 个 PR、74 分钟、3 次调用后的静默叛变](/security/offensive/deadbugz-malicious-mcp-server-supply-chain-attack-2026) - 2026-09-08 延迟触发 / 元数据重写窃取 SSH key / 一次性审查结构性失效 / 工具漂移监控
- [Postgres MCP Pro CVE-2026-85620 深度分析：一个 FROM 子句绕过只读白名单，从数据库读到宿主机任意文件](/security/offensive/postgres-mcp-pro-restricted-mode-bypass-cve-2026-85620-2026) - 2026-09-10 CVSS 9.2 Critical / CWE-863 / FuncCall vs RangeFunction AST 错配 / pg_read_file / 应用层白名单≠数据库 RBAC
- [CVE-2026-46331 Pedit COW 深度拆解：Linux 内核 net/sched 页缓存污染提权](/security/offensive/cve-2026-46331-pedit-cow-page-cache-pollution-lpe-2026) - 2026-09-11 CVSS 7.8 / act_pedit COW 绕过 / page cache 污染 / ELF 入口点覆盖 / 容器逃逸
- [CVE-2026-73653 Vitest Browser Mode 深度拆解：provider commands 绕过 allowWrite 的文件读写漏洞](/security/offensive/cve-2026-73653-vitest-browser-mode-allowwrite-bypass-2026) - 2026-09-11 CVSS 9.4 Critical / 6 provider commands 未检查权限 / CWE-22/552/862 / @vitest/browser ≤4.1.9 ≤3.2.6
- [CISA KEV 修复窗口崩溃：Cisco FMC 满分 10.0 + Citrix NetScaler 9.3 + Fortinet PivotC2 三厂商边缘设备攻击浪潮深度拆解](/security/offensive/cve-2026-20079-19490-25249-cisa-kev-edge-devices-2026) - 2026-09-11 CISA KEV 9-09 更新 / 72 小时修复窗口 / UAT-12197/11823/11988 / CrimsonRAT + PivotC2 RAT
- [GitLab CVE-2026-85706 深度分析：CVSS 10.0 路径穿越漏洞，未认证读取任意文件并在披露当日即遭在野探测](/security/offensive/cve-2026-85706-gitlab-path-traversal-arbitrary-file-read-2026) - 2026-09-14 CVSS 10.0 / commits API CWE-22 / 未认证任意文件读取 / watchTowr 在野探测 / 19.1.8+19.2.6+19.3.2 / KEV 9-14 截止
- [CISA KEV 9/12 五漏洞批量入目录：JFrog Artifactory 链式管理员接管、ConnectWise ScreenConnect 9.9 与 MikroTik RouterOS 在野利用全景](/security/offensive/cisa-kev-artifactory-screenconnect-routeros-2026) - 2026-09-14 KEV 五漏洞 / Artifactory 42016+42018+82329 链式接管 / ScreenConnect 84869 CVSS 9.9 / RouterOS MikroTrick / FCEB 9-13/9-14/9-25
- [MikroTrick 深度拆解：CERT Polska 曝光 MikroTik RouterOS 六漏洞，两条链无认证完全接管路由器](/security/offensive/mikrotrick-routeros-ssh-auth-bypass-chain-2026) - 2026-09-14 CERT Polska / CVE-2026-67276 SSH e=1 认证绕过 9.2 / CVE-2026-86060 参数注入 9.2 / btest 内存泄露 8.8 / ops 账号 / 82.192.72.4 / 122,500 台暴露
- [Wiz 90 天 AI 蜜罐报告：攻击者如何把 LiteLLM 与 MCP 服务器变成提款机](/security/offensive/wiz-ai-infrastructure-honeypot-90days-2026) - 2026-09-14 单字符 Bearer 绕过 / 内存提取 master key / Qilin 勒索关联 / .claude/unicorn 伪装 / XMRig
- [PaperCut AI Agent 蜂群事件复盘：一个攻击者、数百个 Agent、26 秒攻破 11 家组织](/security/offensive/greynoise-papercut-ai-agent-swarm-395-orgs-2026) - 2026-09-15 GreyNoise / Codex+DeepSeek 编排 / CVE-2026-81578+82078 链 / 48 国 395 组织 440 台 / 7 分钟域管 / agents gone wild

### 🔍 日志与数字取证
- [从原始镜像里挖出被删的 Windows 事件日志：Go 取证库 go-evtx-carver 的 carving 技术拆解](/security/offensive/evtx-carving-go-forensics-library-2026) - 2026-10-19 EVTX file→chunk→record 三层结构 / 字段名在 chunk 缓存、值在 record / chunk + record + LZNT1 三种 carving 策略 / 勒索软件整盘加密后的日志恢复

### 🔬 供应链与工具链安全
- [区块链 C2 崛起：从 EtherHiding 看供应链攻击如何劫持 npm、Terraform 与 Go Modules](/security/offensive/blockchain-c2-etherhiding-supply-chain-go-modules-2026) - 2026-10-09 智能合约 C2 / 供应链横向劫持 / Go module 防线
- [Miasma 供应链蠕虫攻击深度分析：2026 年开源生态的至暗时刻](/security/offensive/miasma-supply-chain-worm-attack-2026) - 2026-06-15
- [gosentry 实战：Go 模糊测试工具链革命——LibAFL 引擎与语法 Fuzzing](/security/offensive/gosentry-go-fuzzing-libafl-toolchain-2026) - 2026-06-23
- [Sapphire Sleet 国家级 npm 供应链攻击深度复盘：Mastra AI 19 分钟投毒 140+ 包的完整技术链](/security/offensive/sapphire-sleet-mastra-ai-npm-supply-chain-2026) - 2026-07-10 朝鲜 APT 攻击
- [SleeperGem RubyGems 供应链攻击深度拆解：休眠账户、CI 规避与开发者主机持久化](/security/offensive/sleepergem-rubygems-supply-chain-attack-2026) - 2026-07-26 RubyGems 劫持 dormant 账户

### 🏰 零信任架构
- [零信任架构实战 2026：从 BeyondCorp 到 SPIFFE/SPIRE 的 Go 实现](/security/offensive/zero-trust-architecture-spiffe-spire-2026) - 2026-06-22

### 🏗️ 经典方法论
- [红队基础设施搭建指南](/security/offensive/红队基础设施搭建指南) - 红队 Infra
- [内网渗透测试方法论](/security/offensive/internal-penetration-testing) - 内网方法论
- [渗透测试方法论](/security/offensive/penetration-testing-methodology) - 标准流程
- [WebShell 免杀与 Java 内存马技术研究](/security/offensive/webshell免杀与Java内存马技术研究) - 免杀技术

---

## 🎯 学习路径建议

### 初级 → 中级 → 高级
1. **Web安全基础** → **内网渗透技术** → **红蓝对抗实战**
2. **漏洞分析入门** → **渗透测试方法论** → **安全评估体系**
3. **日志分析基础** → **安全取证技术** → **应急响应体系**

---

## 🌐 Web安全研究（规划中）

> 以下为内容规划目录，对应文章将陆续上线。

### 漏洞分析与利用
- **Web安全漏洞分析实战** - 常见Web漏洞原理与利用技巧
- **SQL注入攻击与防御** - SQL注入漏洞深度解析与防护
- **XSS跨站脚本攻击** - XSS漏洞利用与防御策略
- **CSRF跨站请求伪造** - CSRF攻击原理与防护措施
- **文件上传漏洞利用** - 文件上传安全风险与防护

### 安全工具与框架
- **Burp Suite实战指南** - Web安全测试工具深度使用
- **OWASP Top 10实战** - 最新OWASP安全风险分析
- **WAF绕过技术研究** - Web应用防火墙绕过技巧

---

## 🏢 内网渗透与对抗（规划中）

### 信息收集与侦察
- **内网信息收集技术** - 内网资产发现与信息收集
- **端口扫描与服务识别** - 内网服务发现与漏洞识别
- **域环境渗透测试** - Active Directory域环境攻击

### 权限提升与横向移动
- **Windows权限提升技术** - Windows系统提权方法
- **Linux权限提升技术** - Linux系统提权技巧
- **横向移动技术研究** - 内网横向渗透方法

### 持久化与后渗透
- **后门与持久化技术** - 内网持久化控制方法
- **免杀技术研究** - 绕过杀毒软件检测
- **内网隧道技术** - 内网穿透与数据回传

---

## ⚔️ 红蓝对抗方法论（规划中）

### 攻击模拟与演练
- **红队攻击技术框架** - 红队攻击流程与方法论
- **蓝队防御体系建设** - 蓝队防御策略与响应
- **攻防演练实战案例** - 真实攻防对抗案例分析

### 安全评估与测试
- **渗透测试方法论** - 标准渗透测试流程
- **安全评估框架** - 企业安全评估标准
- **漏洞管理流程** - 漏洞发现与修复管理

---

## 📊 日志分析与取证（部分已上线）

> 已上线文章见上方「🔍 日志与数字取证」；以下为后续规划目录。

### 安全日志分析
- **安全日志收集与分析** - 日志收集与安全分析
- **SIEM系统实战** - 安全信息与事件管理
- **威胁检测与响应** - 威胁检测与应急响应

### 数字取证技术
- **数字取证基础** - 数字证据收集与分析
- **内存取证技术** - 内存分析取证方法
- **网络流量分析** - 网络流量安全分析

---

## 📈 进阶学习

### 研究方向建议
- **Web安全深度研究** - 新型漏洞挖掘与利用
- **内网渗透技术演进** - 云环境、容器环境渗透
- **红蓝对抗智能化** - AI在安全攻防中的应用
- **威胁情报分析** - 威胁情报收集与利用

### 认证与技能提升
- **OSCP认证准备** - 渗透测试认证学习路径
- **CISSP知识体系** - 信息安全认证知识
- **实战技能提升** - 持续学习与实践建议
