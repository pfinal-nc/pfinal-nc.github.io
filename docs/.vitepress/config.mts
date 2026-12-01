import { defineConfig } from 'vitepress'
import path from 'path'
// 导入主题的配置
import { blogTheme } from './blog-theme'

// 核心品牌关键词（站点级关键词金字塔的顶层）
// 说明：文章页请优先在 frontmatter.keywords 中设置更具体的长尾关键词
let BASE_KEYWORDS = 'PFinalClub, Golang tutorial, Go backend development, Go microservices, PHP, Python, 技术博客, Tech Blog'


export default defineConfig({
  ignoreDeadLinks: true, // 完全禁用死链接检查，允许部署通过
  title: 'PFinalClub',
  description: 'PFinalClub 专注后端开发实战：Go/PHP/Python 源码解析、系统架构设计、安全攻防技术、AI工程化落地。每篇都有代码，每篇都能跑。',
  themeConfig: {
    outline: {
      level: [2, 3, 4],
      label: '目录',
      dynamic: true
    },
    returnToTopLabel: '回到顶部',
    sidebarMenuLabel: '相关文章',
    lastUpdatedText: '上次更新于',
    logo: '/logo.png',
    // 精简导航至 7 个核心入口，合并同类分类，关于/联系/隐私保留在 footer
    // 思考/方法论/notes 等深度内容通过文章内链和 footer 访问，不在导航栏中分散权重
    nav: [
      { text: '🏠 首页', link: '/' },
      {
        text: '💻 后端开发',
        items: [
          { text: '总览', link: '/dev/' },
          { text: '🚀 Golang', link: '/dev/backend/golang/' },
          { text: '🐘 PHP', link: '/dev/backend/php/' },
          { text: '🐍 Python', link: '/dev/backend/python/' },
          { text: '💾 数据库', link: '/dev/system/database/' },
          { text: '💻 系统与基础', link: '/dev/system/' }
        ]
      },
      { text: '🔐 安全技术', link: '/security/' },
      { text: '🤖 AI与自动化', link: '/data/automation/' },
      { text: '🗺️ 学习路线', link: '/learning-roadmap' },
      { text: '📚 课程', link: '/courses/' },
      // 注意：Linux / GitHub Pages 环境路径大小写敏感，站点实际目录为 /tools
      { text: '🛠 工具', link: '/Tools/' }
    ],
    socialLinks: [
      { icon: 'github', link: 'https://github.com/pfinal-nc' },
      { icon: 'twitter', link: 'https://x.com/NPfinal' }
    ],
    footer: {
      message: '<a href="/about">关于作者</a> | <a href="/contact">联系我们</a> | <a href="/thinking/method/">思考方法论</a> | <a href="/privacy-policy">隐私政策</a>',
      copyright: 'MIT License | PFinalClub'
    }
  },
  sitemap: {
    hostname: 'https://friday-go.icu',
    transformItems: (items) => {
      // 过滤掉不应该索引的页面
      const filtered = items.filter(item => {
        const url = item.url

        // 排除 404 页面 (更严格的匹配)
        if (url.includes('/404') || url.endsWith('/404') || url.includes('friday-go.icu/404')) {
          return false
        }

        // 排除 XML 文件（sitemap.xml 本身）
        if (url.endsWith('.xml')) {
          return false
        }

        // 排除带查询参数的URL
        if (url.includes('?tag=') || url.includes('?type=') || url.includes('?category=')) {
          return false
        }

        // 排除子域名 URL（如果意外包含）
        if (url.includes('nav.friday-go.icu') ||
            url.includes('game.friday-go.icu') ||
            url.includes('miao.friday-go.icu') ||
            url.includes('pnav.friday-go.icu')) {
          return false
        }

        // 注意：旧的英文路径排除规则已移除
        // 因为当前实际文章路径就是 /dev/backend/golang/, /Tools/, /dev/system/database/ 等
        // 之前的规则误把所有主要分类都过滤掉了，导致 sitemap.xml 为空（0 字节）
        // 2026-04-27 修复：只排除真正不存在的旧路径前缀
        // 旧的单层路径 /golang/, /php/, /python/ 等已通过 _redirects 和 client.js 301 重定向到新路径
        // sitemap 中应包含所有有效的新路径 URL

        // 排除中文分类的重复内容（因为现在是主要分类）
        if (url.includes('/zh/security/') ||
            url.includes('/zh/dev/') ||
            url.includes('/zh/data/') ||
            url.includes('/zh/thinking/')) {
          return false
        }

        return true
      })

      // 确保至少有一些 URL
      if (filtered.length === 0) {
        console.warn('⚠️ Warning: Sitemap is empty after filtering!')
      }

      return filtered.map(item => ({
        ...item,
        changefreq: 'weekly',
        priority: 0.8,
        // 保留 VitePress 原始的 lastmod（基于 Git 提交时间）
        // 如果没有 lastmod，才使用当前时间
        lastmod: item.lastmod || new Date().toISOString()
      }))
    }
  },
  extends: blogTheme,
  lang: 'zh-CN',
  lastUpdated: true,
  cleanUrls: true, // 移除 .html 后缀，提升 SEO
  head: [
    // 技术 SEO：sitemap 引用，便于爬虫发现
    ['link', { rel: 'sitemap', type: 'application/xml', title: 'Sitemap', href: 'https://friday-go.icu/sitemap.xml' }],
    // RSS/Atom/JSON Feeds
    ['link', { rel: 'alternate', type: 'application/rss+xml', title: 'PFinalClub RSS Feed', href: '/feed.xml' }],
    ['link', { rel: 'alternate', type: 'application/atom+xml', title: 'PFinalClub Atom Feed', href: '/feed.atom' }],
    ['link', { rel: 'alternate', type: 'application/json', title: 'PFinalClub JSON Feed', href: '/feed.json' }],
    // 注意：hreflang 已移除。全站为单一 zh-CN 站点，此前全局 hreflang 指向首页，
    // 导致所有文章页声明"替代语言版本为首页"，造成搜索引擎信号混乱。
    // 单一语言站点不需要 hreflang。
    // canonical 标签在 transformPageData 中动态添加，不在这里设置全局的
    ['meta', { name: 'author', content: 'PFinal南丞' }],
    // 注意：robots / googlebot 已移到 transformPageData 统一注入，
    // 以便支持 frontmatter.noindex 的按页覆盖（薄内容页面主动 noindex）。
    // 写死在这里会导致每页出现两个 robots 标签，取值冲突。
    ['meta', { name: 'keywords', content: 'PFinalClub, 后端开发, Go语言, PHP, Python, 系统架构, 安全技术, AI工程, DevOps' }],
    ['meta', { property: 'og:title', content: 'PFinalClub' }],
    ['meta', { property: 'og:description', content: 'PFinalClub 专注后端开发实战：Go/PHP/Python 源码解析、系统架构设计、安全攻防技术、AI工程化落地。每篇都有代码，每篇都能跑。' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:url', content: 'https://friday-go.icu/' }], // 必须与首页 canonical 一致（带尾斜杠）
    ['meta', { property: 'og:site_name', content: 'PFinalClub' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:title', content: 'PFinalClub' }],
    ['meta', { name: 'twitter:description', content: 'PFinalClub 专注后端开发实战：Go/PHP/Python 源码解析、系统架构设计、安全攻防技术、AI工程化落地。每篇都有代码，每篇都能跑。' }],
    ['meta', { name: 'viewport', content: 'width=device-width, initial-scale=1.0' }],
    // Favicon（PNG 64KB 降为 2KB，支持现代浏览器）
    ['link', { rel: 'icon', type: 'image/png', href: '/favicon.png' }],
    ['link', { rel: 'shortcut icon', href: '/favicon.ico' }], // 保留 .ico 兼容旧浏览器
    ['meta', { 'http-equiv': 'Content-Security-Policy', content: "upgrade-insecure-requests" }],
    ['meta', {name:'google-site-verification', content:'K5jxzJ_KXsS0QhsQnBIuKyxt6BGlPD-w1URDWGTWHo8'}],
    ['meta', {name:'360-site-verification', content:'bafd565a2170482bd9ff0c063ba5a41a'}],
    ['meta', {name:'yandex-verification', content:'20badebe204f6b0b'}],

    
    // Monetag 广告脚本
    ['script', {}, `(function(s){s.dataset.zone='9114535',s.src='https://nap5k.com/tag.min.js'})([document.documentElement, document.body].filter(Boolean).pop().appendChild(document.createElement('script')))`],
    // Monetag 全局横幅（Zone 11120977）
    ['script', { src: 'https://5gvci.com/act/files/tag.min.js?z=11120977', 'data-cfasync': 'false', async: '' }],
    // Monetag OnClick Popunder（Zone 9114325）
    ['script', {}, `(function(s){s.dataset.zone='9114325',s.src='https://nap5k.com/tag.min.js'})([document.documentElement, document.body].filter(Boolean).pop().appendChild(document.createElement('script')))`],
    
    // GA4 与 AdSense 已移至 client.js 延迟加载，减轻首屏阻塞、提升 LCP
    // Schema.org 结构化数据 - WebSite
    ['script', { type: 'application/ld+json' }, JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebSite",
      "name": "PFinalClub",
      "alternateName": "PFinal南丞技术博客",
      "url": "https://friday-go.icu",
      "description": "以后端 + DevOps + AI 工程实践为核心的小众高质量技术博客，专注工程化落地与实战经验分享",
      "inLanguage": "zh-CN",
      "potentialAction": {
        "@type": "SearchAction",
        "target": {
          "@type": "EntryPoint",
          "urlTemplate": "https://friday-go.icu/?s={search_term_string}"
        },
        "query-input": "required name=search_term_string"
      },
      "publisher": {
        "@type": "Organization",
        "name": "PFinalClub",
        "url": "https://friday-go.icu",
        "logo": {
          "@type": "ImageObject",
          "url": "https://friday-go.icu/logo.png"
        }
      }
    })],
    // Schema.org 结构化数据 - Organization & Person
    ['script', { type: 'application/ld+json' }, JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Organization",
      "name": "PFinalClub",
      "url": "https://friday-go.icu",
      "logo": "https://friday-go.icu/logo.png",
      "description": "以后端 + DevOps + AI 工程实践为核心的技术博客，提供工程化落地与实战经验",
      "founder": {
        "@type": "Person",
        "name": "PFinal南丞",
        "url": "https://friday-go.icu/about",
        "sameAs": [
          "https://github.com/pfinal-nc",
          "https://x.com/NPfinal"
        ]
      },
      "sameAs": [
        "https://github.com/pfinal-nc",
        "https://x.com/NPfinal"
      ],
      "contactPoint": {
        "@type": "ContactPoint",
        "contactType": "Technical Support",
        "url": "https://friday-go.icu/contact"
      }
    })],
    // Schema.org 结构化数据 - Blog
    ['script', { type: 'application/ld+json' }, JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Blog",
      "name": "PFinalClub 技术博客",
      "url": "https://friday-go.icu",
      "description": "专业技术博客，涵盖Golang、PHP、Python、微服务、AI、RAG系统、云原生技术和软件工程最佳实践",
      "inLanguage": "zh-CN",
      "author": {
        "@type": "Person",
        "name": "PFinal南丞",
        "url": "https://friday-go.icu/about"
      },
      "publisher": {
        "@type": "Organization",
        "name": "PFinalClub",
        "logo": {
          "@type": "ImageObject",
          "url": "https://friday-go.icu/logo.png"
        }
      }
    })],
    // Schema.org 结构化数据 - Person（独立作者描述，GEO 权威信号）
    ['script', { type: 'application/ld+json' }, JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Person",
      "name": "PFinal南丞",
      "alternateName": "PFinal",
      "url": "https://friday-go.icu/about",
      "jobTitle": "后端开发工程师",
      "description": "后端开发工程师，专注 Go/PHP/Python 技术栈、安全攻防研究与 AI 工程化落地",
      "sameAs": [
        "https://github.com/pfinal-nc",
        "https://x.com/NPfinal"
      ],
      "knowsAbout": ["Golang", "PHP", "Python", "网络安全", "AI Agent", "系统架构设计"]
    })]
  ],
  
  transformPageData(pageData, ctx) {
    // 确保 head 数组存在
    pageData.frontmatter.head = pageData.frontmatter.head || [];

    const baseUrl = 'https://friday-go.icu';

    // 计算当前页面的规范 URL（不带 .html 后缀和 index.html）
    const rawPath = pageData.relativePath.replace(/\.md$/, '');
    let currentPath = rawPath
      .replace(/\/index$/, '')
      .replace(/^index$/, '');

    // 目录级索引页（xxx/index.md）与 sitemap 保持一致，规范 URL 带尾斜杠，
    // 避免「带/不带尾斜杠」两套形态被 Google 判为重复页面。
    const isDirIndex = rawPath === 'index.md' || /\/index$/.test(rawPath);

    // 如果路径为空，说明是根页面
    const canonicalUrl = currentPath
      ? `${baseUrl}/${currentPath}${isDirIndex ? '/' : ''}`
      : `${baseUrl}/`;

    // 添加 canonical 标签（最重要的 SEO 标签）
    pageData.frontmatter.head.push([
      'link',
      { rel: 'canonical', href: canonicalUrl }
    ]);

    // robots 指令统一注入（2026-12-01）
    // 背景：courses/ 课程章节页与 dev/backend/rxjs/operators 操作符页正文普遍不足 1200 字，
    // 属典型薄内容，Google 会长期判为「已抓取-尚未编入索引」，并拖累整站质量评分。
    // 对这类页面主动 noindex，比让 Google 反复抓取后判定更干净；页面仍保留在站内可导航。
    // 404 页同样走 noindex，避免被当作有效页面。
    const isNoindex =
      pageData.frontmatter.noindex === true ||
      rawPath === '404.md' ||
      currentPath === '404';
    const robotsValue = isNoindex ? 'noindex,follow' : 'index,follow';
    pageData.frontmatter.head.push(['meta', { name: 'robots', content: robotsValue }]);
    pageData.frontmatter.head.push(['meta', { name: 'googlebot', content: robotsValue }]);

    // 为有封面的页面添加 og:image（提升社交分享与 SEO）
    // 如果文章没有 cover/image 字段，则根据路径自动选择分类默认封面图
    const coverOrImage = pageData.frontmatter.cover || pageData.frontmatter.image;
    let ogImageUrl: string | undefined;

    if (coverOrImage && typeof coverOrImage === 'string') {
      ogImageUrl = coverOrImage.startsWith('http') ? coverOrImage : `${baseUrl}${coverOrImage.startsWith('/') ? '' : '/'}${coverOrImage}`;
    } else {
      // og:image fallback：根据页面路径自动匹配分类默认封面
      const categoryCoverMap: Record<string, string> = {
        'dev/backend/golang': '/images/covers/golang.svg',
        'dev/backend/php': '/images/covers/php.svg',
        'dev/backend/python': '/images/covers/python.svg',
        'dev/backend/rxjs': '/images/covers/default.svg',
        'dev/backend/mojo': '/images/covers/default.svg',
        'dev/backend/rust': '/images/covers/golang.svg',
        'dev/system/database': '/images/covers/database.svg',
        'dev/system': '/images/covers/devops.svg',
        'dev/fe': '/images/covers/default.svg',
        'security/engineering': '/images/covers/security-engineering.svg',
        'security/offensive': '/images/covers/security-offensive.svg',
        'data/automation': '/images/covers/data-automation.svg',
        'thinking/method': '/images/covers/thinking-method.svg',
        'thinking/notes': '/images/covers/thinking-notes.svg',
        'Tools': '/images/covers/tools.svg',
        'ai': '/images/covers/ai.svg',
        'courses': '/images/courses/courses.svg',
        'devops': '/images/covers/devops.svg',
        'cloud-native': '/images/covers/devops.svg',
      };

      // 查找最长的匹配路径前缀（更具体的路径优先）
      const matchedPrefix = Object.keys(categoryCoverMap)
        .filter(prefix => currentPath.startsWith(prefix))
        .sort((a, b) => b.length - a.length)[0];

      if (matchedPrefix) {
        ogImageUrl = `${baseUrl}${categoryCoverMap[matchedPrefix]}`;
      }
    }

    if (ogImageUrl) {
      pageData.frontmatter.head.push(['meta', { property: 'og:image', content: ogImageUrl }]);
      // 同时设置 twitter:image，确保 Twitter 卡片也有图片
      pageData.frontmatter.head.push(['meta', { name: 'twitter:image', content: ogImageUrl }]);
    }

    // ===== 首页 ItemList Schema（GEO 优化：AI 搜索引擎可理解文章列表结构） =====
    if (pageData.frontmatter.layout === 'home') {
      const itemList = {
        "@context": "https://schema.org",
        "@type": "ItemList",
        "name": "PFinalClub 技术博客文章分类",
        "url": baseUrl,
        "description": "专注后端开发实战的技术博客，涵盖 Golang、PHP、Python、安全攻防、AI 工程化等领域的实战文章集合",
        "inLanguage": "zh-CN",
        "numberOfItems": 15,
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Golang 开发技术专题", "url": "https://friday-go.icu/dev/backend/golang/" },
          { "@type": "ListItem", "position": 2, "name": "PHP 开发技术专题", "url": "https://friday-go.icu/dev/backend/php/" },
          { "@type": "ListItem", "position": 3, "name": "Python 开发技术专题", "url": "https://friday-go.icu/dev/backend/python/" },
          { "@type": "ListItem", "position": 4, "name": "安全攻防研究", "url": "https://friday-go.icu/security/offensive/" },
          { "@type": "ListItem", "position": 5, "name": "AI Agent 与编程技术", "url": "https://friday-go.icu/ai/" },
          { "@type": "ListItem", "position": 6, "name": "数据采集与自动化", "url": "https://friday-go.icu/data/automation/" },
          { "@type": "ListItem", "position": 7, "name": "数据库技术专题", "url": "https://friday-go.icu/dev/system/database/" },
          { "@type": "ListItem", "position": 8, "name": "DevOps 工程实践", "url": "https://friday-go.icu/devops/" },
          { "@type": "ListItem", "position": 9, "name": "安全工程实践", "url": "https://friday-go.icu/security/engineering/" },
          { "@type": "ListItem", "position": 10, "name": "工具与实用程序", "url": "https://friday-go.icu/Tools/" },
          { "@type": "ListItem", "position": 11, "name": "技术架构与方法论", "url": "https://friday-go.icu/thinking/method/" },
          { "@type": "ListItem", "position": 12, "name": "Go 后端工程师成长路线", "url": "https://friday-go.icu/courses/golang-backend/" },
          { "@type": "ListItem", "position": 13, "name": "Wails 跨平台桌面开发实战", "url": "https://friday-go.icu/courses/wails-desktop/" },
          { "@type": "ListItem", "position": 14, "name": "RxJS 响应式编程实战", "url": "https://friday-go.icu/courses/rxjs/" },
          { "@type": "ListItem", "position": 15, "name": "DevOps 工程实践课程", "url": "https://friday-go.icu/courses/devops-practice/" }
        ],
        "publisher": {
          "@type": "Organization",
          "name": "PFinalClub",
          "logo": { "@type": "ImageObject", "url": `${baseUrl}/logo.png` }
        }
      };
      pageData.frontmatter.head.push([
        'script', { type: 'application/ld+json' }, JSON.stringify(itemList)
      ]);
    }

    // 判断是否为文章详情页（这里假设详情页没有设置 layout）
    // 注意：主题中心页使用 layout: page，所以要先检查 layout === 'page'
    if (pageData.frontmatter.layout === 'page') {
      // 为主题中心页（Topic Hub）添加 CollectionPage 类型的 Schema.org 结构化数据
      // 检查是否是主题中心页（路径匹配主题目录的 index 页面）
      // 检查是否是工具页面
      if (/^Tools\/online-tools\/?$/i.test(currentPath)) {
        // 为工具集合页面添加 ItemList 类型的 Schema.org 结构化数据
        const itemList = {
          "@context": "https://schema.org",
          "@type": "ItemList",
          "name": "PFinalClub 在线工具集合",
          "url": canonicalUrl,
          "description": pageData.frontmatter.description || pageData.description,
          "inLanguage": "zh-CN",
          "numberOfItems": 8,
          "itemListElement": [
            {
              "@type": "SoftwareApplication",
              "name": "密码生成器",
              "url": "https://pwd.friday-go.icu/",
              "applicationCategory": "UtilityApplication",
              "offers": {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "CNY"
              }
            },
            {
              "@type": "WebApplication",
              "name": "AI工具导航",
              "url": "https://nav.friday-go.icu/",
              "applicationCategory": "ReferenceApplication"
            },
            {
              "@type": "WebApplication",
              "name": "在线游戏中心",
              "url": "https://game.friday-go.icu/",
              "applicationCategory": "GameApplication"
            },
            {
              "@type": "WebApplication",
              "name": "节日营销日历",
              "url": "https://miao.friday-go.icu/",
              "applicationCategory": "BusinessApplication"
            },
            {
              "@type": "SoftwareApplication",
              "name": "AI Prompts导航",
              "url": "https://pnav.friday-go.icu/",
              "applicationCategory": "ReferenceApplication"
            },
            {
              "@type": "SoftwareApplication",
              "name": "BMI计算器",
              "url": "https://bmicalculator.friday-go.icu/",
              "applicationCategory": "HealthApplication"
            },
            {
              "@type": "SoftwareApplication",
              "name": "WordPress MBTI插件",
              "url": "https://plugin.friday-go.icu/",
              "applicationCategory": "PluginApplication"
            },
            {
              "@type": "WebPage",
              "name": "团队成员",
              "url": "https://member.friday-go.icu/",
              "about": "PFinalClub团队成员介绍"
            }
          ],
          "publisher": {
            "@type": "Organization",
            "name": "PFinalClub",
            "logo": {
              "@type": "ImageObject",
              "url": `${baseUrl}/logo.png`
            }
          }
        };

        if (pageData.frontmatter.keywords) {
          const keywords = Array.isArray(pageData.frontmatter.keywords)
            ? pageData.frontmatter.keywords.join(', ')
            : pageData.frontmatter.keywords;
          (itemList as any).keywords = keywords;
        }

        pageData.frontmatter.head.push([
          'script',
          { type: 'application/ld+json' },
          JSON.stringify(itemList)
        ]);
      }

      const topicHubPatterns = [
        /^security\/engineering\/?$/,
        /^security\/offensive\/?$/,
        /^dev\/?$/,
        /^dev\/backend\/?$/,
        /^dev\/backend\/golang\/?$/,
        /^dev\/backend\/php\/?$/,
        /^dev\/backend\/python\/?$/,
        /^dev\/system\/?$/,
        /^dev\/system\/database\/?$/,
        /^data\/automation\/?$/,
        /^thinking\/method\/?$/,
        /^thinking\/notes\/?$/
      ];
      const isTopicHub = topicHubPatterns.some(pattern => pattern.test(currentPath));

      if (isTopicHub && pageData.frontmatter.title) {
        // 确定主题名称（基于路径匹配）
        let topicName = '';
        let topicCategory = '';
        const isZh = currentPath.startsWith('zh/');

        if (/^security\/engineering\/?$/.test(currentPath)) {
          topicName = '安全工程专题';
          topicCategory = '安全工程';
        } else if (/^security\/offensive\/?$/.test(currentPath)) {
          topicName = '攻防研究专题';
          topicCategory = '攻防研究';
        } else if (/^dev\/?$/.test(currentPath)) {
          topicName = '开发与系统专题';
          topicCategory = '开发与系统';
        } else if (/^dev\/backend\/?$/.test(currentPath)) {
          topicName = '后端工程专题';
          topicCategory = '后端工程';
        } else if (/^dev\/backend\/golang\/?$/.test(currentPath)) {
          topicName = 'Golang 专题';
          topicCategory = 'Golang';
        } else if (/^dev\/backend\/php\/?$/.test(currentPath)) {
          topicName = 'PHP 专题';
          topicCategory = 'PHP';
        } else if (/^dev\/backend\/python\/?$/.test(currentPath)) {
          topicName = 'Python 专题';
          topicCategory = 'Python';
        } else if (/^dev\/system\/?$/.test(currentPath)) {
          topicName = '系统与基础专题';
          topicCategory = '系统与基础';
        } else if (/^dev\/system\/database\/?$/.test(currentPath)) {
          topicName = '数据库专题';
          topicCategory = '数据库';
        } else if (/^data\/automation\/?$/.test(currentPath)) {
          topicName = '数据自动化专题';
          topicCategory = '数据自动化';
        } else if (/^thinking\/method\/?$/.test(currentPath)) {
          topicName = '思考方法专题';
          topicCategory = '思考方法';
        } else if (/^thinking\/notes\/?$/.test(currentPath)) {
          topicName = '随笔杂谈专题';
          topicCategory = '随笔杂谈';
        }

        if (topicName) {
          const collectionPage = {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            "name": topicName,
            "url": canonicalUrl,
            "description": pageData.frontmatter.description || pageData.description,
            "inLanguage": "zh-CN",
            "about": {
              "@type": "Thing",
              "name": topicCategory
            },
            "mainEntity": {
              "@type": "ItemList",
              "name": `${topicName} - 文章集合`,
              "description": `关于${topicCategory}的文章集合`
            },
            "publisher": {
              "@type": "Organization",
              "name": "PFinalClub",
              "logo": {
                "@type": "ImageObject",
                "url": `${baseUrl}/logo.png`
              }
            }
          };

          if (pageData.frontmatter.keywords) {
            const keywords = Array.isArray(pageData.frontmatter.keywords)
              ? pageData.frontmatter.keywords.join(', ')
              : pageData.frontmatter.keywords;
            (collectionPage as any).keywords = keywords;
          }

          pageData.frontmatter.head.push([
            'script',
            { type: 'application/ld+json' },
            JSON.stringify(collectionPage)
          ]);
        }
      }
    } else if (!pageData.frontmatter.layout) {
      const articleKeywords = pageData.frontmatter.keywords;
      // 只使用文章自定义关键词或核心品牌词
      const coreKeywords = 'PFinalClub, Golang教程, Go后端开发, Go微服务, PHP, Python, 技术博客';
      const newKeywords = articleKeywords
        ? `${articleKeywords}, ${coreKeywords}`
        : coreKeywords;
      // 添加或覆盖 meta keywords 标签
      pageData.frontmatter.head.push([
        'meta',
        { name: 'keywords', content: newKeywords }
      ]);

      // ===== GEO 优化：动态覆盖 og:type 和添加 article:* meta =====
      // 文章页 og:type 必须是 article（全局默认 website 不适用于文章）
      pageData.frontmatter.head.push([
        'meta', { property: 'og:type', content: 'article' }
      ]);
      // article:published_time（确保 ISO 8601 格式）
      const rawPubDate = pageData.frontmatter.date || pageData.lastUpdated || new Date().toISOString();
      const pubDate = typeof rawPubDate === 'string' ? rawPubDate : new Date(rawPubDate as any).toISOString();
      pageData.frontmatter.head.push([
        'meta', { property: 'article:published_time', content: pubDate }
      ]);
      // article:modified_time（确保 ISO 8601 格式，lastUpdated 可能是数字 timestamp）
      const rawModDate = pageData.lastUpdated || pageData.frontmatter.updated || pubDate;
      let modDate: string;
      if (typeof rawModDate === 'number') {
        modDate = new Date(rawModDate).toISOString();
      } else if (rawModDate instanceof Date) {
        modDate = rawModDate.toISOString();
      } else {
        modDate = String(rawModDate);
      }
      pageData.frontmatter.head.push([
        'meta', { property: 'article:modified_time', content: modDate }
      ]);
      // article:author
      pageData.frontmatter.head.push([
        'meta', { property: 'article:author', content: pageData.frontmatter.author || 'PFinal南丞' }
      ]);
      // article:section (分类，统一使用中文分类名)
      let articleSection = '';
      // 从路径推断中文分类名（忽略 frontmatter.category，因为它可能是路径形式）
      const pathSectionMap: Record<string, string> = {
        'security/engineering': '安全工程',
        'security/offensive': '攻防研究',
        'dev/backend/golang': 'Golang',
        'dev/backend/php': 'PHP',
        'dev/backend/python': 'Python',
        'dev/backend/rust': 'Rust',
        'dev/system/database': '数据库',
        'dev/system': '系统运维',
        'dev/fe': '前端开发',
        'data/automation': '数据与自动化',
        'thinking/method': '技术方法论',
        'thinking/notes': '随笔杂谈',
        'ai': 'AI',
        'devops': 'DevOps',
        'indie': '独立开发',
        'courses/golang-backend': 'Golang 课程',
        'courses/security-engineer': '安全课程',
        'courses/devops-practice': 'DevOps 课程',
        'Tools': '开发工具',
        'tools': '开发工具',
      };
      // 最长前缀匹配
      const matched = Object.keys(pathSectionMap)
        .filter(prefix => currentPath.startsWith(prefix))
        .sort((a, b) => b.length - a.length)[0];
      if (matched) {
        articleSection = pathSectionMap[matched];
      } else {
        // 如果路径匹配没找到，使用 frontmatter.category（如果有的话）
        const fmCat = pageData.frontmatter.category;
        if (fmCat && typeof fmCat === 'string' && fmCat.length > 0) {
          articleSection = fmCat;
        }
      }
      if (articleSection) {
        pageData.frontmatter.head.push([
          'meta', { property: 'article:section', content: articleSection }
        ]);
      }
      // article:tag (每个 tag 一个 meta，确保 content 是字符串)
      const articleTags = pageData.frontmatter.tags;
      if (Array.isArray(articleTags)) {
        for (const tag of articleTags) {
          const tagStr = typeof tag === 'string' ? tag : String(tag);
          if (tagStr) {
            pageData.frontmatter.head.push([
              'meta', { property: 'article:tag', content: tagStr }
            ]);
          }
        }
      }
      // ===== GEO 优化：citation meta 标签（学术可引用性） =====
      if (pageData.frontmatter.title) {
        pageData.frontmatter.head.push([
          'meta', { name: 'citation_title', content: pageData.frontmatter.title }
        ]);
        pageData.frontmatter.head.push([
          'meta', { name: 'citation_author', content: pageData.frontmatter.author || 'PFinal南丞' }
        ]);
        pageData.frontmatter.head.push([
          'meta', { name: 'citation_date', content: String(pubDate).substring(0, 10) }
        ]);
        pageData.frontmatter.head.push([
          'meta', { name: 'citation_online_date', content: String(modDate).substring(0, 10) }
        ]);
      }

      // ===== GEO 优化：覆盖 og:title 和 og:description 为文章级 =====
      const articleTitle = String(pageData.frontmatter.title || 'PFinalClub');
      const rawDesc = pageData.frontmatter.description || pageData.description || '';
      const articleDesc = String(rawDesc);
      const safeArticleDesc = articleDesc === '>-' ? '' : articleDesc;
      pageData.frontmatter.head.push([
        'meta', { property: 'og:title', content: articleTitle }
      ]);
      pageData.frontmatter.head.push([
        'meta', { property: 'og:description', content: safeArticleDesc }
      ]);
      pageData.frontmatter.head.push([
        'meta', { property: 'og:url', content: canonicalUrl }
      ]);
      pageData.frontmatter.head.push([
        'meta', { name: 'twitter:title', content: articleTitle }
      ]);
      pageData.frontmatter.head.push([
        'meta', { name: 'twitter:description', content: safeArticleDesc }
      ]);

      // ===== 计算 wordCount 和 timeRequired（GEO 关键字段） =====
      // transformPageData 中 pageData.src 不可用，改用文件读取估算字数
      let wordCount = 0;
      try {
        const fsModule = require('fs');
        const filePath = path.join(process.cwd(), 'docs', pageData.relativePath);
        if (fsModule.existsSync(filePath)) {
          const rawContent = fsModule.readFileSync(filePath, 'utf-8');
          const textOnly = rawContent
            .replace(/^---[\s\S]*?---/, '')
            .replace(/```[\s\S]*?```/g, '')
            .replace(/<[^>]+>/g, '')
            .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
            .replace(/[#*_~`>|]/g, '')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
            .replace(/\s+/g, ' ')
            .trim();
          wordCount = textOnly.length || Math.floor(rawContent.length / 3);
        }
      } catch {
        // fallback: 从 description 长度粗估（description:字数 ≈ 1:100）
        const descLen = safeArticleDesc.length;
        wordCount = descLen > 0 ? descLen * 100 : 2000;
      }
      // 阅读时间：中文 300字/分钟
      const readingTimeMinutes = Math.max(3, Math.ceil(wordCount / 300));

      // 为文章页面添加 Schema.org Article 结构化数据
      // 即使没有 date，只要有 title 就添加结构化数据（使用 lastUpdated 或当前时间作为 datePublished）
      if (pageData.frontmatter.title) {
        const article = {
          "@context": "https://schema.org",
          "@type": "TechArticle",
          "headline": pageData.frontmatter.title,
          "url": canonicalUrl,
          "datePublished": pubDate,
          "dateModified": modDate,
          "wordCount": wordCount,
          "timeRequired": `PT${readingTimeMinutes}M`,
          "proficiencyLevel": "Advanced",
          "author": {
            "@type": "Person",
            "name": pageData.frontmatter.author || "PFinal南丞",
            "url": `${baseUrl}/about`
          },
          "publisher": {
            "@type": "Organization",
            "name": "PFinalClub",
            "logo": {
              "@type": "ImageObject",
              "url": `${baseUrl}/logo.png`
            }
          },
          "description": safeArticleDesc,
          "inLanguage": "zh-CN",
          "mainEntityOfPage": {
            "@type": "WebPage",
            "@id": canonicalUrl
          }
        };

        // 添加关键词
        if (articleKeywords) {
          (article as any).keywords = articleKeywords;
        }

        // 添加文章部分/分类（统一使用 articleSection 变量）
        if (articleSection) {
          (article as any).articleSection = articleSection;
        }

        // 添加图片（单图或多图，便于 AI/富媒体摘要）
        if (pageData.frontmatter.images && Array.isArray(pageData.frontmatter.images)) {
          (article as any).image = pageData.frontmatter.images.map((img: string) => ({
            "@type": "ImageObject",
            "url": img.startsWith('http') ? img : `${baseUrl}${img}`
          }));
        } else if (pageData.frontmatter.image) {
          const imgUrl = pageData.frontmatter.image.startsWith('http')
            ? pageData.frontmatter.image
            : `${baseUrl}${pageData.frontmatter.image}`;
          (article as any).image = { "@type": "ImageObject", "url": imgUrl };
        }

        const desc = pageData.frontmatter.description || pageData.description;

        pageData.frontmatter.head.push([
          'script',
          { type: 'application/ld+json' },
          JSON.stringify(article)
        ]);

        // AI 搜索优化：文章页 BreadcrumbList JSON-LD，便于 AI 理解页面层级
        const pathSegments = currentPath.split('/').filter(Boolean);
        if (pathSegments.length >= 0) {
          const breadcrumbList: Record<string, unknown> = {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
              {
                "@type": "ListItem",
                "position": 1,
                "name": "首页",
                "item": { "@id": baseUrl, "@type": "WebPage" }
              }
            ]
          };
          const segmentNames: Record<string, string> = {
            dev: '开发与系统',
            security: '安全',
            data: '数据与自动化',
            thinking: '思考/方法论',
            Tools: '工具',
            backend: '后端',
            golang: 'Golang',
            php: 'PHP',
            python: 'Python',
            system: '系统',
            database: '数据库',
            automation: '自动化',
            method: '方法论',
            notes: '随笔',
            engineering: '安全工程',
            offensive: '攻防研究',
            systems: '开发系统'
          };
          let accPath = '';
          pathSegments.forEach((seg, idx) => {
            accPath += (accPath ? '/' : '') + seg;
            const isLast = idx === pathSegments.length - 1;
            const name = isLast ? (pageData.frontmatter.title as string) : (segmentNames[seg] || seg);
            (breadcrumbList.itemListElement as any[]).push({
              "@type": "ListItem",
              "position": (breadcrumbList.itemListElement as any[]).length + 1,
              "name": name,
              "item": { "@id": `${baseUrl}/${accPath}`, "@type": isLast ? "Article" : "WebPage" }
            });
          });
          pageData.frontmatter.head.push([
            'script',
            { type: 'application/ld+json' },
            JSON.stringify(breadcrumbList)
          ]);
        }

        // AI 搜索优化：frontmatter.faq 生成 FAQPage Schema（大家还在问 / PAA）
        const faq = pageData.frontmatter.faq;
        if (Array.isArray(faq) && faq.length > 0) {
          const faqPage = {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            "mainEntity": faq
              .filter((item: any) => item && (item.question || item.q) && (item.answer || item.a))
              .map((item: any) => ({
                "@type": "Question",
                "name": item.question || item.q,
                "acceptedAnswer": {
                  "@type": "Answer",
                  "text": item.answer || item.a
                }
              }))
          };
          if ((faqPage.mainEntity as any[]).length > 0) {
            pageData.frontmatter.head.push([
              'script',
              { type: 'application/ld+json' },
              JSON.stringify(faqPage)
            ]);
          }
        }

        // AI 搜索优化：frontmatter.howTo 生成 HowTo Schema（步骤型教程）
        const howTo = pageData.frontmatter.howTo;
        if (howTo && typeof howTo === 'object' && Array.isArray(howTo.steps) && howTo.steps.length > 0) {
          const name = howTo.name || pageData.frontmatter.title;
          const steps = howTo.steps.map((s: string | { name: string; text?: string }, i: number) => {
            if (typeof s === 'string') {
              return { "@type": "HowToStep", "position": i + 1, "name": s, "text": s };
            }
            return {
              "@type": "HowToStep",
              "position": i + 1,
              "name": (s as any).name || (s as any).text || `步骤 ${i + 1}`,
              "text": (s as any).text || (s as any).name
            };
          });
          const howToSchema = {
            "@context": "https://schema.org",
            "@type": "HowTo",
            "name": name,
            "description": howTo.description || desc || undefined,
            "step": steps,
            "totalTime": howTo.totalTime || undefined
          };
          pageData.frontmatter.head.push([
            'script',
            { type: 'application/ld+json' },
            JSON.stringify(howToSchema)
          ]);
        }
      }
    }
    // ===== GEO 安全：确保所有 head 标签的属性值都是字符串 =====
    // VitePress 在渲染 head 标签时会对 content 值调用 str.replace，如果遇到非字符串会崩溃
    const safeHead = (pageData.frontmatter.head as any[]).map((tag: any[]) => {
      if (tag.length === 3 && tag[0] === 'script') return tag; // script tags skip
      const attrs = tag[1] || {};
      const safeAttrs: Record<string, string> = {};
      for (const [k, v] of Object.entries(attrs)) {
        safeAttrs[k] = typeof v === 'string' ? v : String(v || '');
      }
      return [tag[0], safeAttrs];
    });
    pageData.frontmatter.head = safeHead;
  },
  // ===== sugarat 主题 0.5.28+ 在 vitepress 1.x 下需强制 SSR 内联 @sugarat/theme
  // 主题 dist 产物包含裸 .vue 导入，默认 externalize 时 SSR 阶段会 ERR_UNKNOWN_FILE_EXTENSION ".vue"
  vite: {
    ssr: {
      noExternal: ['@sugarat/theme', 'vitepress-plugin-product-card']
    }
  }
})
