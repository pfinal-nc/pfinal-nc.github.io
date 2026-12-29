---
title: 云原生与 DevOps 专栏
description: 容器化、可观测性、服务网格、CI/CD、WASM 替代容器等云原生与 DevOps 实践，覆盖 Docker/eBPF/WASM 等前沿技术。
date: 2026-06-13 08:00:00
category: DevOps系列
tags: [devops, cloud-native, docker, wasm, ebpf, observability, 系列]
cover: /images/covers/devops.svg
recommend: DevOps
keywords:
  - DevOps
  - 技术博客
  - 开发
---
# 云原生与 DevOps 专栏

聚焦 2026 年云原生与 DevOps 实战：**容器化、CI/CD、可观测性、WASM 替代方案、eBPF 零侵入监控**。本系列按"构建 → 部署 → 监控 → 演进"组织，覆盖从 Docker 入门到前沿 WASM 替代容器的完整技术栈。

---

## 📦 容器化与编排

| # | 主题 | 文章 | 日期 |
|---|------|------|------|
| 1 | 🐳 Docker 最佳实践 | [Docker 最佳实践：从镜像优化到生产部署](/devops/docker-best-practices) | — |
| 2 | ☸️ K8s 1.36 | [Kubernetes v1.36 Haru 深度实战：70 项增强全解读](/devops/kubernetes-v1-36-haru-deep-dive-2026) | 2026-06-16 |
| 3 | 🎤 KubeCon 2026 | [KubeCon Europe 2026 深度复盘：82% 采用率 vs 7% AI 部署率](/devops/kubecon-europe-2026-ai-execution-gap-cloud-native-deep-dive) | 2026-07-03 |
| 4 | 🤖 Docker AI Governance | [Docker AI Governance 实战：让 AI Agent 在沙箱里自由探索](/devops/docker-ai-governance-agent-isolation-2026) | 2026-07-20 |
| 5 | ⚡ Rust 异步运行时 | [Rust 异步运行时七年战争：从 Tokio 垄断到 io_uring 破局](/devops/rust-async-runtime-tokio-vs-io-uring-seven-year-war-2026) | 2026-07-24 |
| 6 | 🤖 Agent 编排 | [从容器编排到智能体编排：Kagent CRD 让 Agent 成为云原生一等公民](/devops/container-to-agent-orchestration-kagent-crd-go-2026) | 2026-07-31 |
| 7 | ☸️ K8s 1.37 预览 | [Kubernetes 1.37 深度预览：HPA 原生缩零、IPVS 退场倒计时、DRA 设备污点毕业](/devops/kubernetes-1-37-deep-preview-hpa-scale-to-zero-ipvs-deprecation-dra-2026) | 2026-08-04 |
| 8 | ☸️ K8s 1.37 GA | [Kubernetes 1.37 正式发布：静态 Pod 禁引 Secret、SELinuxMount 默认开启、IPVS 退场](/devops/kubernetes-1-37-release-highlights-2026) | 2026-08-26 |
| 9 | 🐛 ChainDrop npm 蠕虫 | [ChainDrop npm 蠕虫复盘：keyv 投毒、20 亿月下载量沦陷，而所有「供应链安全」控件都失灵了](/devops/chaindrop-npm-supply-chain-worm-2026) | 2026-08-28 |
| 10 | 🧪 Agent Sandbox | [Kubernetes Agent Sandbox 深度实战：用 Sandbox CRD 给 AI Agent 造一个「轻量单容器虚拟机」](/devops/kubernetes-agent-sandbox-crd-2026) | 2026-09-10 |
| 11 | 📐 KYAML 配置方言 | [KYAML 实战：Kubernetes 终于受不了 YAML 了，KEP-5295 新配置方言全解析](/devops/kyaml-kubernetes-yaml-dialect-kep-5295-2026) | 2026-09-14 |
| 12 | ☸️ K8s 1.38 升级自检 | [Kubernetes v1.38 升级前自检：5 项破坏性变更与 Go 扫描](/devops/kubernetes-v1-38-breaking-changes-preflight-go-scanner-2026) | 2026-11-28 |
| 13 | ⛵ Helm 4 迁移 | [Helm 3 进入 EOL 倒计时：Helm 4 迁移清单与 Go 体检器实测](/devops/helm-4-migration-v3-eol-checklist-go-preflight-2026) | 2026-12-02 |
| 14 | 🧩 Kueue 容量准入 | [Kueue × Karpenter CapacityBuffer：容量感知准入与 Go 预检器](/devops/kueue-capacitybuffer-karpenter-capacity-aware-admission-go-preflight-2026) | 2026-12-10 |
| 15 | ☸️ K8s 1.38 资源账本 | [K8s 1.38 Pod 级资源 GA：swap 变化与 resize 实战](/devops/kubernetes-1-38-pod-level-resources-swap-inplace-resize-go-audit-2026) | 2026-12-18 |
| 16 | 🧮 K8s 1.38 单 Pod PID 上限 | [K8s 1.38 limits.pids 实战：单 Pod PID 上限怎么落到 pids.max](/devops/kubernetes-1-38-per-pod-pid-limits-cgroup-v2-go-preflight-2026) | 2026-12-26 |
| 17 | 🐳 containerd 并行拉层 DoS | [containerd CVE-2026-154490：并行拉层 OOM 打死 daemon](/devops/containerd-cve-2026-154490-parallel-layer-fetch-content-length-oom-go-repro-2026) | 2026-12-30 |

## 🔍 可观测性

| # | 主题 | 文章 | 日期 |
|---|------|------|------|
| 1 | 🔬 eBPF 零侵入监控 | [eBPF + Go：云原生可观测性零侵入监控实战](/devops/ebpf-go-observability) | 2026-06-08 |
| 2 | 📡 OTel Go 1.32 | [OpenTelemetry Go SDK 1.32 实战：eBPF 自动注入 + Metric 限制](/devops/otel-go-sdk-1-32-ebpf-injection-2026) | 2026-06-20 |
| 3 | 🏆 OTel CNCF 毕业 | [OpenTelemetry CNCF 毕业 90 天替代 vendor 老栈完整指南](/devops/opentelemetry-cncf-graduation-replace-vendor-stack-2026) | 2026-07-17 |

## 🌐 WASM 替代容器

| # | 主题 | 文章 | 日期 |
|---|------|------|------|
| 1 | ⚡ WASM 服务端 | [WASM 2026 服务端实战：WASI Preview 2、Component Model 与容器替代方案](/devops/wasm-2026-server-side-wasi-component-model) | 2026-06-12 |
| 2 | 🌀 K8s WASM | [Kubernetes WASM 运行时实战：SpinKube 集成与生产部署](/devops/kubernetes-wasm-runtime-spinkube-2026) | 2026-06-26 |

## 💰 FinOps 云成本

| # | 主题 | 文章 | 日期 |
|---|------|------|------|
| 1 | 💸 Go FinOps | [FinOps 2026 实战：Go 驱动的云成本优化与 OpenCost 集成](/devops/finops-2026-go-cloud-cost-optimization) | 2026-06-24 |

## 🏗️ 平台工程与网络

| # | 主题 | 文章 | 日期 |
|---|------|------|------|
| 1 | 🧩 Platform Engineering | [Platform Engineering 2026：用 Backstage 构建内部开发者平台](/devops/platform-engineering-backstage-idp-2026) | 2026-06-14 |
| 2 | 🔗 Tailscale 自建 | [Tailscale 自建 DERP 中继服务器实战：延迟 250ms→20ms](/devops/tailscale-selfhost-derp-server-2026) | 2026-06-23 |
| 3 | 🦀 Topcoat 全栈框架 | [Topcoat 深度解析：Tokio 团队的 Rust 全栈响应式 Web 框架，服务端渲染 + 无 WASM 响应式](/devops/topcoat-rust-fullstack-reactive-web-framework-2026) | 2026-07-28 |
| 4 | 🌐 kube-proxy IPVS 退场 | [kube-proxy IPVS 后端 1.40 移除：迁移 nftables 实战清单](/devops/kube-proxy-ipvs-backend-removal-nftables-migration-2026) | 2026-11-20 |
| 5 | 🧪 Terraform 预演 | [Terraform plan 全绿 apply 炸：AWS Emulator 本地预演实测](/devops/terraform-plan-apply-gap-aws-emulator-local-mock-go-2026) | 2026-11-24 |
| 6 | ☁️ ELB for Envoy GA | [AWS ELB for Envoy GA：bootstrap 白名单与 Go 预检器](/devops/aws-elb-for-envoy-ga-bootstrap-whitelist-go-preflight-2026) | 2026-12-14 |

---

## 🔐 CI/CD 供应链安全

| # | 主题 | 文章 | 日期 |
|---|---|---|---|
| 1 | 🕵️ Gheist Actions 日志外泄 | [Gheist 复盘：GitHub Actions 日志变外泄通道，CI 凭证加固实战](/devops/gheist-github-actions-log-exfiltration-ci-hardening-2026) | 2026-11-16 |
| 2 | 🚢 Argo CD 3.6 升级 | [Argo CD 3.6 升级实战：服务端 diff 默认化与 OTLP 静默失效排查](/devops/argocd-3-6-server-side-diff-otlp-migration-go-preflight-2026) | 2026-12-06 |

---

## 📊 系列文章统计

- **容器化与编排**：17 篇（Docker + K8s 1.36 + KubeCon 2026 + Docker AI Governance + Rust 异步运行时 + Kagent Agent 编排 + K8s 1.37 预览 + K8s 1.37 GA + ChainDrop npm 蠕虫 + Agent Sandbox + KYAML + K8s 1.38 升级自检 + Helm 4 迁移 + Kueue 容量准入 + K8s 1.38 Pod 级资源 GA + K8s 1.38 单 Pod PID 上限 + containerd 并行拉层 CVE 复现）
- **可观测性**：3 篇（eBPF + OTel Go 1.32 + OTel CNCF 毕业）
- **WASM 演进**：2 篇（服务端 WASI + K8s SpinKube 集成）
- **FinOps 云成本**：1 篇（Go + OpenCost）
- **平台工程与网络**：6 篇（Backstage IDP + Tailscale DERP + Topcoat Rust 全栈框架 + kube-proxy IPVS 退场迁移 + Terraform 预演与 AWS Emulator + AWS ELB for Envoy）
- **CI/CD 供应链安全**：2 篇（Gheist Actions 日志外泄 + Argo CD 3.6 服务端 diff 与 OTLP 迁移）
- **累计 29 篇**，更新频率：每周 1-2 篇

---

## 🎯 下一步计划

- ✅ K8s 1.36 Haru 深度解读（已完成）
- ✅ Platform Engineering IDP 实战（已完成）
- ✅ Tailscale 自建 DERP（已完成）
- ✅ K8s WASM SpinKube 集成（已完成）
- ✅ FinOps 2026 Go 实战（已完成）
- ✅ KubeCon Europe 2026 深度复盘（已完成）
- 🔜 **GitOps：ArgoCD vs Flux 对比**
