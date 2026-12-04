---
title: "RxJS 实战手册 - 目录与指南"
date: 2025-03-09 00:00:00
author: PFinal南丞
description: "RxJS 实战手册目录，从 Observable、Observer、Subscription 等核心概念讲起，系统梳理创建、转换、过滤、组合、错误处理等常用操作符，搭配弹珠图、TypeScript 实战案例与 HTTP 请求、状态管理等真实场景，帮助前端开发者循序渐进掌握响应式编程。"
keywords:
  - RxJS
  - 响应式编程
  - Observable
  - 操作符
  - TypeScript
  - 前端开发
recommend: 后端工程
tags:
  - rxjs
  - dev
---
# RxJS 实战手册

欢迎来到 RxJS 实战手册！

本手册旨在帮助前端开发者快速入门并精通 RxJS，内容涵盖从基础概念到高级应用的方方面面。

## 目录

### 核心概念
- [Observable（可观察对象）](/dev/backend/rxjs/core-concepts/observables)
- [Observer（观察者）](/dev/backend/rxjs/core-concepts/observers)
- [Subscription（订阅）](/dev/backend/rxjs/core-concepts/subscriptions)
- [Subject（主体）](/dev/backend/rxjs/core-concepts/subjects)
- [Operators（操作符）](/dev/backend/rxjs/core-concepts/operators)

### 操作符
- [of - 创建 Observable](/dev/backend/rxjs/operators/of)
- [from - 从集合创建](/dev/backend/rxjs/operators/from)
- [map - 转换数据](/dev/backend/rxjs/operators/map)
- [filter - 过滤数据](/dev/backend/rxjs/operators/filter)
- [tap - 副作用处理](/dev/backend/rxjs/operators/tap)
- [combineLatest - 组合最新值](/dev/backend/rxjs/operators/combineLatest)
- [forkJoin - 并行等待](/dev/backend/rxjs/operators/forkJoin)
- [merge - 合并流](/dev/backend/rxjs/operators/merge)
- [concat - 串联流](/dev/backend/rxjs/operators/concat)
- [mergeMap - 扁平化映射](/dev/backend/rxjs/operators/mergeMap)
- [switchMap - 切换映射](/dev/backend/rxjs/operators/switchMap)
- [concatMap - 串联映射](/dev/backend/rxjs/operators/concatMap)
- [exhaustMap - 耗尽映射](/dev/backend/rxjs/operators/exhaustMap)
- [zip - 配对组合](/dev/backend/rxjs/operators/zip)

### 实战案例
- [Type-Ahead 搜索](/dev/backend/rxjs/real-world-examples/type-ahead-search)
- [拖放实现](/dev/backend/rxjs/real-world-examples/drag-and-drop)
- [HTTP 请求处理](/dev/backend/rxjs/real-world-examples/handling-http-requests)
- [状态管理](/dev/backend/rxjs/real-world-examples/state-management)

### 高级主题
- [调度器 Schedulers](/dev/backend/rxjs/advanced-topics/schedulers)
- [自定义操作符](/dev/backend/rxjs/advanced-topics/custom-operators)
- [测试](/dev/backend/rxjs/advanced-topics/testing)

### 性能优化
- [shareReplay 优化性能](/dev/backend/rxjs/performance/shareReplay)
