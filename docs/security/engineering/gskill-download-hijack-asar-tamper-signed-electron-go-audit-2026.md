---
title: "G.SKILL 官网下载链被劫持：签名 Electron 应用 app.asar 篡改与 Go 巡检"
date: "2026-12-05 07:00:00"
author: PFinal南丞
tags:
  - security
  - supply-chain
  - electron
  - go
  - incident-response
description: "12 月 4 日 G.SKILL 官网软件下载链接被替换，攻击者用一条无签名 MSI 投放被改过 app.asar 的 Twake.exe，签名照旧有效。本文拆解 asar 格式与 Authenticode 的信任缺口，用 Go 写解析器与基线比对，附 302 文件 / 59MB 的实测耗时与终端排查命令。"
keywords:
  - app.asar
  - Electron 安全
  - 供应链攻击
  - 代码签名绕过
  - G.SKILL
  - asar 完整性
  - Authenticode
  - Go 安全巡检
  - IOC 排查
  - 软件供应链安全
---

12 月 4 日，G.SKILL（芝奇）官网的部分软件下载入口被发现指向了站外域名。页面还是那张 Trident Z / Ripjaws 灯效软件的表格，版本号、发布日期、文件大小全都正常，只有 `Download` 按钮背后的地址从 `gskill.com` 换成了 `gskill[.]cfd`。这件事值得写一篇，不是因为它又是一起"官网被黑"，而是因为它把**代码签名的信任边界**暴露得非常干净：终端上看到的签名是有效的，执行的代码却不是厂商写的。

## 一、事件复盘：一个被换掉的下载链接

从公开信息能确认的链条只有四步，但每一步都有可验证的痕迹：

- 分发域名 `gskill[.]cfd` 于 12 月 1 日经 NiceNIC 注册，托管在匈牙利的一台主机上（91.219.238[.]66）。从注册到被曝光只有三天，典型的"用完即弃"基础设施。
- 下载到的 ZIP 里是一个**没有任何数字签名**的 MSI。安装器把文件释放到 `TechMaxliteTechSoft` 目录，并把自己挂到登录自启动。
- 被投毒的主程序是 Twake.exe——一个由 Cozy Cloud SAS 签名的 Electron 应用。攻击者没有动 exe，改的是 `resources` 目录下的 `app.asar`。
- 运行时约每三分钟向 `privatel11ayer[.]com` 取一次指令，上报主机名、Windows 用户名与设备标识，并能接收远程 JavaScript 直接 `eval` 执行。

| 时间 | 事件 |
|---|---|
| 2026-12-01 | `gskill[.]cfd` 通过 NiceNIC 注册，托管于 91.219.238[.]66 |
| 2026-12-04 | 官网下载链接被发现指向该域名，ZIP 内含无签名 MSI |
| 2026-12-05 | BleepingComputer 披露，厂商尚未公布入侵时间与影响面 |

一个必须说清的边界：**官网最早何时被入侵、有多少用户下载安装，目前没有任何一方给出结论**。公开信息里也没有攻击者进入站点后台的路径。此刻任何"通过某个 CMS 漏洞进入"的说法都是猜测，我不写进技术分析里。

这类"官网分发链被劫持"并不是新手法，之前 [Ghostscript -dSAFER 逃逸导致的上传即执行链路](/security/engineering/upload2shell-ghostscript-dsafer-bypass-upload-chain-2026)也是同一种思路：不攻破你的主机，攻破你信任的那个分发环节。

## 二、为什么签名有效，代码却是恶意的

要理解这件事，得先看清 Windows 的签名到底签了什么。Authenticode 是对 PE 文件结构做哈希：节表、导入表、资源段……摘要写进证书属性后由私钥签名。它的保护范围止于**这一个文件**。同目录下的 DLL、配置文件、`resources/app.asar`，一个字节都不在哈希里。

Electron 的加载顺序恰好把这个缺口放大了：

1. 启动 Twake.exe（有签名，校验通过）；
2. 主进程读取 `resources/app.asar`，解析内部文件索引；
3. 按 `package.json` 的 `main` 字段加载 JS，`require` 一串模块，最后进入 `app.whenReady()`。

第 2、3 步读的全是 asar 里的内容，而 asar 本身不带签名、也没有自校验字段。签名验证的是"壳"，实际执行的是"芯"，两者之间没有绑定关系。

| 对象 | 是否被 Authenticode 覆盖 | 是否参与实际执行 |
|---|---|---|
| Twake.exe | 是 | 是（只负责引导） |
| resources/app.asar | 否 | 是（业务逻辑全在这里） |
| 运行时下发的 JS | 否 | 是（`eval` 远程代码） |
| 注册表 Run 键 | 否 | 是（持久化） |

Electron 其实早就给了补丁：从 30 版起支持 `embeddedAsarIntegrityValidation`，打包时把 `app.asar` 的 sha256 写进 exe 资源段，运行时比对。但它是**默认关闭**的 fuse，必须由构建流程显式打开，且 asar 要由支持 integrity 的 `@electron/asar` 生成。绝大多数第三方 Electron 应用没有做这一步，这次被利用的 Twake 显然也没有。

## 三、把 app.asar 拆开：格式与 Go 解析器

asar 不是压缩包。它是"一段 JSON 索引 + 一段顺序拼接的原始数据"，头部由四个 uint32 和一个 JSON 串组成：

```
[4B 固定值 4][4B headerSize][4B 字符串 pickle 总长][4B JSON 真实长度][JSON 索引 + 对齐填充][文件数据…]
```

数据区起点等于 `8 + headerSize`。索引里每个文件记录 `size` 与 `offset`，目录则是嵌套的 `files`。这个结构简单到可以手写解析器，也简单到可以手写篡改器——这正是它能被当成免杀载体的原因。

下面这个 Go 程序做三件事：解析头部、递归遍历索引、对每个条目单独算 sha256。

```go
package main

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path"
	"sort"
)

type node struct {
	Size     int64            `json:"size"`
	Offset   string           `json:"offset"`
	Unpacked bool             `json:"unpacked"`
	Files    map[string]*node `json:"files"`
}

func openAsar(p string) (*os.File, *node, int64, error) {
	f, err := os.Open(p)
	if err != nil {
		return nil, nil, 0, err
	}
	var h [16]byte
	if _, err := io.ReadFull(f, h[:]); err != nil {
		return nil, nil, 0, err
	}
	if binary.LittleEndian.Uint32(h[0:4]) != 4 {
		return nil, nil, 0, fmt.Errorf("not an asar: %s", p)
	}
	headerSize := int64(binary.LittleEndian.Uint32(h[4:8]))
	jsonLen := int64(binary.LittleEndian.Uint32(h[12:16]))
	buf := make([]byte, jsonLen)
	if _, err := io.ReadFull(f, buf); err != nil {
		return nil, nil, 0, err
	}
	var root node
	if err := json.Unmarshal(buf, &root); err != nil {
		return nil, nil, 0, fmt.Errorf("header json: %w", err)
	}
	return f, &root, 8 + headerSize, nil
}

func walk(f *os.File, base int64, n *node, prefix string, out map[string]string) error {
	keys := make([]string, 0, len(n.Files))
	for k := range n.Files {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		c := n.Files[k]
		full := path.Join(prefix, k)
		if c.Files != nil {
			if err := walk(f, base, c, full, out); err != nil {
				return err
			}
			continue
		}
		if c.Unpacked {
			out[full] = "unpacked"
			continue
		}
		var off int64
		fmt.Sscanf(c.Offset, "%d", &off)
		h := sha256.New()
		if _, err := io.Copy(h, io.NewSectionReader(f, base+off, c.Size)); err != nil {
			return err
		}
		out[full] = hex.EncodeToString(h.Sum(nil))
	}
	return nil
}
```

`main` 只负责把结果序列化成 manifest，或者读入基线做比对：

```go
sums := map[string]string{}
if err := walk(f, base, root, "", sums); err != nil {
	log.Fatal(err)
}
for p, s := range sums {
	want, ok := baseline[p]
	switch {
	case !ok:
		fmt.Println("ADDED   ", p)
	case want != s:
		fmt.Println("MODIFIED", p)
	}
}
```

用官方 `@electron/asar` 造一个样本，跑一遍：

```bash
npx asar pack app app.asar
./asarls manifest app.asar > base.json
./asarls list app.asar
```

```
main.js              18  8e8ee1febc14d861
package.json         56  27ed63a967a41b90
resources/x.bin       7  239f59ed55e737c7
parsed 3 files in 1.461ms (data offset 784)
```

把 `main.js` 改一个字符重新打包，`verify` 立刻命中：

```
MODIFIED main.js
FAIL  1 differences
```

## 四、性能与真实数据：为什么按条目哈希

拿一个 59 MB、302 个文件的 asar，在同一台机器上连跑三次：

| 方式 | 耗时（三次） | 能否定位到具体文件 |
|---|---|---|
| 整包 sha256（sha256sum） | 195 / 201 / 280 ms | 否，只有一个总体摘要 |
| 逐条目 sha256（本工具） | 68.3 / 70.1 / 71.1 ms | 是，精确到文件路径 |
| 进程总墙钟（含启动） | 94 / 95 / 96 ms | — |

逐条目反而更快：整包哈希必须顺序读完 59 MB，逐条目按索引跳读同样要读满，但省掉了一次大缓冲的拷贝；更要紧的是它给出的是"**哪个**文件变了"。对应急响应来说，`MODIFIED main.js` 和"哈希对不上"是两种完全不同的信息量——前者能直接指向注入点。

顺带一个实测细节：用 300 个内容完全相同的 200 KB 文件打包，asar 只有 274 KB——`@electron/asar` 会按内容去重，索引里多个路径指向同一段数据。这意味着**看 asar 体积小，不代表里面文件少**，靠体积判断"有没有被塞东西"会失效。

## 五、终端侧排查：三分钟心跳与可落地的命令

拿到一台可疑机器，按"落地文件 → 持久化 → 外联"三段查，比全盘杀毒快得多。

| 类型 | 指标 | 说明 |
|---|---|---|
| 目录 | `%LOCALAPPDATA%\TechMaxliteTechSoft` | MSI 释放目录 |
| 文件 | 无签名 MSI、`Twake.exe` + 被改的 `resources\app.asar` | 签名有效不等于干净 |
| 持久化 | `HKCU\...\Run` 下的随机名项 | 登录自启 |
| 域名 | `privatel11ayer[.]com` | 指令服务器 |
| 域名 / IP | `gskill[.]cfd`、`91.219.238[.]66` | 分发链 |

```powershell
# 1. 找落地目录与自启项
Get-ChildItem "$env:LOCALAPPDATA" -Directory -Filter "TechMax*" -ErrorAction SilentlyContinue
Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" |
  Select-Object * -ExcludeProperty PS* | Format-List

# 2. 找 asar，按修改时间排序（被篡改的一般很新）
Get-ChildItem C:\ -Recurse -Filter app.asar -ErrorAction SilentlyContinue |
  Select-Object FullName, Length, LastWriteTime |
  Sort-Object LastWriteTime -Descending | Select-Object -First 20

# 3. 查 DNS 缓存里是否出现过这些域名
Get-DnsClientCache | Where-Object { $_.Entry -match "privatel11ayer|gskill\.cfd" }
```

```bash
# Linux / macOS 侧做同类排查（开发机、CI runner 同样适用）
find / -name "app.asar" -newermt "2026-12-01" -size +1M 2>/dev/null
grep -rIl "privatel11ayer" /var/log 2>/dev/null | head
```

有 Sysmon 的环境可以更省事：进程创建（EventID 1）看命令行里是否出现 `TechMax` 路径，文件创建（11）看 `app.asar` 的写入，DNS 查询（22）直接匹配上面两个域名。三条规则加起来不到十行 XML，比维护一份哈希黑名单稳得多。

需要提醒的是，这五种检测手段的覆盖范围差别很大，别指望其中一种包打天下：

| 检测手段 | 能否发现本案 | 代价 |
|---|---|---|
| Authenticode 签名校验 | 否，签名本来就有效 | 极低 |
| 杀软 PE 特征 / 哈希黑名单 | 通常否，样本是新编译的 | 低 |
| 整包文件哈希比对 | 能，但只知道"变了" | 中（每次全量读） |
| asar 逐条目哈希比对 | 能，且定位到具体文件 | 中 |
| 网络侧域名 / 心跳周期 | 能，但需先有流量可见性 | 高（要有 DNS 或 EDR 数据） |

实际落地一般是"整包哈希做粗筛、逐条目哈希做定位、网络侧做兜底"，三层各管一段。

定位到 asar 后，用第三节的工具跑 `manifest`，与厂商官方安装包里的基线比对；没有基线，就与"同版本干净机器"对比。差异只要落在 `main.js`、`preload.js` 或 `node_modules` 下的某个 JS 上，基本可以定案。

处置顺序建议：断网 → 保留内存镜像与 asar 副本 → 清除 Run 键与目录 → 改掉在这台机器上用过的所有口令。不要指望"删掉那个 exe"能解决问题，被 `eval` 执行过的进程已经拿过当前用户的完整上下文。

## 六、生产落地：把"签名"从信任根上摘下来

如果你是 Electron 应用的维护者，有三条可以直接落地的改进。

**第一，打开 asar 完整性校验。** 用 `@electron/fuses` 在打包钩子里翻转两个 fuse：

```js
// forge.config.js
const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');

module.exports = {
  packagerConfig: { asar: true },
  plugins: [
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};
```

`OnlyLoadAppFromAsar` 和完整性校验同等重要：不开它，攻击者可以直接放一个 `resources/app` 目录把 asar 顶掉，连篡改都省了。

光打开 fuse 还不够，得让它在发布链路上真的生效。最省事的做法是在出包之后加一步"自检"，把本次构建产物的 asar manifest 与上次发布留档的基线比对，不一致就阻断发布：

```bash
# release.sh —— 构建完成后跑，失败即中断
./tool/asarls manifest dist/*/resources/app.asar > asar-manifest.json
cmp -s asar-manifest.json baseline/asar-manifest.json \
  || { echo "asar 与基线不一致，请人工复核"; exit 1; }
```

这一步能挡住的不只是外部投毒，也包括"某次提交悄悄改了 preload"这种内部疏忽。

**第二，把下载页当供应链入口管。** 官网的下载链接本身就是攻击面。链接由服务端模板生成、发布走双人复核、CDN 回源做内容校验，任何一环断掉，"官网"两个字就不再是信任凭证。这套思路和 [SBOM / SLSA / Sigstore 的可验证构建](/security/supply-chain-sbom-slsa-sigstore-2026)是一回事：信任应建立在可验证的产物上，而不是域名上。

**第三，给终端一个"资源文件也要对账"的习惯。** 传统杀软看的是 PE 特征与落地文件；asar 里的 JS 可以在内存里 `eval`，一个字节都不落盘。这类攻击剩下的可见信号只有网络侧（域名、心跳周期）和文件系统侧（asar 的修改时间与哈希）。把"应用目录哈希基线"纳入 EDR 或自建巡检，成本不高，但对这类手法几乎是唯一有效的检测点。

顺带一提，这半年针对 AI 工具链的供应链投毒也在增加，比如 [恶意 Skills 包的投递手法](/security/offensive/zenity-malicious-ai-skills-supply-chain-2026)，检测逻辑其实是同一套：找到"被信任但未校验"的那一层。

## 七、几个必须写下的坑

- **别把 `headerSize` 当 JSON 长度。** 它包含 4 字节对齐的填充，真实 JSON 长度在第 12–16 字节。我第一版就是这么错的，报错是 `invalid character '\x00'`，看起来像文件损坏，其实是自己读多了 4 个字节。
- **`unpacked` 文件不在 asar 里。** 索引里只有 `"unpacked": true`，内容在同级的 `app.asar.unpacked/` 目录。漏掉这一支，比对会凭空多出一堆 `REMOVED`。
- **体积不能当指标。** 内容相同的文件会被去重，300 个 200 KB 文件压出来只有 274 KB。
- **签名有效不是结论。** 正确的问法是"签的是哪个文件、执行的又是哪个文件"。

还有一个我确实没能验证的部分：这台被投毒的 Twake.exe 来自哪个版本、攻击者是从官网 CMS、CI 还是第三方下载托管处换的链接，公开信息都没有。本文能确定的是手法可复现、检测可落地；入侵路径只能等厂商与 BleepingComputer 的后续披露。更多同类的工程化落地思路，可以翻[安全工程专题](/security/engineering/)。

## 参考资料

- [BleepingComputer：G.SKILL website hacked, software downloads replaced with malware](https://www.bleepingcomputer.com/news/security/gskill-website-hacked-software-downloads-replaced-with-malware/)
- [IT之家：电脑硬件制造商芝奇官网遭黑客入侵，下载链接被篡改用于分发恶意软件](http://m.toutiao.com/group/7715590526855758346/)
- [Electron 官方文档：ASAR Integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity)
- [Electron 官方文档：Electron Fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)
- [@electron/asar（GitHub）](https://github.com/electron/asar)
