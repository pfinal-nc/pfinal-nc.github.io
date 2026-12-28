---
title: "Go 1.27.5 后量子改造实测：TLS 混合 KEM 的 CPU 账与 sumdb 双签名"
date: "2026-12-29 07:00:00"
author: PFinal南丞
tags:
  - golang
  - post-quantum
  - tls
  - cryptography
  - supply-chain
description: "Go 1.26.12/1.27.5/1.28 把 TLS 1.3 客户端默认 key share 改成 X25519MLKEM768 + P-384，sumdb 加挂 ML-DSA-44 双签名。新旧工具链各跑 300 次握手：ClientHello 涨 59B、握手成本涨 43%，还有单钥验签假通过的坑。"
keywords:
  - Go 1.27.5
  - 后量子密码学
  - X25519MLKEM768
  - ML-KEM-768
  - ML-DSA-44
  - Go Checksum Database
  - TLS 1.3 key share
  - GODEBUG
  - tlsdemote256ecc
  - 供应链安全
---

## 一、12 月的两件事，把 Go 的默认行为改了

12 月 2 日，NSA 发了一份公告，要求「立即」向后量子密码迁移。理由是前沿 AI 公司披露的一些密码学进展。公告原文我没法逐字引用（PDF 在 media.defense.gov 上，能下但读起来费劲），但结论很直白：现在开始迁移，不是等标准，是等不起。

12 月 17 日，Go 官方博客交作业：[Go, 256-bit ECC, and Post-Quantum Cryptography](https://go.dev/blog/go-256ecc-pqc)。两位作者，Filippo Valsorda（Geomys）和 Neal Patel（Google）。

这篇博客值得单独写一篇，因为它不是「建议你用 ML-KEM」，而是**改了你二进制里的默认行为**，而且改在三个地方：

| 位置 | 改了什么 | 生效版本 |
|---|---|---|
| Go Checksum Database | 透明日志同时带 Ed25519 与 ML-DSA-44 签名，`cmd/go` 两条都要验 | 1.26.12 / 1.27.5 / 1.28 |
| `crypto/tls` 客户端 | TLS 1.3 只发 `X25519MLKEM768` 与 P-384 两种 key share | 同上 |
| 曲线偏好 | P-384 / P-521 优先于 X25519 / P-256 | 同上 |

我 12 月 11 日写过同一个版本的 [Go 1.27.5 JSON 内存放大那次安全更新](/dev/backend/golang/go-1-27-5-cve-2026-97050-json-memory-amplification-triage-2026)，标题里也有「1.27.5」。那篇讲的是一个能 95 倍放大内存的解码 bug，属于修洞；这篇讲的是同一个版本里另一件更长线的事——**默认行为变了，而且是有成本的**。

成本到底多少？官方给的是客户端 CPU：连 PQ 服务端多 26%–33%，连其他 TLS 1.3 服务端多 110%–147%，连 TLS 1.2 服务端多 129%–175%。我在 M 系列的 Mac 上重跑了这个实验，数字对不上但趋势一致，下面把方法、代码和结果都摊开。

## 二、先把「代价」拆开：一个 key share 就是 1.2KB

要理解后面所有数字，先要知道这几个算法在字节层面长什么样。我用 Go 1.27.5 的 `crypto/mlkem` 和 `crypto/mldsa` 直接量：

```go
dk, _ := mlkem.GenerateKey768()
ek := dk.EncapsulationKey()
sk, ct := ek.Encapsulate()
back, _ := dk.Decapsulate(ct)
fmt.Println(len(ek.Bytes()), len(ct), len(sk), string(back) == string(sk))

params := mldsa.MLDSA44()
fmt.Println(params.PublicKeySize(), params.SignatureSize())
```

| 算法 | 公钥 / 封装密钥 | 密文 / 签名 | 备注 |
|---|---|---|---|
| ML-KEM-768 | 1184 B | 密文 1088 B | 共享密钥 32 B |
| ML-KEM-768 私钥 | 64 B（seed 形态） | — | **不是 2400B 的展开形态** |
| ML-DSA-44 | 1312 B | 2420 B | FIPS 204 最低档 |
| ML-DSA-65 | 1952 B | 3309 B | — |
| ML-DSA-87 | 2592 B | 4627 B | — |
| X25519 | 32 B | 32 B | 对比基线 |
| Ed25519 | 32 B | 64 B | 对比基线 |

两点值得单独说。

第一，**ML-KEM 的密文 1088B、封装密钥 1184B**，这就是 TLS 1.3 握手里那个 `X25519MLKEM768` key share 的来源：客户端要提前把 1184B 公钥塞进 ClientHello，服务端回 1088B 密文。一个来回就是 2.3KB 的量级，跟你用不用得上没关系——TLS 1.3 的设计就是「先发 key share，再问服务端支持什么」。

第二，**`dk.Bytes()` 只有 64 字节**。我一开始以为拿错了，翻文档才确认 Go 存的是 seed 形态，靠 seed 重新展开。如果你要把 ML-KEM 私钥落盘、塞配置中心、放进 KMS，别按「2400 字节」去估容量，也别自己拼展开态，直接用 `NewDecapsulationKey768(seed)` 重建。

签名那一侧的体积更吓人：ML-DSA-44 一次签名 2420B，是 Ed25519 的 37 倍。这意味着 ML-DSA 不能无脑替换所有签名场景——JWT、短的握手票据、几 KB 的小报文，签名一挂上去负载结构就变了。私有 CA 的证书链、sumdb 的透明日志这种「一次验签、长期受益」的场景才合适。

## 三、可运行实验：五个客户端配置 × 四类服务端

要量握手成本，不能只看 `time.Now()` 包一次 `Handshake` 就完事，因为你还得知道**协商成了什么**、**发了多少字节**。我写了个小程序，用一层 `countingConn` 把首次写（ClientHello）和总下行都记下来：

```go
type countingConn struct {
	net.Conn
	w, r, firstW int64
	writeEC     int
}

func (c *countingConn) Write(b []byte) (int, error) {
	n, err := c.Conn.Write(b)
	c.w += int64(n)
	if c.writeEC == 0 {
		c.firstW = int64(n) // TLS 1.3 客户端首飞就是完整 ClientHello
	}
	c.writeEC++
	return n, err
}
```

服务端分四种：默认（PQ-capable，支持 X25519MLKEM768）、只给 X25519、只给 P-384、锁死 TLS 1.2。客户端分五种：默认、`GODEBUG=tlsdemote256ecc=0`（恢复旧行为）、`tlskex=pq`（强制 PQ）、`tlskex=no256ecc`（关掉独立的 X25519/P-256）、以及代码里显式 `CurvePreferences: []tls.CurveID{tls.X25519}`。

跑法很土，一个 shell 循环，每个组合 300 次：

```bash
for s in pq x255 p384 tls12; do
  ./pqmeasure -server $s -client default -n 300
  GODEBUG=tlsdemote256ecc=0 ./pqmeasure -server $s -client default -n 300
  GODEBUG=tlskex=pq         ./pqmeasure -server $s -client default -n 300
  GODEBUG=tlskex=no256ecc   ./pqmeasure -server $s -client default -n 300
  ./pqmeasure -server $s -client x255only -n 300
  ./pqmeasure272 -server $s -client default -n 300   # 1.27.2 编出来的旧二进制
done
```

ClientHello 体积和协商结果（1.27.5，默认服务端）：

| 客户端配置 | ClientHello | 协商到的 key exchange | 服务端下行 |
|---|---|---|---|
| 默认（1.27.5） | **1554 B** | X25519MLKEM768 | 1774 B |
| `tlsdemote256ecc=0` | 1489 B | X25519MLKEM768 | 1771 B |
| `tlskex=pq` | 1417 B | X25519MLKEM768 | 1772 B |
| `tlskex=no256ecc` | 1550 B | X25519MLKEM768 | 1773 B |
| `CurvePreferences=[X25519]` | 257 B | X25519 | 684 B |
| 默认（1.27.2 旧工具链） | 1495 B | X25519MLKEM768 | 1772 B |

一个 key share 差出 1.2KB 这件事，在这张表里非常直观：把 `CurvePreferences` 写成只剩 X25519，ClientHello 从 1554B 掉到 257B——**1297B 全是 PQ 那一份**。这不是「多一点点」，是每新建一条 TLS 连接多发 1.3KB。

再来看 CPU，也就是这次改动真正的账。下表是单次完整握手的平均耗时，全部跑在 loopback 上，串行、无并发，所以基本可以当成「客户端 + 服务端 CPU 之和」的下限来读：

| 服务端类型 | 1.27.5 默认 | `tlsdemote256ecc=0` | `tlskex=pq` | `no256ecc` | 客户端仅 X25519 | 1.27.2 默认 |
|---|---|---|---|---|---|---|
| PQ-capable 服务端 | 624.6 µs | 427.5 µs | 445.5 µs | 542.0 µs | 332.7 µs | 435.8 µs |
| 只给 X25519 | 521.2 µs | 347.9 µs | 失败 | 失败 | 298.8 µs | 363.3 µs |
| 只给 P-384 | 1302.2 µs | 1419.9 µs | 失败 | 1332.8 µs | 失败 | 1423.4 µs |
| 只给 TLS 1.2 | 593.5 µs | 383.7 µs | 失败 | 失败 | 346.2 µs | 385.4 µs |

四个结论，都是我拿数字怼出来的：

**一，涨得最狠的不是 PQ 服务端，是不支持 PQ 的服务端。** 连 PQ 服务端，1.27.5 比 1.27.2 多 43%（624.6 vs 435.8），但连只给 X25519 的老服务端，多 43.5%（521.2 vs 363.3），而连 TLS 1.2 服务端，多 54%（593.5 vs 385.4）。这比官方给的 110%–147% 温和得多——原因在于我这是 loopback 串行实测，客户端的 CPU 被服务端的 CPU 一起摊薄了；生产上客户端是瓶颈时，比例会更接近官方数字。**但方向是对的：你越是用不上 PQ 的地方，付的钱越多。**

**二，`tlskex=pq` 反而更快。** 624.6 → 445.5 µs，ClientHello 也从 1554B 降到 1417B。因为它不再发 4 个 key share，只发 PQ 那一个。代价是把「兼容」这一项交出去了：只给 X25519 / P-384 / TLS 1.2 的三类服务端，300 次全失败。这条很适合「我自己就是服务端，客户端全是我控制的 Go 程序」的场景，不适合给公众用的 HTTP 客户端。

**三，`tlsdemote256ecc=0` 不是「回退到安全」，是「换一种花钱方式」。** 在 P-384-only 服务端上，它是 1419.9 µs，比默认还慢——因为还要多一个往返把 key share 升上去。官方那句「恢复旧行为」说得太轻了，实际是把 CPU 成本换成了 RTT 成本。

**四，`CurvePreferences` 是最容易踩的坑，而且踩了不会报错。** 我把客户端写死 `[]tls.CurveID{tls.X25519}`（很多人为了「兼容老服务端」会这么干），在 P-384-only 的服务端上 100% 失败，而且没有任何 PQ 协商。官方博客专门警告过：设了 `CurvePreferences`，等于把 PQ 关掉。

顺带一个更隐蔽的：**`go.mod` 里的 `go` 版本低于 1.24，也会把 PQ key exchange 关掉。** 我用 1.27.2 编 1.27.5 写的 go.mod 时直接撞上了另一件事——

```
go: golang.org/toolchain@v0.0.1-go1.27.5.darwin-arm64:
verifying module: checksum database disabled by GOSUMDB=off
```

`go.mod` 写 `go 1.27.5` 会让旧工具链去下载新 toolchain，而我把 `GOSUMDB` 关了，verifying 直接失败。想跑对照，得 `GOTOOLCHAIN=local` 加把 go.mod 降到 `1.26.0`。

## 四、ChecksumDB 双签名：一个「看起来通过」的假验证

第二部分是这次改动里更少人注意的：Go 的校验数据库（sum.golang.org）现在一份记录上挂两条签名，Ed25519 一条、ML-DSA-44 一条。

先看事实。`curl https://sum.golang.org/latest`：

```
go.sum database tree
75184931
c1uufTrGmRYD5HAGTLsxYD7DQKE8HJ+f+SepUQ6sYaU=

— sum.golang.org Az3grptNwJ0G…   # 行长 111 字符（Ed25519）
— sum.golang.org yYdAfwAAAA…   # 行长 3263 字符（ML-DSA-44）
```

（上面两条我截断了中间，保留开头和实际行长：原样是 111 与 3263 个字符，第二行整整 3.2KB，Ed25519 那条只有 111 字符。）

第一条 111 字符是 Ed25519 的 32 字节签名；第二条 3263 字符就是 ML-DSA-44——2420B 签名转 base64 约 3200 字符，长度本身就是证据。而 Go 1.27.5 的源码里确实内置了两把验证密钥：

```bash
grep -o 'sum\.golang\.org\+[0-9a-f]\{8\}+[A-Za-z0-9+/=]*' \
  "$(go env GOROOT)/src/cmd/go/internal/modfetch/key.go"
# sum.golang.org+c987407f+…（1776 字符，ML-DSA-44）
# sum.golang.org+033de0ae+…（68 字符，Ed25519）
```

我按这个思路写了个验证器，用 `golang.org/x/mod/sumdb/note` 分别只给一把钥匙、给两把钥匙，去验同一条 latest：

| 验证方式 | 结果 |
|---|---|
| 两把钥匙都给 | 通过，`len(Sigs) == 2` |
| 只给 Ed25519（`+033de0ae`） | **也通过** |
| 只给 ML-DSA-44（`+c987407f`） | **也通过** |

这就是那个坑：`note.Open` 的语义是**「任意一把钥匙验过就算过」**（OR），不是「全部都要验」。所以如果你自研了一个工具、只把旧的 Ed25519 公钥配进去，`note.Open` 会老老实实返回「验签通过」——你以为升级了，其实签名的强度还是 2026 年之前的水平。

`cmd/go` 自己是怎么做到「两条都验」的？不是靠 note 的语义，而是**每把钥匙开一个客户端**。1.27.5 的 `modfetch/sumdb.go` 里：

```go
func newDBClients(shared *dbBase, keys []string) ([]*dbClient, error) {
	clients := make([]*dbClient, len(keys))
	for i, k := range keys {
		v, err := note.NewVerifier(k)
		...
		c := &dbClient{dbBase: shared, key: k, verifiers: note.VerifierList(v),
			isOldestKey: i == len(keys)-1}
		c.Client = sumdb.NewClient(c)
		clients[i] = c
	}
	return clients, nil
}
```

配套还有个细节：`WriteCache` 里只有 `isOldestKey`（也就是最后一把、最老的 Ed25519）才允许**落盘**，其他 key 验过的响应只在内存里存一份。反向的 `missingTreeNoteSig` 更实用——读到「只有旧签名」的历史缓存，直接当成缓存未命中，重新去服务端拉。对我们意味着：**升级工具链之后，CI 里那堆 sumdb 缓存会被自动作废重拉，别以为缓存坏了**。

对普通 `go build` 用户，这个改动是白送的，`go` 命令自己处理完。会出事的是三类人：自研模块代理/私服的，自研校验脚本的，以及在 CI 里硬编码了 sumdb 公钥的。这三类如果只留一把 Ed25519 钥匙，就会出现上面那个「假通过」。

## 五、生产落地：这份清单比结论有用

| 检查项 | 该怎么做 | 不做会怎样 |
|---|---|---|
| 工具链版本 | 升到 1.26.12 / 1.27.5 / 1.28 | sumdb 只有一条签名验过，供应链强度停在旧标准 |
| `tls.Config.CurvePreferences` | 全局搜一遍，能删就删 | 静默关掉 PQ，且没有任何日志 |
| `go.mod` 的 `go` 指令 | ≥ `go 1.24` | 同上，PQ key exchange 被关 |
| 想强制 PQ | `GODEBUG=tlskex=pq` | 不支持的服务端直接连不上（我实测 300/300 失败） |
| 想省 CPU | `tlskex=no256ecc` + `tlsdemote256ecc=0` | 后者换 RTT 换 CPU，P-384-only 服务端反而更慢 |
| 握手 CPU 预算 | 按 +40% 估（生产客户端侧按官方 +110% 起） | CPU 打满的网关 QPS 上限直接掉三到四成 |
| FIPS 模式 | `GOFIPS140=v1.26.0` | `certified` 仍指向 v1.0.0，ML-DSA 不可用 |
| 证书链 | 公信 CA 暂无 ML-DSA；私有根可用 ML-DSA / P-384 / RSA | 想「全链路 PQ」的，现在做不到 |
| SSH | `x/crypto ≥ v0.62.0`，`KeyExchanges` 里别漏 `KeyExchangeMLKEM768X25519` | 硬编码列表会把 PQ kex 挤掉 |
| ML-DSA 用途 | 只放长期签名（证书、透明日志、软件发布） | 每个请求都签，2420B 会撑爆负载 |

还有两件我踩到或验证到的小事，值得单独记一笔。

**其一，握手成本不是「加了 PQ 所以慢」，而是「提前发了用不上的 share 所以慢」。** 这是 TLS 1.3 的固有结构：客户端不知道服务端支不支持，只能先发。所以真正省钱的配置不是关 PQ，而是让自己明确知道对端能力——内网服务全用 Go、又都能升级时，`tlskex=pq` 是唯一一个「既安全又更快」的组合，我的实测是 624.6 → 445.5 µs。

**其二，浏览器侧的时间表比 Go 更硬。** Chrome、Apple、Mozilla、Microsoft 都宣布计划在 2027 年 3 月 15 日之后停止信任 P-256 CA。也就是说，不是「慢慢迁」，是十四个月后证书链这条路要重铺。Go 侧的 TLS 认证（`tlsauth=no256ecc`、`tlsauth=pq`）是为这件事准备的，但 `tlsauth=pq` 在 Go 1.26 上不支持，且会强制整条验证链都是 ML-DSA——以现在公信 CA 的状态，只能在私有根上用。

## 六、结论：这不是「要不要上 PQ」，是「什么时候开始付这笔账」

三条我自己的判断，写下来供对照：

1. **立刻做的事只有一件：升级工具链。** sumdb 双签名是纯收益，零成本，1.26.12 / 1.27.5 / 1.28 都行。
2. **TLS 侧先别急着改配置，先查 `CurvePreferences` 和 `go.mod`。** 这两个坑的共同点是「静默降级」——你不会收到任何错误，只会某天发现抓包里协商的还是 X25519 或 P-256。我在代码库里见过三次显式写 `CurvePreferences`，全是为了「兼容某个老网关」。
3. **握手 CPU 要进容量规划。** 我这次测的是 loopback 串行，量出来 +43%；官方给的是客户端 +110%–147%。两个数字不冲突，是测量口径不同——但都指向同一件事：2027 年之前，CPU 预算里得给握手留出这块。

顺带把前因后果串一下：算法的选择、混合模式怎么拼、证书链怎么铺，这些我在 6 月写过一篇 [Post-Quantum Cryptography 迁移实战](/security/offensive/post-quantum-cryptography-go-migration-2026)，那篇讲「选什么」；这篇讲的是「12 月 Go 改了默认之后，你要为此付多少」。两篇可以对着看。Go 1.28 的其他变化（build 快 20%、`sync.Counter`、`procmem`）在 [Go 1.28 总览](/dev/backend/golang/go-1-28-overview-2026) 里，PQ 这块是里面最容易被忽略的一节。分类页在 [Golang 开发技术专题](/dev/backend/golang/)。

## 参考资料

- [Go, 256-bit ECC, and Post-Quantum Cryptography（Go Blog，2026-12-17）](https://go.dev/blog/go-256ecc-pqc)
- [Go 1.27.5 下载与发布说明](https://go.dev/doc/devel/release)
- [NSA: Immediate Actions Pushed Toward PQC（2026-12-02 公告 PDF）](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF)
- [Go Checksum Database 最新树](https://sum.golang.org/latest)
- [pkg.go.dev: crypto/tls.Config.CurvePreferences](https://pkg.go.dev/crypto/tls#Config.CurvePreferences)
- [pkg.go.dev: crypto/mlkem](https://pkg.go.dev/crypto/mlkem)
- [pkg.go.dev: crypto/mldsa](https://pkg.go.dev/crypto/mldsa)
- [Go FIPS 140-3 文档（CMVP #5581 / v1.26.0）](https://go.dev/doc/security/fips140)
- [GODEBUG 设置参考](https://go.dev/doc/godebug)
