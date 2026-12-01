import{_ as s,c as a,o as e,a6 as p}from"./chunks/framework.B5rgnJXo.js";const h=JSON.parse('{"title":"PHP配置文件详解","description":"PHP配置文件详解","frontmatter":{"title":"PHP配置文件详解","date":"2022-07-04T13:36:42.000Z","tags":["php"],"description":"PHP配置文件详解","author":"PFinal南丞","keywords":["php","配置文件","详解","编程","web开发","服务器配置","PHP配置","PHP服务器","PHP性能","PHP安全","PHP会话","PHP调试"],"recommend":"后端工程","head":[["link",{"rel":"canonical","href":"https://friday-go.icu/dev/backend/php/PHP配置文件详解"}],["meta",{"name":"robots","content":"index,follow"}],["meta",{"name":"googlebot","content":"index,follow"}],["meta",{"property":"og:image","content":"https://friday-go.icu/images/covers/php.svg"}],["meta",{"name":"twitter:image","content":"https://friday-go.icu/images/covers/php.svg"}],["meta",{"name":"keywords","content":"php,配置文件,详解,编程,web开发,服务器配置,PHP配置,PHP服务器,PHP性能,PHP安全,PHP会话,PHP调试, PFinalClub, Golang教程, Go后端开发, Go微服务, PHP, Python, 技术博客"}],["meta",{"property":"og:type","content":"article"}],["meta",{"property":"article:published_time","content":"2022-07-04T13:36:42.000Z"}],["meta",{"property":"article:modified_time","content":"2026-06-12T07:42:34.000Z"}],["meta",{"property":"article:author","content":"PFinal南丞"}],["meta",{"property":"article:section","content":"PHP"}],["meta",{"property":"article:tag","content":"php"}],["meta",{"name":"citation_title","content":"PHP配置文件详解"}],["meta",{"name":"citation_author","content":"PFinal南丞"}],["meta",{"name":"citation_date","content":"2022-07-04"}],["meta",{"name":"citation_online_date","content":"2026-06-12"}],["meta",{"property":"og:title","content":"PHP配置文件详解"}],["meta",{"property":"og:description","content":"PHP配置文件详解"}],["meta",{"property":"og:url","content":"https://friday-go.icu/dev/backend/php/PHP配置文件详解"}],["meta",{"name":"twitter:title","content":"PHP配置文件详解"}],["meta",{"name":"twitter:description","content":"PHP配置文件详解"}],["script",{"type":"application/ld+json"},"{\\"@context\\":\\"https://schema.org\\",\\"@type\\":\\"TechArticle\\",\\"headline\\":\\"PHP配置文件详解\\",\\"url\\":\\"https://friday-go.icu/dev/backend/php/PHP配置文件详解\\",\\"datePublished\\":\\"2022-07-04T13:36:42.000Z\\",\\"dateModified\\":\\"2026-06-12T07:42:34.000Z\\",\\"wordCount\\":900,\\"timeRequired\\":\\"PT3M\\",\\"proficiencyLevel\\":\\"Advanced\\",\\"author\\":{\\"@type\\":\\"Person\\",\\"name\\":\\"PFinal南丞\\",\\"url\\":\\"https://friday-go.icu/about\\"},\\"publisher\\":{\\"@type\\":\\"Organization\\",\\"name\\":\\"PFinalClub\\",\\"logo\\":{\\"@type\\":\\"ImageObject\\",\\"url\\":\\"https://friday-go.icu/logo.png\\"}},\\"description\\":\\"PHP配置文件详解\\",\\"inLanguage\\":\\"zh-CN\\",\\"mainEntityOfPage\\":{\\"@type\\":\\"WebPage\\",\\"@id\\":\\"https://friday-go.icu/dev/backend/php/PHP配置文件详解\\"},\\"keywords\\":[\\"php\\",\\"配置文件\\",\\"详解\\",\\"编程\\",\\"web开发\\",\\"服务器配置\\",\\"PHP配置\\",\\"PHP服务器\\",\\"PHP性能\\",\\"PHP安全\\",\\"PHP会话\\",\\"PHP调试\\"],\\"articleSection\\":\\"PHP\\"}"],["script",{"type":"application/ld+json"},"{\\"@context\\":\\"https://schema.org\\",\\"@type\\":\\"BreadcrumbList\\",\\"itemListElement\\":[{\\"@type\\":\\"ListItem\\",\\"position\\":1,\\"name\\":\\"首页\\",\\"item\\":{\\"@id\\":\\"https://friday-go.icu\\",\\"@type\\":\\"WebPage\\"}},{\\"@type\\":\\"ListItem\\",\\"position\\":2,\\"name\\":\\"开发与系统\\",\\"item\\":{\\"@id\\":\\"https://friday-go.icu/dev\\",\\"@type\\":\\"WebPage\\"}},{\\"@type\\":\\"ListItem\\",\\"position\\":3,\\"name\\":\\"后端\\",\\"item\\":{\\"@id\\":\\"https://friday-go.icu/dev/backend\\",\\"@type\\":\\"WebPage\\"}},{\\"@type\\":\\"ListItem\\",\\"position\\":4,\\"name\\":\\"PHP\\",\\"item\\":{\\"@id\\":\\"https://friday-go.icu/dev/backend/php\\",\\"@type\\":\\"WebPage\\"}},{\\"@type\\":\\"ListItem\\",\\"position\\":5,\\"name\\":\\"PHP配置文件详解\\",\\"item\\":{\\"@id\\":\\"https://friday-go.icu/dev/backend/php/PHP配置文件详解\\",\\"@type\\":\\"Article\\"}}]}"]]},"headers":[],"relativePath":"dev/backend/php/PHP配置文件详解.md","filePath":"dev/backend/php/PHP配置文件详解.md","lastUpdated":1781250154000}'),i={name:"dev/backend/php/PHP配置文件详解.md"};function t(l,n,o,c,r,P){return e(),a("div",{"data-pagefind-body":!0},n[0]||(n[0]=[p(`<h1 id="php配置文件详解" tabindex="-1">PHP配置文件详解 <a class="header-anchor" href="#php配置文件详解" aria-label="Permalink to &quot;PHP配置文件详解&quot;">​</a></h1><div class="language- vp-adaptive-theme"><button title="Copy Code" class="copy"></button><span class="lang"></span><pre class="shiki shiki-themes github-light github-dark vp-code" tabindex="0"><code><span class="line"><span>; 避免PHP信息暴露在http头中</span></span>
<span class="line"><span>expose_php = Off</span></span>
<span class="line"><span>; 避免暴露php调用mysql的错误信息</span></span>
<span class="line"><span>display_errors = Off</span></span>
<span class="line"><span>; 在关闭display_errors后开启PHP错误日志（路径在php-fpm.conf中配置）</span></span>
<span class="line"><span>log_errors = On</span></span>
<span class="line"><span>; 设置PHP的扩展库路径</span></span>
<span class="line"><span>extension_dir = &quot;/usr/local/php7/lib/php/extensions/no-debug-non-zts-20141001/&quot;</span></span>
<span class="line"><span>; 设置PHP的opcache和mysql动态库</span></span>
<span class="line"><span>zend_extension=opcache.so</span></span>
<span class="line"><span>extension=mysqli.so</span></span>
<span class="line"><span>extension=pdo_mysql.so</span></span>
<span class="line"><span>; 设置PHP的时区</span></span>
<span class="line"><span>date.timezone = PRC</span></span>
<span class="line"><span>; 开启opcache</span></span>
<span class="line"><span>[opcache]</span></span>
<span class="line"><span>; Determines if Zend OPCache is enabled</span></span>
<span class="line"><span>opcache.enable=1</span></span>
<span class="line"><span>;  设置PHP脚本允许访问的目录（需要根据实际情况配置）</span></span>
<span class="line"><span>;open_basedir = /usr/share/nginx/html;</span></span>
<span class="line"><span></span></span>
<span class="line"><span>;;;;;;;;;;;;;;;; </span></span>
<span class="line"><span>; File Uploads ; </span></span>
<span class="line"><span>;;;;;;;;;;;;;;;; </span></span>
<span class="line"><span>file_uploads = On ; 是否允许HTTP方式文件上载 </span></span>
<span class="line"><span>;upload_tmp_dir = ; 用于HTTP上载的文件的临时目录（未指定则使用系统默认） </span></span>
<span class="line"><span>upload_max_filesize = 2M ; 上载文件的最大许可大小</span></span>
<span class="line"><span>post_max_size = 128M</span></span>
<span class="line"><span>upload_max_filesize = 128M</span></span>
<span class="line"><span>; 这两个设置一样即可，可以更大但要注意超时</span></span>
<span class="line"><span>max_execution_time = 30</span></span>
<span class="line"><span>max_input_time = 600</span></span>
<span class="line"><span>memory_limit = 32M</span></span>
<span class="line"><span></span></span>
<span class="line"><span>; 上传大文件 </span></span>
<span class="line"><span></span></span>
<span class="line"><span>; Fopen wrappers ; </span></span>
<span class="line"><span>;;;;;;;;;;;;;;;;;; </span></span>
<span class="line"><span>allow_url_fopen = On ; 是否允许把URLs当作http:.. 或把文件当作ftp:...</span></span>
<span class="line"><span></span></span>
<span class="line"><span>[Debugger] </span></span>
<span class="line"><span>debugger.host = localhost </span></span>
<span class="line"><span>debugger.port = 7869 </span></span>
<span class="line"><span>debugger.enabled = False</span></span>
<span class="line"><span></span></span>
<span class="line"><span>[Session] </span></span>
<span class="line"><span>session.save_handler = files ; 用于保存/取回数据的控制方式 </span></span>
<span class="line"><span>session.save_path = C:\\win\\temp ; 在 save_handler 设为文件时传给控制器的参数， </span></span>
<span class="line"><span>; 这是数据文件将保存的路径。 </span></span>
<span class="line"><span>session.use_cookies = 1 ; 是否使用cookies </span></span>
<span class="line"><span>session.name = PHPSESSID </span></span>
<span class="line"><span>; 用在cookie里的session的名字 </span></span>
<span class="line"><span>session.auto_start = 0 ; 在请求启动时初始化session </span></span>
<span class="line"><span>session.cookie_lifetime = 0 ; 为按秒记的cookie的保存时间， </span></span>
<span class="line"><span>; 或为0时，直到浏览器被重启 </span></span>
<span class="line"><span>session.cookie_path = / ; cookie的有效路径 </span></span>
<span class="line"><span>session.cookie_domain = ; cookie的有效域 </span></span>
<span class="line"><span>session.serialize_handler = php ; 用于连接数据的控制器 </span></span>
<span class="line"><span>; php是 PHP 的标准控制器。 </span></span>
<span class="line"><span>session.gc_probability = 1 ; 按百分比的&#39;garbage collection（碎片整理）&#39;进程 </span></span>
<span class="line"><span>; 在每次 session 初始化的时候开始的可能性。 </span></span>
<span class="line"><span>session.gc_maxlifetime = 1440 ; 在这里数字所指的秒数后，保存的数据将被视为 </span></span>
<span class="line"><span>; &#39;碎片(garbage)&#39;并由gc 进程清理掉。 </span></span>
<span class="line"><span>session.referer_check = ; 检查 HTTP引用以使额外包含于URLs中的ids无效 </span></span>
<span class="line"><span>session.entropy_length = 0 ; 从文件中读取多少字节 </span></span>
<span class="line"><span>session.entropy_file = ; 指定这里建立 session id </span></span>
<span class="line"><span>; session.entropy_length = 16 </span></span>
<span class="line"><span>; session.entropy_file = /dev/urandom </span></span>
<span class="line"><span>session.cache_limiter = nocache ; 设为{nocache,private,public},以决定 HTTP 的 </span></span>
<span class="line"><span>; 缓存问题 </span></span>
<span class="line"><span>session.cache_expire = 180 ; 文档在 n 分钟后过时 </span></span>
<span class="line"><span>session.use_trans_sid = 1 ; 使用过渡性的 sid 支持，若编译时许可了 </span></span>
<span class="line"><span>; --enable-trans-sid </span></span>
<span class="line"><span>url_rewriter.tags = &quot; a=href,area=href,frame=src,input=src,form=fakeentry&quot;</span></span></code></pre></div><h2 id="相关阅读" tabindex="-1">相关阅读 <a class="header-anchor" href="#相关阅读" aria-label="Permalink to &quot;相关阅读&quot;">​</a></h2><ul><li>[PHP 生成器 - 使用指南](/dev/backend/php/PHP 大杀器之生成器)</li><li><a href="/dev/backend/php/PHP之异步处理">PHP 异步处理 - 使用指南</a></li><li><a href="/dev/backend/php/php-8-4-new-features">PHP 8.4 新特性详解：属性钩子、非对称可见性与更多</a></li></ul>`,4)]))}const m=s(i,[["render",t]]);export{h as __pageData,m as default};
