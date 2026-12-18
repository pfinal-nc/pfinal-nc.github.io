import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import matter from 'gray-matter'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const SITE_HOST = 'https://friday-go.icu'
const DOCS_DIR = path.resolve(__dirname, '../docs')

// Sitemap 文件路径
const sitemapPath = path.resolve(__dirname, '../docs/.vitepress/dist/sitemap.xml')

console.log('🔄 Processing sitemap...')

if (!fs.existsSync(sitemapPath)) {
  console.error('❌ Sitemap not found:', sitemapPath)
  process.exit(1)
}

// 读取原始 sitemap
const content = fs.readFileSync(sitemapPath, 'utf-8')

/**
 * 收集所有 frontmatter 标记 noindex: true 的页面路径（2026-12-18 新增）
 *
 * 背景：VitePress 自带的 sitemap 插件只按文件系统出页，不认 noindex，
 * 于是 60 个主动排除的薄页（课程章节、RxJS 操作符等）会被它写进 sitemap。
 * 原先靠链尾 emergency-sitemap.mjs 用「已过滤」的版本整体覆盖 dist/sitemap.xml，
 * 但这一步一旦中断（如构建 OOM、手动只跑了前几步），dist 里就会残留这份
 * 含 noindex 的 sitemap 并被直接发布——等于一边告诉 Google「别收录」，
 * 一边把 URL 主动推给 Google，是自相矛盾的信号，会加剧「已抓取-尚未编入索引」。
 * 所以在源头这里也做一次过滤：任何构建路径产出的 sitemap 都不含 noindex 页面。
 */
function collectNoindexPaths(dir, baseDir = dir, out = new Set()) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    // 与遍历约定保持一致：跳过隐藏目录（.vitepress 除外）、node_modules、public
    if (entry.name.startsWith('.') && entry.name !== '.vitepress') continue
    if (entry.name === 'node_modules' || entry.name === 'public') continue

    const fullPath = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      collectNoindexPaths(fullPath, baseDir, out)
      continue
    }
    if (!entry.name.endsWith('.md')) continue

    const { data } = matter(fs.readFileSync(fullPath, 'utf-8'))
    if (data && data.noindex === true) {
      const rel = path.relative(baseDir, fullPath).replace(/\.md$/, '').replace(/\\/g, '/')
      // 目录级 index.md 对应 /xxx/；普通页面对应 /xxx
      if (rel === 'index') {
        out.add('/')
      } else if (rel.endsWith('/index')) {
        const base = '/' + rel.slice(0, -'/index'.length)
        out.add(base)      // 兼容 /xxx
        out.add(base + '/') // VitePress canonical 形态 /xxx/
      } else {
        out.add('/' + rel)
      }
    }
  }
  return out
}

const NOINDEX_PATHS = collectNoindexPaths(DOCS_DIR)
console.log(`🚫 noindex pages to exclude: ${NOINDEX_PATHS.size}`)

// 提取 URL 信息
const urlRegex = /<url>[\s\S]*?<loc>(.*?)<\/loc>[\s\S]*?<lastmod>(.*?)<\/lastmod>[\s\S]*?<\/url>/g
const urls = []

let match
while ((match = urlRegex.exec(content)) !== null) {
  const loc = match[1]
  const lastmod = match[2]
  
  // 严格过滤：排除所有不应该索引的 URL
  
  // 1. 排除 404 页面
  if (loc.includes('/404') || loc.endsWith('/404')) {
    continue
  }
  
  // 2. 排除 XML 文件（包括 sitemap.xml 本身）
  if (loc.endsWith('.xml') || loc.includes('/sitemap')) {
    continue
  }
  
  // 3. 排除带 .html 后缀的 URL（应使用 clean URLs）
  if (loc.endsWith('.html') || loc.match(/\.html\?/)) {
    continue
  }
  
  // 4. 排除子域名 URL
  if (loc.includes('pnav.friday-go.icu') || 
      loc.includes('nav.friday-go.icu') || 
      loc.includes('game.friday-go.icu') || 
      loc.includes('miao.friday-go.icu')) {
    continue
  }
  
  // 5. 排除带查询参数的 URL
  if (loc.includes('?tag=') || 
      loc.includes('?type=') || 
      loc.includes('?category=') || 
      loc.includes('?')) {
    continue
  }
  
  // 6. 排除 HTTP 协议的 URL（应全部使用 HTTPS）
  if (loc.startsWith('http://')) {
    continue
  }
  
  // 7. 确保 URL 使用 HTTPS
  const cleanLoc = loc.replace(/^http:\/\//, 'https://')

  // 8. 排除 frontmatter 标记 noindex 的页面（见上方 collectNoindexPaths 的说明）
  //    比较前要先解码：sitemap 里的中文/空格是 percent-encode 的，集合里存的是原始路径
  try {
    const locPath = decodeURIComponent(new URL(cleanLoc).pathname)
    if (NOINDEX_PATHS.has(locPath) || NOINDEX_PATHS.has(locPath.replace(/\/$/, ''))) {
      continue
    }
  } catch {
    // URL 解析异常时不做排除，宁可多留也不错删
  }
  
  // 8. 计算 priority 和 changefreq（SEO 优化：首页 > 专题索引 > 文章）
  const pathOnly = (cleanLoc.replace('https://friday-go.icu', '') || '/').replace(/\/$/, '') || '/'
  const pathNorm = pathOnly === '/' ? '' : pathOnly.replace(/^\//, '')
  const indexPaths = [
    'dev', 'dev/backend', 'dev/backend/golang', 'dev/backend/php', 'dev/backend/python',
    'dev/system', 'dev/system/database',
    'security/engineering', 'security/offensive',
    'data/automation',
    'thinking/method', 'thinking/notes',
    'Tools/online-tools', 'tools/online-tools'
  ]
  let priority = 0.8
  let changefreq = 'weekly'

  if (pathNorm === '') {
    priority = 1.0
    changefreq = 'daily'
  } else if (indexPaths.includes(pathNorm)) {
    priority = 0.9
    changefreq = 'weekly'
  }
  
  // 优先使用文章 frontmatter 的 date 作为 lastmod（实际发布日期），
  // 回退到 VitePress 原始 lastmod（基于 Git 提交时间）
  const resolvedLastmod = resolveLastmodFromSource(cleanLoc, lastmod)

  urls.push({ loc: cleanLoc, lastmod: resolvedLastmod, priority, changefreq })
}

// 生成简洁的 sitemap XML
const simpleSitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url => `<url>
<loc>${url.loc}</loc>
<lastmod>${url.lastmod}</lastmod>
<changefreq>${url.changefreq}</changefreq>
<priority>${url.priority}</priority>
</url>`).join('\n')}
</urlset>
`

// 写入新的 sitemap
fs.writeFileSync(sitemapPath, simpleSitemap, 'utf-8')

const originalCount = (content.match(/<url>/g) || []).length
const removedCount = originalCount - urls.length

console.log(`✅ Processed sitemap successfully!`)
console.log(`📊 Total URLs: ${urls.length}`)
console.log(`🗑️  Removed: ${removedCount} entries (404, .html, subdomains, query params, HTTP, XML files)`)

// 把 sitemap 中的 URL 反向映射回 docs 目录下的 .md 源文件路径
// 例如：https://friday-go.icu/dev/backend/golang/foo  → docs/dev/backend/golang/foo.md
// 目录页（以 / 结尾）：https://friday-go.icu/dev/backend/golang/ → docs/dev/backend/golang/index.md
// 首页：https://friday-go.icu/ → docs/index.md
function locToSourcePath(loc) {
  let p = loc
  try {
    p = decodeURIComponent(p)
  } catch {
    // 保持原样
  }
  if (p.startsWith(SITE_HOST)) p = p.slice(SITE_HOST.length)
  if (!p || p === '/') return path.join(DOCS_DIR, 'index.md')
  if (p.endsWith('/')) p = p + 'index.md'
  else if (!p.endsWith('.md')) p = p + '.md'
  if (p.startsWith('/')) p = p.slice(1)
  return path.join(DOCS_DIR, p)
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

// 优先从文章 frontmatter date 取 lastmod，读不到则回退 fallback
function resolveLastmodFromSource(loc, fallbackLastmod) {
  let srcPath
  try {
    srcPath = locToSourcePath(loc)
  } catch {
    return fallbackLastmod
  }
  if (!fs.existsSync(srcPath)) return fallbackLastmod
  try {
    const fileContent = fs.readFileSync(srcPath, 'utf-8')
    const { data } = matter(fileContent)
    const date = normalizeDate(data && data.date)
    if (date) return date
  } catch {
    // 解析失败则保留 fallback
  }
  return fallbackLastmod
}

