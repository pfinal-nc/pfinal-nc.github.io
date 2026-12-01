#!/usr/bin/env python3
"""扫描 docs 下所有 .md：检查 frontmatter 完整性与正文篇幅，输出薄内容/缺字段清单。"""
import os, re, json, sys

DOCS = os.path.join(os.path.dirname(__file__), "..", "docs")
SKIP = (".vitepress", "dist", "node_modules", "public")

def split_frontmatter(text):
    if not text.startswith("---"):
        return {}, text
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", text, re.S)
    if not m:
        return {}, text
    return m.group(1), m.group(2)

def has_field(fm, field):
    return re.search(rf"^\s*{field}\s*:", fm, re.M) is not None

rows = []
for root, dirs, files in os.walk(DOCS):
    dirs[:] = [d for d in dirs if d not in SKIP]
    for fn in files:
        if not fn.endswith(".md"):
            continue
        path = os.path.join(root, fn)
        text = open(path, encoding="utf-8").read()
        fm, body = split_frontmatter(text)
        rel = os.path.relpath(path, DOCS)
        # 正文字数：去掉代码块、标记符号后统计中文+英文词
        body_nocode = re.sub(r"```.*?```", " ", body, flags=re.S)
        chars = len(re.findall(r"[\u4e00-\u9fff]", body_nocode))
        en_words = len(re.findall(r"[A-Za-z]+", body_nocode))
        length = chars + en_words
        missing = [f for f in ("title", "date", "description") if not has_field(fm, f)]
        rows.append({
            "path": rel,
            "length": length,
            "missing": missing,
            "thin": length < 300,
        })

rows.sort(key=lambda r: r["length"])
thin = [r for r in rows if r["thin"]]
no_title = [r for r in rows if "title" in r["missing"]]
no_date = [r for r in rows if "date" in r["missing"]]
no_desc = [r for r in rows if "description" in r["missing"]]

print(f"总文章数: {len(rows)}")
print(f"缺 title: {len(no_title)}  缺 date: {len(no_date)}  缺 description: {len(no_desc)}")
print(f"薄内容(<300 字/词): {len(thin)}")
print("\n=== 最短的 25 篇 ===")
for r in rows[:25]:
    flag = "薄" if r["thin"] else "  "
    miss = ",".join(r["missing"]) or "-"
    print(f"{flag} {r['length']:5d}  缺[{miss}]  {r['path']}")

out = os.path.join(os.path.dirname(__file__), "..", "reports", "seo-frontmatter-audit.json")
os.makedirs(os.path.dirname(out), exist_ok=True)
json.dump({"total": len(rows), "thin": thin, "no_title": no_title,
           "no_date": no_date, "no_desc": no_desc},
          open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print(f"\n明细已写入: {os.path.relpath(out, DOCS)}")
