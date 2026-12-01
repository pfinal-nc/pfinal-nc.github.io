#!/usr/bin/env node
/**
 * 紧急修复脚本：直接从 docs/ 目录的 .md 文件生成 sitemap.xml
 * 用于修复 sitemap.xml 为 0 字节的致命 SEO 问题
 * 
 * 使用：node scripts/emergency-sitemap.mjs
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { execSync } from 'child_process'
import matter from 'gray-matter'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const DOCS_DIR = path.resolve(__dirname, '../docs')
const SITEMAP_PATH = path.join(DOCS_DIR, 'public/sitemap.xml')
const DIST_SITEMAP_PATH = path.join(DOCS_DIR, '.vitepress/dist/sitemap.xml')

const HOSTNAME = 'https://friday-go.icu'

// 需要排除的路径前缀
const EXCLUDE_PREFIXES = [
  '/404',
  '/public/',
  '/.vitepress/',
]

// 仅排除根 index.md（其 URL 由下方首页条目单独处理）。
// 注意：绝不能用 endsWith('index.md') —— 那会把所有目录级 index.md（分类 hub 页，
// 如 /dev/backend/golang/、/ai/、/Tools/）全部排除，导致 27 个高权重导航页从 sitemap 消失。
function isRootIndex(relPath) {
  return relPath === 'index.md'
}

function findAllMarkdownFiles(dir, baseDir = dir) {
  let results = []
  
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      const relPath = path.relative(baseDir, fullPath)
      
      // 跳过隐藏目录、node_modules、public
      if (entry.name.startsWith('.') && entry.name !== '.vitepress') continue
      if (entry.name === 'node_modules') continue
      if (entry.name === 'public') continue
      
      if (entry.isDirectory()) {
        results = results.concat(findAllMarkdownFiles(fullPath, baseDir))
      } else if (entry.name.endsWith('.md')) {
        // 检查是否应该排除
        const urlPath = '/' + relPath.replace(/\.md$/, '').replace(/\\/g, '/')
        const shouldExclude = EXCLUDE_PREFIXES.some(p => urlPath.startsWith(p)) ||
                             isRootIndex(relPath)
        
        if (!shouldExclude) {
          results.push({
            filePath: fullPath,
            relPath: relPath,
            urlPath: urlPath
          })
        }
      }
    }
  } catch (e) {
    // 忽略权限错误等
  }
  
  return results
}

function getFileLastMod(filePath) {
  try {
    const stat = fs.statSync(filePath)
    return stat.mtime.toISOString()
  } catch {
    return new Date().toISOString()
  }
}

// sitemap 协议要求 <loc> 中的 URL 必须转义（中文/空格/冒号等需 percent-encode）
// 逐段编码，保留路径分隔符 /
function encodePath(p) {
  return p.split('/').map(seg => encodeURIComponent(seg)).join('/')
}

// 尝试从 git 获取最后修改时间（更准确）
function getGitLastMod(filePath) {
  try {
    const relativePath = path.relative(process.cwd(), filePath)
    const output = execSync(`git log -1 --format=%aI -- "${relativePath}"`, {
      encoding: 'utf-8',
      cwd: process.cwd(),
      timeout: 5000
    }).trim()
    if (output && output.length > 0) {
      return output
    }
  } catch {}
  return null
}

// 将 frontmatter date 统一规范为 ISO 8601 字符串（用于 sitemap lastmod）
function normalizeDate(value) {
  if (!value) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return `${trimmed}T00:00:00.000Z`
    }
    const parsed = new Date(trimmed)
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString()
    return trimmed
  }
  return String(value)
}

// 优先取文章 frontmatter 的 date 作为 lastmod（实际发布日期），读不到返回 null
function getFrontmatterLastMod(filePath) {
  try {
    const { data } = matter(fs.readFileSync(filePath, 'utf-8'))
    return normalizeDate(data && data.date)
  } catch {
    return null
  }
}

console.log('🔧 Emergency Sitemap Generator')
console.log('================================\n')

// 1. 找到所有 markdown 文件
const allFiles = findAllMarkdownFiles(DOCS_DIR)
console.log(`📂 Found ${allFiles.length} markdown files`)

// 2. 构建sitemap URL 列表
const urls = []

// 先添加首页
urls.push({
  loc: `${HOSTNAME}/`,
  lastmod: new Date().toISOString(),
  changefreq: 'daily',
  priority: '1.0'
})

// 专题索引页的高优先级路径
const indexPaths = [
  '', 'about',
  'dev', 'dev/backend', 'dev/backend/golang', 'dev/backend/php', 'dev/backend/python',
  'dev/system', 'dev/system/database',
  'security/engineering', 'security/offensive',
  'ai', 'devops', 'indie',
  'data/automation',
  'thinking/method', 'thinking/notes',
  'Tools',
  'courses',
  'Tools/online-tools'
]

// 判断页面是否被 frontmatter 标记为 noindex（2026-12-01 新增）
// 这类页面是主动排除的薄内容（课程章节页、RxJS 操作符页等），
// 不能出现在 sitemap 里，否则等于一边说"别收录"一边把 URL 推给 Google，信号自相矛盾。
function isNoindex(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8')
    const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
    if (!m) return false
    return /^noindex:\s*true\s*$/m.test(m[1])
  } catch {
    return false
  }
}

for (const file of allFiles) {
  // 清理 URL 路径
  let urlPath = file.urlPath

  // 跳过 noindex 页面
  if (isNoindex(file.filePath)) continue

  // 目录级 index.md（如 dev/backend/golang/index.md）→ 分类 hub 页。
  // URL 需带尾斜杠，与 VitePress 生成的 canonical URL（如 /dev/backend/golang/）保持一致。
  const isDirIndex = /\/index$/.test(urlPath)

  // 移除可能的 /index 后缀
  urlPath = urlPath.replace(/\/index$/, '') || '/'

  if (isDirIndex && urlPath !== '/') {
    urlPath = urlPath + '/'
  }

  const fullUrl = `${HOSTNAME}${encodePath(urlPath)}`

  // 计算 priority（去尾斜杠后与 indexPaths 匹配）
  const pathNorm = urlPath.replace(/^\//, '').replace(/\/$/, '')
  let priority = '0.7'  // 默认文章优先级
  let changefreq = 'monthly'
  
  if (indexPaths.includes(pathNorm)) {
    priority = '0.9'
    changefreq = 'weekly'
  }
  
  // 获取修改时间：优先 frontmatter date（实际发布日期），回退 git 提交时间，再回退文件 mtime
  let lastmod = getFrontmatterLastMod(file.filePath) || getGitLastMod(file.filePath) || getFileLastMod(file.filePath)
  
  urls.push({ loc: fullUrl, lastmod, changefreq, priority })
}

// 3. 排序：优先级高的在前
urls.sort((a, b) => parseFloat(b.priority) - parseFloat(a.priority))

// 4. 生成 sitemap XML
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated by emergency-sitemap.mjs on ${new Date().toISOString()} -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n')}
</urlset>`

// 5. 写入文件
fs.writeFileSync(SITEMAP_PATH, sitemapXml, 'utf-8')

// 也写入 dist 目录
if (fs.existsSync(path.dirname(DIST_SITEMAP_PATH))) {
  fs.writeFileSync(DIST_SITEMAP_PATH, sitemapXml, 'utf-8')
}

// 5.1 生成 sitemap 索引（2026-11-30 新增）
// 背景：GSC 里 /sitemap.xml 长期显示「无法读取此站点地图 / 已发现的网页 0」，
// 而服务器侧用 Googlebot UA 实测是 200 + 合法 XML（content-type: application/xml，166KB）。
// 判断是 Google 侧对该 URL 的抓取失败记录陈旧、重提交也不刷新状态。
// 因此额外提供一个标准索引文件，用一个新的 URL 让 Google 重新建立抓取记录：
//   提交 https://friday-go.icu/sitemap_index.xml → 索引内再引用 /sitemap.xml
const SITEMAP_INDEX_PATH = path.join(DOCS_DIR, 'public/sitemap_index.xml')
const DIST_INDEX_PATH = path.join(DOCS_DIR, '.vitepress/dist/sitemap_index.xml')
const sitemapIndexXml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated by emergency-sitemap.mjs on ${new Date().toISOString()} -->
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>${HOSTNAME}/sitemap.xml</loc>
    <lastmod>${new Date().toISOString().slice(0, 10)}</lastmod>
  </sitemap>
</sitemapindex>`
fs.writeFileSync(SITEMAP_INDEX_PATH, sitemapIndexXml, 'utf-8')
if (fs.existsSync(path.dirname(DIST_INDEX_PATH))) {
  fs.writeFileSync(DIST_INDEX_PATH, sitemapIndexXml, 'utf-8')
}
console.log(`🗂️ Sitemap index written to: ${SITEMAP_INDEX_PATH}`)

console.log(`✅ Sitemap generated with ${urls.length} URLs`)
console.log(`📄 Written to: ${SITEMAP_PATH}`)
console.log(`📦 Size: ${(Buffer.byteLength(sitemapXml) / 1024).toFixed(1)} KB`)

// 6. 统计信息
const byCategory = {}
for (const u of urls.slice(1)) { // 排除首页
  const parts = u.loc.replace(HOSTNAME, '').split('/').filter(Boolean)
  const category = parts[0] || 'other'
  byCategory[category] = (byCategory[category] || 0) + 1
}

console.log('\n📊 URLs by category:')
for (const [cat, count] of Object.entries(byCategory).sort((a, b) => b[1] - a[1])) {
  console.log(`   ${cat}: ${count}`)
}
