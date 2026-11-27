/**
 * 知识库 - 功能逻辑（行为层）
 * 负责所有交互逻辑：目录树、搜索、渲染、主题切换等
 */
(function () {
    'use strict';

    /* ========================================
       全局状态管理
       ======================================== */
    const AppState = {
        currentNote: null,       // 当前展示的笔记对象
        searchQuery: '',         // 搜索关键词
        darkMode: false,         // 暗黑模式状态
        expandedCategories: [],  // 展开的分类列表
        activeTag: null,         // 当前选中的标签
        searchDebounceTimer: null // 搜索防抖定时器
    };

    /* ========================================
       DOM 元素缓存
       ======================================== */
    const DOM = {
        progressBar: document.getElementById('progress-bar'),
        sidebar: document.getElementById('sidebar'),
        sidebarToggle: document.getElementById('sidebar-toggle'),
        sidebarOverlay: document.getElementById('sidebar-overlay'),
        searchInput: document.getElementById('search-input'),
        searchClear: document.getElementById('search-clear'),
        searchResults: document.getElementById('search-results'),
        searchResultsCount: document.getElementById('search-results-count'),
        searchResultsList: document.getElementById('search-results-list'),
        searchResultsClose: document.getElementById('search-results-close'),
        themeToggle: document.getElementById('theme-toggle'),
        tree: document.getElementById('tree'),
        noteCount: document.getElementById('note-count'),
        tagFilter: document.getElementById('tag-filter'),
        contentArea: document.getElementById('content-area'),
        welcome: document.getElementById('welcome'),
        article: document.getElementById('article'),
        toc: document.getElementById('toc'),
        tocList: document.getElementById('toc-list'),
        backToTop: document.getElementById('back-to-top'),
        notification: document.getElementById('notification'),
        hljsLightTheme: document.getElementById('hljs-light-theme'),
        hljsDarkTheme: document.getElementById('hljs-dark-theme'),
        modeBadge: document.getElementById('mode-badge'),
        newNoteBtn: document.getElementById('btn-new-note'),
        btnRestart: document.getElementById('btn-restart'),
        btnStop: document.getElementById('btn-stop'),
        bootOverlay: document.getElementById('boot-overlay'),
        bootSpinner: document.getElementById('boot-spinner'),
        bootText: document.getElementById('boot-text'),
        bootDetail: document.getElementById('boot-detail'),
        bootRetry: document.getElementById('boot-retry'),
        editorPanel: document.getElementById('editor-panel'),
        editorTitle: document.getElementById('editor-title'),
        editorCategory: document.getElementById('editor-category'),
        editorTags: document.getElementById('editor-tags'),
        editorBody: document.getElementById('editor-body'),
        editorPath: document.getElementById('editor-path'),
        editorSave: document.getElementById('editor-save'),
        editorCancel: document.getElementById('editor-cancel'),
        editorInsertImage: document.getElementById('editor-insert-image'),
        imgCtl: document.getElementById('img-ctl'),
        editorWysiwyg: document.getElementById('editor-wysiwyg'),
        editorSourceWrap: document.getElementById('editor-source-wrap'),
        editorSourcePreview: document.getElementById('editor-source-preview'),
        tabWysiwyg: document.getElementById('tab-wysiwyg'),
        tabSource: document.getElementById('tab-source'),
        categoryList: document.getElementById('category-list')
    };

    /* ========================================
       初始化
       ======================================== */
    async function init() {
        // 恢复持久化状态
        restoreState();

        // 加载笔记数据
        //   http/https -> 读取服务端 notes/*.md（真实文件，可编辑保存）
        //   file://     -> 回落到 data.js 内嵌数据（只读）
        await KB.init();
        updateModeBadge();
        populateCategoryList();

        // 加载失败时给出明确提示，而不是留下白屏
        if (KB.mode === 'error') {
            showBootError(KB.error);
            bindBootRetry();
            return;
        }
        hideBootOverlay();
        if (KB.failedCount && KB.failedCount > 0) {
            showNotification('有 ' + KB.failedCount + ' 篇笔记读取失败，已跳过');
        }

        // 渲染目录树和标签
        renderTree();
        renderTagFilter();
        updateNoteCount();

        // 配置 marked
        configureMarked();

        // 配置 mermaid
        configureMermaid();

        // 绑定事件
        bindEvents();

        // 应用主题
        applyTheme();

        // 根据URL hash尝试打开笔记
        if (window.location.hash) {
            var noteId = window.location.hash.slice(1);
            var note = KB.notes.find(function (n) { return n.id === noteId; });
            if (note) {
                openNote(note);
                return;
            }
        }

        // 默认打开第一篇笔记
        if (KB.notes && KB.notes.length > 0) {
            openNote(KB.notes[0]);
        }
    }

    /* ========================================
       状态持久化
       ======================================== */
    function restoreState() {
        // 恢复暗黑模式
        var savedDarkMode = localStorage.getItem('kb-dark-mode');
        AppState.darkMode = savedDarkMode === 'true';

        // 恢复展开的分类
        var savedExpanded = localStorage.getItem('kb-expanded-categories');
        if (savedExpanded) {
            try {
                AppState.expandedCategories = JSON.parse(savedExpanded);
            } catch (e) {
                AppState.expandedCategories = [];
            }
        }

        // 如果没有保存过，默认全部展开
        if (AppState.expandedCategories.length === 0) {
            var categories = getCategories();
            AppState.expandedCategories = categories;
        }
    }

    function saveExpandedCategories() {
        localStorage.setItem('kb-expanded-categories', JSON.stringify(AppState.expandedCategories));
    }

    function saveDarkMode() {
        localStorage.setItem('kb-dark-mode', AppState.darkMode.toString());
    }

    /* ========================================
       目录树渲染
       ======================================== */
    function getCategories() {
        var cats = [];
        var seen = {};
        KB.notes.forEach(function (note) {
            if (!seen[note.category]) {
                seen[note.category] = true;
                cats.push(note.category);
            }
        });

        // 默认顺序沿用服务端返回的笔记顺序（文件名升序）。
        // 配置了 category_order 时，按用户指定的分类顺序排在前面，
        // 未列出的分类仍保持原来的相对顺序。
        var configured = KB.meta && KB.meta.categoryOrder;
        if (configured) {
            var rank = Object.create(null);
            String(configured).split(/[|,;]/).forEach(function (name) {
                var key = name.trim();
                if (key && !(key in rank)) rank[key] = Object.keys(rank).length;
            });
            if (Object.keys(rank).length > 0) {
                var baseIndex = Object.create(null);
                cats.forEach(function (name, index) { baseIndex[name] = index; });
                cats.sort(function (a, b) {
                    var ra = (a in rank) ? rank[a] : Number.MAX_VALUE;
                    var rb = (b in rank) ? rank[b] : Number.MAX_VALUE;
                    if (ra !== rb) return ra - rb;
                    return baseIndex[a] - baseIndex[b];
                });
            }
        }

        return cats;
    }

    function getNotesByCategory(category) {
        return KB.notes.filter(function (note) { return note.category === category; });
    }

    function renderTree() {
        var categories = getCategories();
        var html = '';

        categories.forEach(function (category) {
            var isExpanded = AppState.expandedCategories.indexOf(category) !== -1;
            var notes = getNotesByCategory(category);

            // 标签筛选：只显示包含当前激活标签的笔记
            if (AppState.activeTag) {
                notes = notes.filter(function (note) {
                    return note.tags && note.tags.indexOf(AppState.activeTag) !== -1;
                });
            }

            // 如果当前分类下没有匹配的笔记，跳过该分类
            if (notes.length === 0) return;

            html += '<div class="tree-category">';
            html += '<div class="tree-category-header' + (isExpanded ? '' : ' collapsed') + '" data-category="' + escapeHtml(category) + '">';
            html += '<span class="tree-category-arrow">▼</span>';
            html += '<span class="tree-category-name">' + escapeHtml(category) + '</span>';
            html += '<span class="tree-category-count">' + notes.length + '</span>';
            html += '</div>';
            html += '<div class="tree-items' + (isExpanded ? '' : ' collapsed') + '" style="max-height:' + (isExpanded ? notes.length * 40 + 'px' : '0') + '">';

            notes.forEach(function (note) {
                var isActive = AppState.currentNote && AppState.currentNote.id === note.id;
                html += '<div class="tree-item' + (isActive ? ' active' : '') + '" data-note-id="' + escapeHtml(note.id) + '">';
                html += '<span class="tree-item-title">' + escapeHtml(note.title) + '</span>';
                html += '</div>';
            });

            html += '</div></div>';
        });

        DOM.tree.innerHTML = html;
    }

    function toggleCategory(category) {
        var idx = AppState.expandedCategories.indexOf(category);
        if (idx !== -1) {
            AppState.expandedCategories.splice(idx, 1);
        } else {
            AppState.expandedCategories.push(category);
        }
        saveExpandedCategories();
        renderTree();
    }

    function updateNoteCount() {
        var count = KB.notes ? KB.notes.length : 0;
        DOM.noteCount.textContent = count + ' 篇';
    }

    /* ========================================
       标签筛选
       ======================================== */
    function renderTagFilter() {
        var tagMap = {};
        KB.notes.forEach(function (note) {
            if (note.tags) {
                note.tags.forEach(function (tag) {
                    tagMap[tag] = (tagMap[tag] || 0) + 1;
                });
            }
        });

        // 按出现次数排序
        var tags = Object.keys(tagMap).sort(function (a, b) {
            return tagMap[b] - tagMap[a];
        });

        var html = '';
        tags.forEach(function (tag) {
            var isActive = AppState.activeTag === tag;
            html += '<button class="tag-chip' + (isActive ? ' active' : '') + '" data-tag="' + escapeHtml(tag) + '">';
            html += escapeHtml(tag);
            html += '</button>';
        });

        DOM.tagFilter.innerHTML = html;
    }

    function filterByTag(tag) {
        if (AppState.activeTag === tag) {
            AppState.activeTag = null;
        } else {
            AppState.activeTag = tag;
        }
        renderTagFilter();
        renderTree();
    }

    /* ========================================
       Markdown 渲染管道
       ======================================== */
    var headingCounter = 0; // 全局标题计数器，用于生成唯一ID

    function configureMarked() {
        if (typeof marked === 'undefined') return;

        // 使用 marked.use() 扩展渲染器（marked v15+ API）
        marked.use({
            // extensions for inline tokens (marked v15+)
            extensions: [
                {
                    name: 'highlight',
                    level: 'inline',
                    start: (src) => src.indexOf('=='),
                    tokenizer: (src) => {
                        var match = src.match(/^==([^\n]+?)==/);
                        if (match) {
                            return {
                                type: 'highlight',
                                raw: match[0],
                                text: match[1]
                            };
                        }
                    },
                    renderer: (token) => {
                        return '<mark class="md-highlight">' + token.text + '</mark>';
                    }
                }
            ],
            // 代码块渲染：高亮 + 复制按钮 + 语言标签
            renderer: {
                code: function (codeObj) {
                    // 兼容 marked v15（参数为对象）和旧版（参数为字符串）
                    var code, language;
                    if (typeof codeObj === 'object' && codeObj !== null) {
                        code = codeObj.text || '';
                        language = codeObj.lang || '';
                    } else {
                        code = codeObj;
                        language = arguments[1] || '';
                    }

                    // Mermaid 图表特殊处理
                    if (language === 'mermaid') {
                        return '<div class="mermaid-wrapper"><div class="mermaid">' + escapeHtml(code) + '</div></div>';
                    }

                    // 代码高亮
                    var highlighted = '';
                    if (typeof hljs !== 'undefined' && language && hljs.getLanguage(language)) {
                        try {
                            highlighted = hljs.highlight(code, { language: language }).value;
                        } catch (e) {
                            highlighted = escapeHtml(code);
                        }
                    } else if (typeof hljs !== 'undefined') {
                        try {
                            highlighted = hljs.highlightAuto(code).value;
                        } catch (e) {
                            highlighted = escapeHtml(code);
                        }
                    } else {
                        highlighted = escapeHtml(code);
                    }

                    var langLabel = language ? '<span class="code-lang-label">' + escapeHtml(language) + '</span>' : '';
                    var copyBtn = '<button class="code-copy-btn" title="复制代码">复制</button>';

                    return '<pre>' + langLabel + copyBtn + '<code class="hljs' + (language ? ' language-' + language : '') + '">' + highlighted + '</code></pre>';
                },

                // 标题渲染：添加id用于目录跳转
                heading: function (headingObj) {
                    // 兼容 marked v15（参数为对象）和旧版（参数为字符串, 数字）
                    var text, level;
                    if (typeof headingObj === 'object' && headingObj !== null) {
                        // v15+: headingObj = {tokens, depth}
                        text = this.parser ? this.parser.parseInline(headingObj.tokens) : (headingObj.text || '');
                        level = headingObj.depth;
                    } else {
                        text = headingObj;
                        level = arguments[1];
                    }
                    headingCounter++;
                    var slug = 'heading-' + headingCounter;
                    return '<h' + level + ' id="' + slug + '">' + text + '</h' + level + '>';
                }
            },
            gfm: { tasks: true },
            breaks: false
        });
    }

    /* mermaid 有 3.2MB —— 改为按需懒加载：
       只有真正打开含图表的笔记时才下载，首屏不再为它买单。 */
    var mermaidPromise = null;

    function ensureMermaid() {
        if (mermaidPromise) return mermaidPromise;
        mermaidPromise = new Promise(function (resolve, reject) {
            if (typeof mermaid !== 'undefined') { configureMermaid(); resolve(true); return; }
            var s = document.createElement('script');
            s.src = 'assets/mermaid.min.js';
            s.onload = function () { configureMermaid(); resolve(true); };
            s.onerror = function () { reject(new Error('mermaid 加载失败')); };
            document.head.appendChild(s);
        });
        return mermaidPromise;
    }

    function configureMermaid() {
        if (typeof mermaid === 'undefined') return;
        mermaid.initialize({
            startOnLoad: false,
            theme: AppState.darkMode ? 'dark' : 'default',
            securityLevel: 'loose',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
        });
    }

    /* Markdown -> HTML：KaTeX 预处理 -> marked 解析 -> KaTeX 后处理 */
    function renderMarkdown(protectedData) {
        var html = '';
        if (typeof marked !== 'undefined') {
            html = marked.parse(protectedData.content);
        } else {
            html = '<pre>' + escapeHtml(protectedData.content) + '</pre>';
        }
        return renderKaTeX(html, protectedData.katexBlocks, protectedData.katexInlines);
    }

    /* KaTeX 预处理：在 marked 解析前保护公式 */
    function protectKaTeX(content) {
        var katexBlocks = [];
        var katexInlines = [];

        // 【关键】单次扫描，「代码块优先」消费：
        //   代码块 / 行内代码的匹配分支排在公式分支之前，
        //   所以 bash 里的 $$（PID 变量）、$1 $2、$PATH 会被整段原样保留，
        //   不会被误判成数学公式 —— 这正是旧实现会破坏代码块的原因。
        content = content.replace(
            /```[\s\S]*?```|`[^`\n]*`|\$\$[\s\S]*?\$\$|\$([^\$\n]+?)\$/g,
            function (match, inlineFormula) {
                // 代码块或行内代码 —— 原样返回
                if (match.charAt(0) === '`') return match;

                // 块级公式 $$...$$
                if (match.slice(0, 2) === '$$') {
                    katexBlocks.push(match.slice(2, -2));
                    return '%%KATEX_BLOCK_' + (katexBlocks.length - 1) + '%%';
                }

                // 行内公式 $...$
                var f = String(inlineFormula).trim();
                // 含中文的行内内容几乎不可能是公式（中文公式请用 $$...$$ 块级）
                if (/[\u4e00-\u9fa5]/.test(f)) return match;
                // 纯数字 / 金额区间（$100 到 $250）—— 不是公式
                if (/^[\d\s.,\uff0c]+$/.test(f)) return match;
                // 纯标识符（$PATH、$HOME）—— 更可能是 shell 变量
                if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(f)) return match;

                katexInlines.push(inlineFormula);
                return '%%KATEX_INLINE_' + (katexInlines.length - 1) + '%%';
            }
        );

        return { content: content, katexBlocks: katexBlocks, katexInlines: katexInlines };
    }

    /* KaTeX 后处理：渲染占位符 */
    function renderKaTeX(html, katexBlocks, katexInlines) {
        if (typeof katex === 'undefined') return html;

        // 渲染块级公式
        katexBlocks.forEach(function (formula, idx) {
            try {
                var rendered = katex.renderToString(formula.trim(), {
                    displayMode: true,
                    throwOnError: false,
                    strict: false
                });
                html = html.replace('%%KATEX_BLOCK_' + idx + '%%', '<div class="katex-display">' + rendered + '</div>');
            } catch (e) {
                html = html.replace('%%KATEX_BLOCK_' + idx + '%%', '<code class="katex-error">$$' + escapeHtml(formula) + '$$</code>');
            }
        });

        // 渲染行内公式
        katexInlines.forEach(function (formula, idx) {
            try {
                var rendered = katex.renderToString(formula.trim(), {
                    displayMode: false,
                    throwOnError: false,
                    strict: false
                });
                html = html.replace('%%KATEX_INLINE_' + idx + '%%', rendered);
            } catch (e) {
                html = html.replace('%%KATEX_INLINE_' + idx + '%%', '<code class="katex-error">$' + escapeHtml(formula) + '$</code>');
            }
        });

        return html;
    }

    /* 完整渲染管道 */
    function renderNote(note) {
        // 0. 重置标题计数器
        headingCounter = 0;

        // 1. KaTeX 预处理
        var protectedData = protectKaTeX(note.content);

        // 2~3. Markdown 解析 + KaTeX 后处理
        var html = renderMarkdown(protectedData);

        // 4. 构建文章元信息
        var metaHtml = '<div class="article-meta">';
        metaHtml += '<h1>' + escapeHtml(note.title) + '</h1>';
        metaHtml += '<div class="article-meta-info">';
        metaHtml += '<span>' + escapeHtml(note.category) + '</span>';
        metaHtml += '<span>更新于 ' + escapeHtml(note.updateTime) + '</span>';
        metaHtml += '</div>';
        if (KB.mode === 'api' && note.path) {
            if (KB.canWrite()) {
                metaHtml += '<button class="article-edit-btn" id="btn-edit-note" title="编辑这篇笔记">✏️ 编辑</button>';
            }
        }
        if (note.tags && note.tags.length > 0) {
            metaHtml += '<div class="article-tags">';
            note.tags.forEach(function (tag) {
                metaHtml += '<span class="article-tag">' + escapeHtml(tag) + '</span>';
            });
            metaHtml += '</div>';
        }
        metaHtml += '</div>';

        // 正文单独包一层容器：这样「直接编辑」只作用于正文，
        // 不会把标题 / 分类 / 标签这些元信息也变成可编辑内容。
        DOM.article.innerHTML = metaHtml + '<div id="md-body">' + html + '</div>';

        // 编辑按钮
        var editBtn = DOM.article.querySelector('#btn-edit-note');
        if (editBtn) {
            editBtn.addEventListener('click', function () { openEditor(note); });
        }

        // 5.1 为任务列表项添加class（marked不会自动添加）
        var taskListItems = DOM.article.querySelectorAll('li:has(input[type="checkbox"])');
        taskListItems.forEach(function(li) {
            li.classList.add('task-list-item');
        });

        // 6. Mermaid 渲染
        renderMermaidDiagrams();

        // 7. 生成文章目录
        generateTOC();

        // 8. 绑定代码复制按钮
        bindCodeCopyButtons();

        // 9. 绑定任务列表点击事件
        bindTaskListEvents(note.id);
    }

    /* ========================================
       任务列表点击交互
       ======================================== */
    function bindTaskListEvents(noteId) {
        var checkboxes = DOM.article.querySelectorAll('.task-list-item input[type="checkbox"]');

        checkboxes.forEach(function (checkbox, index) {
                // 用任务文本的哈希做 key，而不是数组下标 ——
                // 否则在上方插入/删除一个任务会让下面所有勾选状态整体错位。
                var li = checkbox.closest('.task-list-item');
                var tKey = taskKey(noteId, li ? li.textContent.trim() : String(index));

                // 恢复保存的状态
                var savedState = getTaskState(noteId, tKey);
            if (savedState !== null) {
                checkbox.checked = savedState;
                updateTaskItemStyle(checkbox);
            }

            // 添加点击事件
            checkbox.addEventListener('click', function (e) {
                e.stopPropagation();

                // 注意：checkbox 的勾选状态在 click 事件派发「之前」就已由浏览器切换，
                // 这里再手动取反会正好抵消掉（旧版 bug），所以只做样式与持久化。
                updateTaskItemStyle(checkbox);

                // 保存状态到localStorage
                saveTaskState(noteId, tKey, checkbox.checked);

                // 显示提示
                showNotification(checkbox.checked ? '✓ 已完成' : '○ 标记为未完成');
            });

            // 启用checkbox
            checkbox.disabled = false;
            checkbox.style.cursor = 'pointer';
            checkbox.style.opacity = '1';
        });
    }

    function updateTaskItemStyle(checkbox) {
        var li = checkbox.closest('.task-list-item');
        if (li) {
            if (checkbox.checked) {
                li.style.textDecoration = 'line-through';
                li.style.color = 'var(--text-tertiary)';
                li.style.opacity = '0.7';
            } else {
                li.style.textDecoration = 'none';
                li.style.color = 'var(--text-primary)';
                li.style.opacity = '1';
            }
        }
    }

    /* 任务勾选状态：key = 笔记 id + 任务文本哈希 */
    function taskKey(noteId, text) {
        var h = 5381;
        var s = String(text == null ? '' : text).trim();
        for (var i = 0; i < s.length; i++) {
            h = ((h << 5) + h + s.charCodeAt(i)) | 0;
        }
        return 'kb-task-' + noteId + '-' + (h >>> 0).toString(36);
    }

    function saveTaskState(noteId, tKey, isChecked) {
        var key = 'kb-task-' + noteId;
        var states = {};
        try { states = JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) { states = {}; }
        states[tKey] = isChecked;
        try { localStorage.setItem(key, JSON.stringify(states)); } catch (e) { }
    }

    function getTaskState(noteId, tKey) {
        var key = 'kb-task-' + noteId;
        var states = {};
        try { states = JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) { states = {}; }
        return Object.prototype.hasOwnProperty.call(states, tKey) ? states[tKey] : null;
    }

    /* Mermaid 图表渲染 */
    async function renderMermaidDiagrams() {
        return renderMermaidIn(DOM.article);
    }

    async function renderMermaidIn(root) {
        var mermaidElements = root.querySelectorAll('.mermaid');
        if (mermaidElements.length === 0) return;

        // 先把源码存下来并放一个占位，避免渲染库加载期间看起来是空白
        for (var p = 0; p < mermaidElements.length; p++) {
            var pe = mermaidElements[p];
            if (!pe.getAttribute('data-src')) pe.setAttribute('data-src', pe.textContent.trim());
            pe.innerHTML = '<div class="mermaid-loading">图表加载中…</div>';
        }

        try {
            await ensureMermaid();
        } catch (e) {
            // 渲染库没加载出来时，至少把源码显示出来，而不是留个空白块
            for (var f = 0; f < mermaidElements.length; f++) {
                var fe = mermaidElements[f];
                fe.innerHTML = '<div class="mermaid-error">图表组件加载失败</div>' +
                               '<pre class="mermaid-fallback"><code>' +
                               escapeHtml(fe.getAttribute('data-src') || '') + '</code></pre>';
            }
            return;
        }
        if (typeof mermaid === 'undefined') return;

        for (var i = 0; i < mermaidElements.length; i++) {
            var el = mermaidElements[i];
            var id = 'mermaid-' + Date.now() + '-' + i;
            // 原始定义在占位前就存进 data-src 了：
            // 渲染成 SVG 后源码就没了，但「直接编辑」需要它反序列化回代码块。
            var code = el.getAttribute('data-src') || '';

            try {
                var result = await mermaid.render(id, code);
                el.innerHTML = result.svg;
            } catch (e) {
                el.innerHTML = '<div class="mermaid-error">图表渲染失败：' + escapeHtml(e.message || String(e)) + '</div>';
                el.classList.remove('mermaid');
            }
        }
    }

    /* ========================================
       文章目录（TOC）
       ======================================== */
    function generateTOC() {
        var headings = DOM.article.querySelectorAll('h1, h2, h3, h4');
        var html = '';

        headings.forEach(function (heading, idx) {
            // 跳过元信息中的h1
            if (idx === 0 && heading.closest('.article-meta')) return;

            var level = parseInt(heading.tagName.charAt(1));
            if (level > 4) return;

            var text = heading.textContent;
            var id = heading.id || ('toc-heading-' + idx);

            if (!heading.id) {
                heading.id = id;
            }

            html += '<li class="toc-item">';
            html += '<a class="toc-link" data-level="' + level + '" href="#' + id + '">' + escapeHtml(text) + '</a>';
            html += '</li>';
        });

        DOM.tocList.innerHTML = html;

        // 监听滚动高亮
        setupScrollSpy();
    }

    function setupScrollSpy() {
        var headings = DOM.article.querySelectorAll('h1[id], h2[id], h3[id], h4[id]');

        // 使用 IntersectionObserver 监听标题可见性
        if ('IntersectionObserver' in window) {
            var observer = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    if (entry.isIntersecting) {
                        highlightTOCItem(entry.target.id);
                    }
                });
            }, {
                root: DOM.contentArea,
                rootMargin: '-80px 0px -60% 0px',
                threshold: 0
            });

            headings.forEach(function (heading) {
                observer.observe(heading);
            });
        }
    }

    function highlightTOCItem(headingId) {
        // 移除所有高亮
        var links = DOM.tocList.querySelectorAll('.toc-link');
        links.forEach(function (link) {
            link.classList.remove('active');
        });

        // 高亮当前项
        var activeLink = DOM.tocList.querySelector('.toc-link[href="#' + headingId + '"]');
        if (activeLink) {
            activeLink.classList.add('active');
        }
    }

    /* ========================================
       打开笔记
       ======================================== */
    function openNote(note) {
        AppState.currentNote = note;

        // 显示文章区，隐藏欢迎页
        DOM.welcome.style.display = 'none';
        DOM.article.style.display = 'block';
        DOM.editorPanel.style.display = 'none';
        DOM.toc.style.display = '';

        // 渲染笔记内容
        renderNote(note);

        // 滚动到顶部
        DOM.contentArea.scrollTop = 0;

        // 更新目录树激活状态
        updateTreeActiveState(note.id);

        // 更新URL hash
        window.location.hash = note.id;

        // 关闭搜索结果（并取消还挂着的防抖，避免面板刚关又被旧查询弹回来）
        if (AppState.searchDebounceTimer) {
            clearTimeout(AppState.searchDebounceTimer);
            AppState.searchDebounceTimer = null;
        }
        closeSearchResults();

        // 移动端：关闭侧边栏
        if (window.innerWidth < 768) {
            closeSidebar();
        }
    }

    function updateTreeActiveState(noteId) {
        // 移除所有激活状态
        var items = DOM.tree.querySelectorAll('.tree-item');
        items.forEach(function (item) {
            item.classList.remove('active');
        });

        // 设置当前激活
        var activeItem = DOM.tree.querySelector('.tree-item[data-note-id="' + cssEscape(noteId) + '"]');
        if (activeItem) {
            activeItem.classList.add('active');

            // 确保所属分类展开
            var category = activeItem.closest('.tree-category');
            if (category) {
                var header = category.querySelector('.tree-category-header');
                var catName = header.getAttribute('data-category');
                if (header.classList.contains('collapsed')) {
                    toggleCategory(catName);
                }
            }
        }
    }

    /* ========================================
       全文搜索
       ======================================== */
    function performSearch(query) {
        if (!query || query.trim() === '') {
            closeSearchResults();
            return;
        }

        query = query.trim().toLowerCase();
        var results = [];

        KB.notes.forEach(function (note) {
            var titleMatch = note.title.toLowerCase().indexOf(query) !== -1;
            var tagMatch = note.tags && note.tags.some(function (tag) { return tag.toLowerCase().indexOf(query) !== -1; });
            var contentMatch = note.content.toLowerCase().indexOf(query) !== -1;

            if (titleMatch || tagMatch || contentMatch) {
                var score = 0;
                if (titleMatch) score += 3;
                if (tagMatch) score += 2;
                if (contentMatch) score += 1;

                // 提取内容预览
                var preview = '';
                var lowerContent = note.content.toLowerCase();
                var matchIdx = lowerContent.indexOf(query);
                if (matchIdx !== -1) {
                    var start = Math.max(0, matchIdx - 40);
                    var end = Math.min(note.content.length, matchIdx + query.length + 80);
                    preview = (start > 0 ? '...' : '') + note.content.substring(start, end).replace(/\n/g, ' ') + (end < note.content.length ? '...' : '');
                }

                results.push({
                    note: note,
                    score: score,
                    preview: preview,
                    titleMatch: titleMatch,
                    tagMatch: tagMatch
                });
            }
        });

        // 按相关度排序
        results.sort(function (a, b) { return b.score - a.score; });

        showSearchResults(query, results);
    }

    function showSearchResults(query, results) {
        DOM.searchResultsCount.textContent = '找到 ' + results.length + ' 个结果';

        var html = '';
        if (results.length === 0) {
            html = '<div style="padding:24px;text-align:center;color:var(--text-tertiary);">未找到匹配的笔记</div>';
        } else {
            results.forEach(function (result) {
                var title = highlightText(result.note.title, query);
                var preview = highlightText(result.preview, query);

                html += '<div class="search-result-item" data-note-id="' + escapeHtml(result.note.id) + '">';
                html += '<div class="search-result-category">' + escapeHtml(result.note.category) + '</div>';
                html += '<div class="search-result-title">' + title + '</div>';
                html += '<div class="search-result-preview">' + preview + '</div>';
                html += '</div>';
            });
        }

        DOM.searchResultsList.innerHTML = html;
        DOM.searchResults.style.display = 'flex';
    }

    function highlightText(text, query) {
        if (!text || !query) return escapeHtml(text || '');
        var escaped = escapeHtml(text);
        var escapedQuery = escapeHtml(query);
        var regex = new RegExp('(' + escapedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
        return escaped.replace(regex, '<span class="search-highlight">$1</span>');
    }

    function closeSearchResults() {
        DOM.searchResults.style.display = 'none';
    }

    /* ========================================
       暗黑模式
       ======================================== */
    function toggleDarkMode() {
        AppState.darkMode = !AppState.darkMode;
        applyTheme();
        saveDarkMode();
    }

    function applyTheme() {
        if (AppState.darkMode) {
            document.documentElement.setAttribute('data-theme', 'dark');
            DOM.themeToggle.querySelector('.icon-sun').style.display = 'none';
            DOM.themeToggle.querySelector('.icon-moon').style.display = 'block';
            // 切换代码高亮主题
            DOM.hljsLightTheme.disabled = true;
            DOM.hljsDarkTheme.disabled = false;
        } else {
            document.documentElement.removeAttribute('data-theme');
            DOM.themeToggle.querySelector('.icon-sun').style.display = 'block';
            DOM.themeToggle.querySelector('.icon-moon').style.display = 'none';
            // 切换代码高亮主题
            DOM.hljsLightTheme.disabled = false;
            DOM.hljsDarkTheme.disabled = true;
        }

        // 重新配置 Mermaid 主题
        if (typeof mermaid !== 'undefined') {
            mermaid.initialize({
                startOnLoad: false,
                theme: AppState.darkMode ? 'dark' : 'default',
                securityLevel: 'loose'
            });
        }

        // 如果当前有打开的笔记，重新渲染以更新 Mermaid 图表主题
        if (AppState.currentNote) {
            renderNote(AppState.currentNote);
        }
    }

    /* ========================================
       代码复制
       ======================================== */
    function bindCodeCopyButtons() {
        var copyBtns = DOM.article.querySelectorAll('.code-copy-btn');
        copyBtns.forEach(function (btn) {
            btn.addEventListener('click', function () {
                var pre = btn.closest('pre');
                var code = pre.querySelector('code');
                var text = code.textContent;

                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(text).then(function () {
                        showCopySuccess(btn);
                    }).catch(function () {
                        fallbackCopy(text, btn);
                    });
                } else {
                    fallbackCopy(text, btn);
                }
            });
        });
    }

    function fallbackCopy(text, btn) {
        var textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        try {
            document.execCommand('copy');
            showCopySuccess(btn);
        } catch (e) {
            showNotification('复制失败，请手动复制');
        }
        document.body.removeChild(textarea);
    }

    function showCopySuccess(btn) {
        btn.textContent = '已复制';
        btn.classList.add('copied');
        setTimeout(function () {
            btn.textContent = '复制';
            btn.classList.remove('copied');
        }, 2000);
    }

    /* ========================================
       侧边栏控制
       ======================================== */
    function toggleSidebar() {
        if (window.innerWidth < 768) {
            // 移动端：抽屉模式
            if (DOM.sidebar.classList.contains('open')) {
                closeSidebar();
            } else {
                openSidebar();
            }
        } else {
            // 桌面端：折叠模式
            DOM.sidebar.classList.toggle('collapsed');
        }
    }

    function openSidebar() {
        DOM.sidebar.classList.add('open');
        DOM.sidebar.classList.remove('collapsed');
        DOM.sidebarOverlay.classList.add('open');
    }

    function closeSidebar() {
        DOM.sidebar.classList.remove('open');
        DOM.sidebarOverlay.classList.remove('open');
    }

    /* ========================================
       阅读进度条
       ======================================== */
    function updateProgressBar() {
        var scrollTop = DOM.contentArea.scrollTop;
        var scrollHeight = DOM.contentArea.scrollHeight - DOM.contentArea.clientHeight;
        var progress = scrollHeight > 0 ? (scrollTop / scrollHeight) * 100 : 0;
        DOM.progressBar.style.width = Math.min(100, progress) + '%';
    }

    /* ========================================
       返回顶部
       ======================================== */
    function updateBackToTop() {
        if (DOM.contentArea.scrollTop > 300) {
            DOM.backToTop.classList.add('visible');
        } else {
            DOM.backToTop.classList.remove('visible');
        }
    }

    /* ========================================
       通知提示
       ======================================== */
    var notificationTimer = null;
    function showNotification(message) {
        DOM.notification.textContent = message;
        DOM.notification.style.display = 'block';

        // 强制重排后添加 show 类
        DOM.notification.offsetHeight;
        DOM.notification.classList.add('show');

        if (notificationTimer) clearTimeout(notificationTimer);
        notificationTimer = setTimeout(function () {
            DOM.notification.classList.remove('show');
            setTimeout(function () {
                DOM.notification.style.display = 'none';
            }, 250);
        }, 2500);
    }

    /* ========================================
       事件绑定
       ======================================== */
    function bindEvents() {
        // 侧边栏切换
        DOM.sidebarToggle.addEventListener('click', toggleSidebar);
        DOM.sidebarOverlay.addEventListener('click', closeSidebar);

        // 目录树点击（事件委托）
        DOM.tree.addEventListener('click', function (e) {
            // 分类折叠/展开
            var categoryHeader = e.target.closest('.tree-category-header');
            if (categoryHeader) {
                var cat = categoryHeader.getAttribute('data-category');
                toggleCategory(cat);
                return;
            }

            // 笔记点击
            var treeItem = e.target.closest('.tree-item');
            if (treeItem) {
                var noteId = treeItem.getAttribute('data-note-id');
                var note = KB.notes.find(function (n) { return n.id === noteId; });
                if (note) {
                    openNote(note);
                }
                return;
            }
        });

        // 标签筛选点击（事件委托）
        DOM.tagFilter.addEventListener('click', function (e) {
            var chip = e.target.closest('.tag-chip');
            if (chip) {
                var tag = chip.getAttribute('data-tag');
                filterByTag(tag);
            }
        });

        // 搜索输入
        DOM.searchInput.addEventListener('input', function () {
            var value = DOM.searchInput.value;
            DOM.searchClear.style.display = value ? 'block' : 'none';

            // 防抖搜索
            if (AppState.searchDebounceTimer) {
                clearTimeout(AppState.searchDebounceTimer);
            }
            AppState.searchDebounceTimer = setTimeout(function () {
                performSearch(value);
            }, 300);
        });

        // 搜索清除
        DOM.searchClear.addEventListener('click', function () {
            DOM.searchInput.value = '';
            DOM.searchClear.style.display = 'none';
            closeSearchResults();
        });

        // 点回搜索框时，如果里面还有关键词但结果面板已经关掉，就重新把结果显示出来
        // （否则「点结果 -> 面板关闭 -> 再点搜索框」看起来就像搜索失效了）
        // 注意要同时监听 focus 和 click：点搜索结果不会让输入框失焦，
        // 这时再次点击输入框不会触发 focus，只会有 click。
        function restoreSearchIfNeeded() {
            var v = DOM.searchInput.value.trim();
            if (v && DOM.searchResults.style.display === 'none') {
                performSearch(v);
            }
        }
        DOM.searchInput.addEventListener('focus', restoreSearchIfNeeded);
        DOM.searchInput.addEventListener('click', restoreSearchIfNeeded);

        // 回车立即搜索，不用等 300ms 防抖
        DOM.searchInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (AppState.searchDebounceTimer) {
                    clearTimeout(AppState.searchDebounceTimer);
                    AppState.searchDebounceTimer = null;
                }
                performSearch(DOM.searchInput.value);
            }
        });

        // 搜索结果点击（事件委托）
        DOM.searchResultsList.addEventListener('click', function (e) {
            var item = e.target.closest('.search-result-item');
            if (item) {
                var noteId = item.getAttribute('data-note-id');
                var note = KB.notes.find(function (n) { return n.id === noteId; });
                if (note) {
                    openNote(note);
                }
            }
        });

        // 搜索结果关闭
        DOM.searchResultsClose.addEventListener('click', closeSearchResults);

        // Ctrl+K 快捷键聚焦搜索
        document.addEventListener('keydown', function (e) {
            if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
                e.preventDefault();
                DOM.searchInput.focus();
                DOM.searchInput.select();
                // Ctrl+K 也把上一次的结果重新调出来
                var q = DOM.searchInput.value.trim();
                if (q && DOM.searchResults.style.display === 'none') {
                    performSearch(q);
                }
            }
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                if (editing) saveEditor();
                return;
            }
            if (e.key === 'Escape') {
                if (DOM.imgCtl && DOM.imgCtl.style.display !== 'none') { hideImageCtl(); return; }
                if (editing) { closeEditor(); return; }
                closeSearchResults();
                DOM.searchInput.blur();
            }
        });

        // 暗黑模式切换
        DOM.themeToggle.addEventListener('click', toggleDarkMode);

        // 编辑器
        DOM.editorSave.addEventListener('click', saveEditor);
        DOM.editorCancel.addEventListener('click', closeEditor);
        DOM.tabWysiwyg.addEventListener('click', function () { switchEditorTab('wysiwyg'); });
        DOM.tabSource.addEventListener('click', function () { switchEditorTab('source'); });

        // 新建笔记
        if (DOM.newNoteBtn) DOM.newNoteBtn.addEventListener('click', openNewEditor);

        // 重启 / 停止服务（仅本机）
        if (DOM.btnRestart) DOM.btnRestart.addEventListener('click', function () { controlServer('restart'); });
        if (DOM.btnStop) DOM.btnStop.addEventListener('click', function () { controlServer('stop'); });

        // 点模式徽章可以清除当前会话记住的写令牌
        if (DOM.modeBadge) {
            DOM.modeBadge.addEventListener('click', function () {
                if (!(KB.meta && KB.meta.tokenRequired)) return;
                if (!sessionStorage.getItem('kb-token')) {
                    showNotification('当前会话没有记住令牌');
                    return;
                }
                if (!confirm('清除这个浏览器记住的写令牌？\n下次保存时需要重新输入。')) return;
                KB.forgetToken();
                updateModeBadge();
                showNotification('已清除写令牌，下次保存会重新询问');
            });
        }

        // 直接编辑：输入后把渲染态反序列化回 Markdown，保持源码同步
        // Markdown 快捷输入：行首写 # / - / 1. / > / ``` 后按空格即成形
        DOM.editorWysiwyg.addEventListener('keydown', mdHandleSpaceKey);

        // 源码视图：左边输入，右边实时预览
        DOM.editorBody.addEventListener('input', function () {
            if (!editing || editing.tab !== 'source') return;
            if (editing.previewTimer) clearTimeout(editing.previewTimer);
            editing.previewTimer = setTimeout(renderSourcePreview, 250);
        });

        DOM.editorWysiwyg.addEventListener('input', function (e) {
            if (!editing) return;
            normalizeEditorBlocks();
            mdInline(e);
            if (editing.syncTimer) clearTimeout(editing.syncTimer);
            editing.syncTimer = setTimeout(function () {
                var md = wysiwygToMarkdown();
                if (md !== null) DOM.editorBody.value = md;
            }, 350);
        });
        // 粘贴：图片走上传，纯文本去掉外部样式
        DOM.editorWysiwyg.addEventListener('paste', function (e) {
            var dt = e.clipboardData || window.clipboardData;
            var images = collectImageFiles(dt && dt.files);
            if (images.length > 0) {
                e.preventDefault();
                insertImageFiles(images);
                return;
            }
            e.preventDefault();
            var text = (dt ? dt.getData('text/plain') : '') || '';
            document.execCommand('insertText', false, text);
        });

        // 拖放图片到编辑面板即可上传
        if (DOM.editorPanel) {
            DOM.editorPanel.addEventListener('dragover', function (e) {
                if (!editing) return;
                var types = e.dataTransfer && e.dataTransfer.types;
                if (types && Array.prototype.indexOf.call(types, 'Files') >= 0) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                }
            });
            DOM.editorPanel.addEventListener('drop', function (e) {
                if (!editing) return;
                var images = collectImageFiles(e.dataTransfer && e.dataTransfer.files);
                if (images.length === 0) return;
                e.preventDefault();
                insertImageFiles(images);
            });
        }

        // 工具栏「插入图片」
        if (DOM.editorInsertImage) {
            DOM.editorInsertImage.addEventListener('click', function () {
                if (!editing) return;
                var inp = document.createElement('input');
                inp.type = 'file';
                inp.accept = 'image/*';
                inp.multiple = true;
                inp.onchange = function () {
                    var files = [];
                    for (var i = 0; i < inp.files.length; i++) files.push(inp.files[i]);
                    insertImageFiles(files);
                };
                inp.click();
            });
        }

        // 点图片出现尺寸工具条
        DOM.editorWysiwyg.addEventListener('click', function (e) {
            if (!editing) return;
            var t = e.target;
            if (t && t.tagName === 'IMG') {
                e.preventDefault();
                showImageCtl(t);
            } else {
                hideImageCtl();
            }
        });

        // 尺寸按钮
        if (DOM.imgCtl) {
            DOM.imgCtl.addEventListener('click', function (e) {
                var btn = e.target.closest('.img-ctl-btn');
                if (!btn) return;
                e.preventDefault();
                e.stopPropagation();
                applyImageWidth(btn.getAttribute('data-w') || '');
            });
        }

        // 点到别处或滚动时收起工具条
        document.addEventListener('mousedown', function (e) {
            if (!DOM.imgCtl || DOM.imgCtl.style.display === 'none') return;
            if (DOM.imgCtl.contains(e.target)) return;
            if (e.target && e.target.tagName === 'IMG') return;
            hideImageCtl();
        });
        DOM.contentArea.addEventListener('scroll', function () {
            if (DOM.imgCtl && DOM.imgCtl.style.display !== 'none') hideImageCtl();
        });
        window.addEventListener('resize', function () {
            if (DOM.imgCtl && DOM.imgCtl.style.display !== 'none') hideImageCtl();
        });

        // 内容区滚动事件
        DOM.contentArea.addEventListener('scroll', function () {
            updateProgressBar();
            updateBackToTop();
        });

        // 返回顶部
        DOM.backToTop.addEventListener('click', function () {
            DOM.contentArea.scrollTo({ top: 0, behavior: 'smooth' });
        });

        // TOC 目录点击（事件委托）
        DOM.tocList.addEventListener('click', function (e) {
            var link = e.target.closest('.toc-link');
            if (link) {
                e.preventDefault();
                var targetId = link.getAttribute('href').slice(1);
                var targetEl = document.getElementById(targetId);
                if (targetEl) {
                    // 只滚动内容区，且留出 12px 呼吸空间。
                    // 之前用 scrollIntoView 会连带滚动整个窗口，
                    // 结果标题被固定顶栏压住一部分。
                    var offset = 12;
                    var top = targetEl.getBoundingClientRect().top
                            - DOM.contentArea.getBoundingClientRect().top
                            + DOM.contentArea.scrollTop
                            - offset;
                    DOM.contentArea.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
                }
            }
        });

        // 窗口大小变化
        window.addEventListener('resize', function () {
            if (window.innerWidth >= 768) {
                closeSidebar();
            }
        });
    }

    /* ========================================
       模式标识 & 笔记编辑
       ======================================== */
    var editing = null;   // 正在编辑的笔记副本

    function hideBootOverlay() {
        if (DOM.bootOverlay) DOM.bootOverlay.classList.add('hidden');
    }

    function showBootError(message) {
        if (!DOM.bootOverlay) return;
        DOM.bootOverlay.classList.remove('hidden');
        DOM.bootOverlay.classList.add('error');
        if (DOM.bootSpinner) DOM.bootSpinner.classList.add('hidden');
        if (DOM.bootText) DOM.bootText.textContent = '无法加载笔记';
        if (DOM.bootDetail) {
            DOM.bootDetail.innerHTML =
                escapeHtml(message || '未知错误') +
                '<br><br>常见原因：<br>' +
                '1. 服务程序没有启动，或已经退出<br>' +
                '2. 端口被别的程序占用<br>' +
                '3. 用错地址访问（默认 http://127.0.0.1:8080/）';
        }
        if (DOM.bootRetry) DOM.bootRetry.style.display = 'inline-block';
    }

    function bindBootRetry() {
        if (!DOM.bootRetry) return;
        DOM.bootRetry.onclick = function () {
            DOM.bootRetry.disabled = true;
            DOM.bootRetry.textContent = '正在重试…';
            location.reload();
        };
    }

    /* =========================================================
       服务控制（停止 / 重启），仅本机地址可用
       ========================================================= */
    async function controlServer(action) {
        if (action === 'stop') {
            if (!confirm('确定要停止服务吗？\n停止后需要重新运行 exe 才能恢复。')) return;
        } else {
            if (!confirm('确定要重启服务吗？\n会重新读取 config.txt。')) return;
        }

        var btn = action === 'stop' ? DOM.btnStop : DOM.btnRestart;
        if (btn) btn.disabled = true;

        try {
            var res = await KB.fetchWithTimeout('api/control', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: action })
            }, 10000);
            if (!res.ok) {
                var msg = 'HTTP ' + res.status;
                try { var j = await res.json(); if (j && j.error) msg = j.error; } catch (e) { }
                throw new Error(msg);
            }
        } catch (e) {
            if (btn) btn.disabled = false;
            showNotification('操作失败：' + e.message);
            return;
        }

        if (action === 'stop') {
            showStoppedScreen();
        } else {
            showRestartingScreen();
            pollUntilBack();
        }
    }

    function showStoppedScreen() {
        if (!DOM.bootOverlay) return;
        DOM.bootOverlay.classList.remove('hidden');
        DOM.bootOverlay.classList.add('error');
        if (DOM.bootSpinner) DOM.bootSpinner.classList.add('hidden');
        if (DOM.bootText) DOM.bootText.textContent = '服务已停止';
        if (DOM.bootDetail) {
            DOM.bootDetail.innerHTML = '这一页可以关掉了。<br><br>要重新使用，再次运行 <b>exe</b> 即可。';
        }
        if (DOM.bootRetry) DOM.bootRetry.style.display = 'none';
    }

    function showRestartingScreen() {
        if (!DOM.bootOverlay) return;
        DOM.bootOverlay.classList.remove('hidden');
        DOM.bootOverlay.classList.remove('error');
        if (DOM.bootSpinner) DOM.bootSpinner.classList.remove('hidden');
        if (DOM.bootText) DOM.bootText.textContent = '正在重启服务…';
        if (DOM.bootDetail) DOM.bootDetail.textContent = '正在重新读取配置文件并恢复监听';
        if (DOM.bootRetry) DOM.bootRetry.style.display = 'none';
    }

    /* 重启后轮询等待服务恢复，再刷新页面 */
    function pollUntilBack() {
        var tries = 0;
        var timer = setInterval(function () {
            tries++;
            var xhr = new XMLHttpRequest();
            xhr.open('GET', 'api/meta?t=' + Date.now(), true);
            xhr.timeout = 2000;
            xhr.onload = function () {
                if (xhr.status === 200) {
                    clearInterval(timer);
                    if (DOM.bootText) DOM.bootText.textContent = '重启完成，正在刷新…';
                    setTimeout(function () { location.reload(); }, 400);
                }
            };
            xhr.onerror = function () { };
            xhr.ontimeout = function () { };
            xhr.send();
            if (tries > 40) {
                clearInterval(timer);
                if (DOM.bootText) DOM.bootText.textContent = '重启后未能连上服务';
                if (DOM.bootDetail) DOM.bootDetail.textContent = '请检查日志目录里的 mynotes.log，或手动重新运行 exe。';
                if (DOM.bootRetry) {
                    DOM.bootRetry.style.display = 'inline-block';
                    DOM.bootRetry.onclick = function () { location.reload(); };
                }
            }
        }, 500);
    }

    function updateModeBadge() {
        var el = DOM.modeBadge;
        if (!el) return;
        var locked = !!(KB.meta && KB.meta.tokenRequired);
        if (KB.mode === 'api') {
            var hasToken = !!(locked && sessionStorage.getItem('kb-token'));
            // 判断顺序很重要：先看「能不能写」。
            // 只读来源即使服务器开了令牌，也永远是只读，显示令牌只会误导。
            if (!KB.canWrite()) {
                el.textContent = '🔒 只读';
                el.title = '当前来源没有写权限，不能编辑或新建';
                el.className = 'mode-badge mode-badge-locked';
                el.style.cursor = '';
            } else if (locked && hasToken) {
                // 令牌模式下直接把徽章做成「清除令牌」按钮
                el.textContent = '🔑 清除令牌';
                el.title = '当前浏览器已记住写令牌，点这里清除（关闭标签页也会自动失效）';
                el.className = 'mode-badge mode-badge-locked';
                el.style.cursor = 'pointer';
            } else if (locked) {
                el.textContent = '🔒 需令牌';
                el.title = '服务器启用了写令牌，保存时需要输入';
                el.className = 'mode-badge mode-badge-locked';
                el.style.cursor = '';
            } else {
                el.textContent = '📁 本地文件';
                el.title = '已连接本地服务：笔记来自 notes/*.md，可直接编辑并保存回磁盘';
                el.className = 'mode-badge mode-badge-live';
                el.style.cursor = '';
            }
            if (DOM.newNoteBtn) DOM.newNoteBtn.disabled = !KB.canWrite();
        } else {
            el.textContent = '📦 内嵌只读';
            el.title = '未连接本地服务：使用 data.js 内嵌数据（只读）';
            el.className = 'mode-badge mode-badge-embed';
            el.style.cursor = '';
            if (DOM.newNoteBtn) DOM.newNoteBtn.disabled = true;
        }

        // 没有写权限的来源不显示「新建笔记」
        if (DOM.newNoteBtn) DOM.newNoteBtn.style.display = KB.canWrite() ? 'inline-block' : 'none';

        // 重启 / 停止只对本机开放（服务端也会再校验一次来源）
        var showCtl = !!(KB.mode === 'api' && KB.meta && KB.meta.localClient);
        if (DOM.btnRestart) DOM.btnRestart.style.display = showCtl ? 'inline-block' : 'none';
        if (DOM.btnStop) DOM.btnStop.style.display = showCtl ? 'inline-block' : 'none';
    }

    function openEditor(note) {
        if (KB.mode !== 'api' || !note.path || !KB.canWrite()) {
            showNotification(KB.mode === 'api' ? '当前为只读模式，无法编辑' : '当前是内嵌只读模式，无法编辑');
            return;
        }
        populateCategoryList();
        editing = {
            note: note,
            isNew: false,
            title: note.title,
            category: note.category,
            tags: (note.tags || []).slice(),
            content: note.content,
            tab: 'wysiwyg',
            syncTimer: null
        };
        DOM.editorTitle.value = editing.title;
        DOM.editorCategory.value = editing.category;
        DOM.editorTags.value = editing.tags.join(', ');
        DOM.editorBody.value = editing.content;
        DOM.editorPath.textContent = note.path;
        switchEditorTab('wysiwyg');
        DOM.article.style.display = 'none';
        DOM.toc.style.display = 'none';
        DOM.editorPanel.style.display = 'block';
        DOM.editorWysiwyg.focus();
    }

    /* 新建笔记：分类可以直接输入一个新名字，即等于「新增分类」 */
    function openNewEditor() {
        if (!KB.canWrite()) {
            showNotification(KB.mode === 'api' ? '当前为只读模式，无法新建' : '当前是内嵌只读模式，无法新建');
            return;
        }
        populateCategoryList();
        var presetCategory = (AppState.currentNote && AppState.currentNote.category) || '未分类';
        editing = {
            note: null,
            isNew: true,
            title: '',
            category: presetCategory,
            tags: [],
            content: '',
            tab: 'wysiwyg',
            syncTimer: null
        };
        DOM.editorTitle.value = '';
        DOM.editorCategory.value = presetCategory;
        DOM.editorTags.value = '';
        DOM.editorBody.value = '';
        DOM.editorPath.textContent = '新建笔记';
        switchEditorTab('wysiwyg');
        DOM.article.style.display = 'none';
        DOM.toc.style.display = 'none';
        DOM.editorPanel.style.display = 'block';
        DOM.editorTitle.focus();
    }

    /* 分类下拉候选：来自现有笔记的 category，同时仍然允许自由输入 */
    function populateCategoryList() {
        if (!DOM.categoryList) return;
        var seen = {};
        var cats = [];
        KB.notes.forEach(function (n) {
            if (n.category && !seen[n.category]) {
                seen[n.category] = true;
                cats.push(n.category);
            }
        });
        cats.sort();
        DOM.categoryList.innerHTML = cats.map(function (c) {
            return '<option value="' + escapeHtml(c) + '"></option>';
        }).join('');
    }

    function closeEditor() {
        if (editing && editing.syncTimer) clearTimeout(editing.syncTimer);
        editing = null;
        DOM.editorPanel.style.display = 'none';
        DOM.article.style.display = 'block';
        DOM.toc.style.display = '';
    }

    /* 在「直接编辑」与「Markdown 源码」两个视图间切换 */
    function switchEditorTab(tab) {
        if (!editing) return;
        if (tab === 'source') {
            // 切到源码前，先把渲染态的最新改动反序列化过去
            if (editing.tab === 'wysiwyg') {
                var md = wysiwygToMarkdown();
                if (md !== null) DOM.editorBody.value = md;
            }
            DOM.editorWysiwyg.style.display = 'none';
            DOM.editorSourceWrap.style.display = 'grid';
            renderSourcePreview();
            DOM.editorBody.focus();
        } else {
            // 切到渲染态前，按最新源码重绘
            markdownToWysiwyg(DOM.editorBody.value);
            DOM.editorSourceWrap.style.display = 'none';
            DOM.editorWysiwyg.style.display = 'block';
            DOM.editorWysiwyg.focus();
        }
        editing.tab = tab;
        DOM.tabWysiwyg.classList.toggle('active', tab === 'wysiwyg');
        DOM.tabSource.classList.toggle('active', tab === 'source');
    }

    /* 源码视图右侧的实时预览 */
    function renderSourcePreview() {
        if (!DOM.editorSourcePreview) return;
        var html = renderMarkdown(protectKaTeX(DOM.editorBody.value || ''));
        DOM.editorSourcePreview.innerHTML = html;
        DOM.editorSourcePreview.querySelectorAll('[id]').forEach(function (n) { n.removeAttribute('id'); });
        DOM.editorSourcePreview.querySelectorAll('li:has(input[type="checkbox"])').forEach(function (li) {
            li.classList.add('task-list-item');
        });
        renderMermaidIn(DOM.editorSourcePreview);
    }

    async function saveEditor() {
        if (!editing) return;
        if (editing.syncTimer) { clearTimeout(editing.syncTimer); editing.syncTimer = null; }
        // 保存内容以当前视图为准
        var content = DOM.editorBody.value;
        if (editing.tab === 'wysiwyg') {
            var md = wysiwygToMarkdown();
            if (md !== null) { content = md; DOM.editorBody.value = md; }
        }
        var title = DOM.editorTitle.value.trim() || '未命名';
        var category = DOM.editorCategory.value.trim() || '未分类';
        var tags = DOM.editorTags.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);

        // ---- 新建笔记 ----
        if (editing.isNew) {
            var newNote = {
                id: slugify(title),
                title: title,
                category: category,
                tags: tags,
                updateTime: new Date().toISOString().slice(0, 10),
                content: content,
                path: null
            };
            DOM.editorSave.disabled = true;
            try {
                await KB.save(newNote);
                await KB.init();
                renderTree();
                renderTagFilter();
                updateNoteCount();
                populateCategoryList();
                updateModeBadge();
                closeEditor();
                var created = KB.notes.find(function (n) { return n.id === newNote.id; });
                if (created) openNote(created);
                showNotification('✓ 已新建：' + newNote.path);
            } catch (e) {
                showNotification('新建失败：' + e.message);
            } finally {
                DOM.editorSave.disabled = false;
            }
            return;
        }

        // ---- 编辑已有笔记 ----
        var target = editing.note;
        var draft = {
            id: target.id,
            title: title,
            category: category,
            tags: tags,
            updateTime: target.updateTime,
            content: content,
            path: target.path
        };
        DOM.editorSave.disabled = true;
        try {
            await KB.save(draft);
            target.title = draft.title;
            target.category = draft.category;
            target.tags = draft.tags;
            target.content = draft.content;
            target.updateTime = draft.updateTime;
            closeEditor();
            renderTree();
            renderTagFilter();
            updateNoteCount();
            updateModeBadge();   // 保存可能刚刚记住了令牌，徽章要跟着变
            openNote(target);
            showNotification('✓ 已保存到磁盘：' + target.path);
        } catch (e) {
            showNotification('保存失败：' + e.message);
        } finally {
            DOM.editorSave.disabled = false;
        }
    }

    /* ---------------------------------------------------------
       渲染态 DOM ←→ Markdown
       --------------------------------------------------------- */
    var turndownService = null;

    function getTurndown() {
        if (turndownService) return turndownService;
        if (typeof TurndownService === 'undefined') return null;

        var td = new TurndownService({
            headingStyle: 'atx',
            codeBlockStyle: 'fenced',
            bulletListMarker: '-',
            emDelimiter: '*',
            strongDelimiter: '**',
            hr: '---'
        });
        if (typeof turndownPluginGfm !== 'undefined') {
            try { td.use(turndownPluginGfm.gfm); } catch (e) { }
        }

        // ==高亮==
        td.addRule('mdHighlight', {
            filter: 'mark',
            replacement: function (content) { return '==' + content + '=='; }
        });

        // 块级公式：从 KaTeX 的 MathML annotation 里取回原始 LaTeX
        td.addRule('katexDisplay', {
            filter: function (node) {
                return node.nodeType === 1 && node.classList && node.classList.contains('katex-display');
            },
            replacement: function (content, node) {
                var ann = node.querySelector('annotation[encoding="application/x-tex"]');
                var tex = ann ? ann.textContent : content;
                return '\n\n$$\n' + String(tex).trim() + '\n$$\n\n';
            }
        });

        // 行内公式
        td.addRule('katexInline', {
            filter: function (node) {
                return node.nodeType === 1 && node.classList && node.classList.contains('katex');
            },
            replacement: function (content, node) {
                var ann = node.querySelector('annotation[encoding="application/x-tex"]');
                var tex = ann ? ann.textContent : content;
                return '$' + String(tex).trim() + '$';
            }
        });

        // Mermaid：用渲染时保留的 data-src
        td.addRule('mermaidBlock', {
            filter: function (node) {
                return node.nodeType === 1 && (
                    node.classList.contains('mermaid-wrapper') || node.classList.contains('mermaid')
                );
            },
            replacement: function (content, node) {
                var holder = node.querySelector('[data-src]') || node;
                var src = holder.getAttribute('data-src') || '';
                return '\n\n```mermaid\n' + String(src).trim() + '\n```\n\n';
            }
        });

        // 图片：带尺寸的写成 HTML，保持比例；100% 或无尺寸仍写标准 Markdown
        td.addRule('imageWithSize', {
            filter: 'img',
            replacement: function (content, node) {
                var src = node.getAttribute('src') || '';
                // marked 会把中文路径编码成 %E7%A4%BA...，转回 Markdown 时还原成可读形式
                try { src = decodeURIComponent(src); } catch (e) { }
                var alt = (node.getAttribute('alt') || '').replace(/"/g, '&quot;');
                var w = node.getAttribute('width') || '';
                if (!w || w === '100%') return '![' + alt + '](' + src + ')';
                return '<img src="' + src + '" alt="' + alt + '" width="' + w + '">';
            }
        });

        turndownService = td;
        return td;
    }

    /* 渲染态 DOM → Markdown 字符串（失败返回 null） */
    function wysiwygToMarkdown() {
        var td = getTurndown();
        if (!td || !DOM.editorWysiwyg) return null;
        var clone = DOM.editorWysiwyg.cloneNode(true);

        // 去掉渲染时注入的辅助 UI
        clone.querySelectorAll('.code-copy-btn, .code-lang-label').forEach(function (n) { n.remove(); });
        // 去掉标题锚点 id，避免把 id 写进 Markdown
        clone.querySelectorAll('[id]').forEach(function (n) { n.removeAttribute('id'); });

        // 任务清单：把 checkbox 转成 [x] / [ ] 文本标记
        clone.querySelectorAll('.task-list-item').forEach(function (li) {
            var cb = li.querySelector('input[type="checkbox"]');
            var mark = (cb && cb.checked) ? '[x] ' : '[ ] ';
            if (cb) cb.remove();
            li.insertBefore(document.createTextNode(mark), li.firstChild);
            li.classList.remove('task-list-item');
        });

        try {
            var md = td.turndown(clone.innerHTML);
            return md.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '') + '\n';
        } catch (e) {
            console.warn('[KB] HTML→Markdown 失败', e);
            return null;
        }
    }

    /* Markdown 字符串 → 渲染态 DOM */
    function markdownToWysiwyg(md) {
        if (!DOM.editorWysiwyg) return;
        var html = renderMarkdown(protectKaTeX(md || ''));
        DOM.editorWysiwyg.innerHTML = html;
        DOM.editorWysiwyg.querySelectorAll('[id]').forEach(function (n) { n.removeAttribute('id'); });
        DOM.editorWysiwyg.querySelectorAll('li:has(input[type="checkbox"])').forEach(function (li) {
            li.classList.add('task-list-item');
        });
        DOM.editorWysiwyg.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
            cb.disabled = false;
            cb.style.cursor = 'pointer';
        });
        renderMermaidIn(DOM.editorWysiwyg);
    }

    /* =========================================================
       直接编辑区的 Markdown 输入支持
       让你在渲染态里也能像写 Markdown 一样输入
       ========================================================= */
    function mdCaretBlock() {
        var sel = window.getSelection();
        if (!sel.rangeCount || !sel.isCollapsed) return null;
        var node = sel.anchorNode;
        if (!node) return null;
        var el = node.nodeType === 1 ? node : node.parentElement;
        while (el && el !== DOM.editorWysiwyg) {
            // DIV 是 Chrome 在 contenteditable 里换行时最常用的容器，必须一并识别
            if (/^(P|H[1-6]|LI|BLOCKQUOTE|DIV)$/.test(el.tagName)) return el;
            el = el.parentElement;
        }
        return null;
    }

    /* 空编辑器里直接打字时，浏览器会把文本挂在根节点上（没有 <p> 包裹），
       导致块级 Markdown 语法无法识别。这里补一层 <p> 包裹。 */
    function normalizeEditorBlocks() {
        var root = DOM.editorWysiwyg;
        if (!root) return;
        var hasText = false, hasElement = false;
        for (var i = 0; i < root.childNodes.length; i++) {
            var n = root.childNodes[i];
            if (n.nodeType === 3 && String(n.nodeValue || '').trim()) hasText = true;
            if (n.nodeType === 1) hasElement = true;
        }
        if (!hasText || hasElement) return;
        var p = document.createElement('p');
        while (root.firstChild) p.appendChild(root.firstChild);
        root.appendChild(p);
        var sel = window.getSelection();
        var r = document.createRange();
        r.selectNodeContents(p);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
    }

    function mdTextBeforeCaret(block) {
        var sel = window.getSelection();
        if (!sel.rangeCount) return '';
        try {
            var r = sel.getRangeAt(0).cloneRange();
            r.selectNodeContents(block);
            r.setEnd(sel.anchorNode, sel.anchorOffset);
            return r.toString();
        } catch (e) {
            return '';
        }
    }

    function mdPlaceCaret(el) {
        var sel = window.getSelection();
        var r = document.createRange();
        r.selectNodeContents(el);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
    }

    function mdReplaceBlock(block, newEl, caretTarget) {
        block.parentNode.replaceChild(newEl, block);
        mdPlaceCaret(caretTarget || newEl);
    }

    /* 删掉光标前 n 个字符（用于把 "- " 收敛成"已经是列表项"） */
    function mdStripPrefix(len) {
        var sel = window.getSelection();
        if (!sel.rangeCount) return false;
        var node = sel.anchorNode;
        if (!node || node.nodeType !== 3) return false;
        var start = sel.anchorOffset - len;
        if (start < 0) return false;
        node.deleteData(start, len);
        var r = document.createRange();
        r.setStart(node, start);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        return true;
    }

    /* 行首前缀 + 空格 → 块级元素 */
    function mdHandleSpaceKey(e) {
        if (e.key !== ' ' || !editing || editing.tab !== 'wysiwyg') return;
        var block = mdCaretBlock();
        if (!block) return;
        if (block.closest('pre, code')) return;
        var before = mdTextBeforeCaret(block);
        var m;

        if ((m = /^(#{1,6})$/.exec(before))) {
            e.preventDefault();
            var h = document.createElement('h' + m[1].length);
            mdReplaceBlock(block, h, h);
            markEditorDirty();
            return;
        }
        if (/^[-*+]$/.test(before)) {
            e.preventDefault();
            // 已经在无序列表里：只要把 "-" 去掉继续写这一项，不要再嵌一层列表
            if (block.tagName === 'LI' && block.parentElement && block.parentElement.tagName === 'UL') {
                mdStripPrefix(before.length);
                markEditorDirty();
                return;
            }
            var ul = document.createElement('ul');
            var li = document.createElement('li');
            ul.appendChild(li);
            mdReplaceBlock(block, ul, li);
            markEditorDirty();
            return;
        }
        if (/^\d+\.$/.test(before)) {
            e.preventDefault();
            // 已经在有序列表里：去掉 "1." 继续写这一项
            if (block.tagName === 'LI' && block.parentElement && block.parentElement.tagName === 'OL') {
                mdStripPrefix(before.length);
                markEditorDirty();
                return;
            }
            var ol = document.createElement('ol');
            var oli = document.createElement('li');
            ol.appendChild(oli);
            mdReplaceBlock(block, ol, oli);
            markEditorDirty();
            return;
        }
        if (before === '>') {
            e.preventDefault();
            var bq = document.createElement('blockquote');
            // 直接让光标落在 blockquote 里，避免多出一层空 p
            mdReplaceBlock(block, bq, bq);
            markEditorDirty();
            return;
        }
        if (before === '```') {
            e.preventDefault();
            var pre = document.createElement('pre');
            var code = document.createElement('code');
            pre.appendChild(code);
            mdReplaceBlock(block, pre, code);
            markEditorDirty();
            return;
        }
    }

    /* 行内语法：**粗体** ~~删除~~ ==高亮== `代码` *斜体* */
    function mdInline(e) {
        if (!editing || editing.tab !== 'wysiwyg') return;
        if (e && e.inputType && /^delete/i.test(e.inputType)) return;
        var sel = window.getSelection();
        if (!sel.rangeCount || !sel.isCollapsed) return;
        var node = sel.anchorNode;
        if (!node || node.nodeType !== 3) return;
        if (node.parentElement && node.parentElement.closest('pre, code')) return;

        var text = node.nodeValue || '';
        var pos = sel.anchorOffset;
        var head = text.slice(0, pos);
        // 顺序很重要：** 必须排在 * 之前；斜体规则还要排除前面是星号的情况，
        // 否则输入 "**粗体*" 的中途就会被当成斜体截胡。
        var rules = [
            { re: /\*\*([^*\n]+)\*\*$/, tag: 'strong', g: 1, lead: 0 },
            { re: /~~([^~\n]+)~~$/, tag: 'del', g: 1, lead: 0 },
            { re: /==([^=\n]+)==$/, tag: 'mark', g: 1, lead: 0 },
            { re: /`([^`\n]+)`$/, tag: 'code', g: 1, lead: 0 },
            { re: /(^|[^*])\*([^*\n]+)\*$/, tag: 'em', g: 2, lead: 1 }
        ];
        for (var i = 0; i < rules.length; i++) {
            var m = rules[i].re.exec(head);
            if (!m) continue;
            var leadLen = (rules[i].lead && m[1]) ? m[1].length : 0;
            var start = pos - m[0].length + leadLen;
            var r = document.createRange();
            try {
                r.setStart(node, start);
                r.setEnd(node, pos);
            } catch (err) { return; }
            r.deleteContents();
            var el = document.createElement(rules[i].tag);
            if (rules[i].tag === 'mark') el.className = 'md-highlight';
            el.textContent = m[rules[i].g];
            r.insertNode(el);
            var after = document.createRange();
            after.setStartAfter(el);
            after.collapse(true);
            sel.removeAllRanges();
            sel.addRange(after);
            markEditorDirty();
            return;
        }
    }

    /* 立刻回写一次源码，保证「源码」视图与直接编辑不脱节 */
    function markEditorDirty() {
        if (!editing) return;
        var md = wysiwygToMarkdown();
        if (md !== null) DOM.editorBody.value = md;
    }

    /* =========================================================
       图片插入：拖入 / 粘贴 / 选择文件
       ========================================================= */
    function collectImageFiles(list) {
        var out = [];
        if (!list) return out;
        for (var i = 0; i < list.length; i++) {
            var f = list[i];
            if (f && f.type && f.type.indexOf('image/') === 0) out.push(f);
        }
        return out;
    }

    var uploadingImages = false;

    async function insertImageFiles(files) {
        if (!editing) return;
        if (!KB.canWrite()) { showNotification('当前为只读模式，无法上传图片'); return; }
        if (uploadingImages) { showNotification('正在上传，请稍候…'); return; }
        uploadingImages = true;
        if (DOM.editorInsertImage) DOM.editorInsertImage.disabled = true;

        var okCount = 0;
        try {
            for (var i = 0; i < files.length; i++) {
                var f = files[i];
                if (!f || !f.type || f.type.indexOf('image/') !== 0) continue;
                try {
                    var r = await KB.uploadImage(f);
                    insertImageMarkdown(r.path, f.name);
                    okCount++;
                } catch (err) {
                    showNotification('图片上传失败：' + err.message);
                }
            }
            if (okCount > 0) showNotification('已插入 ' + okCount + ' 张图片');
        } finally {
            uploadingImages = false;
            if (DOM.editorInsertImage) DOM.editorInsertImage.disabled = false;
        }
    }

    function insertImageMarkdown(path, fileName) {
        var alt = String(fileName || '').replace(/\.[^.]+$/, '').replace(/["\r\n]/g, '');
        if (editing.tab === 'wysiwyg') {
            DOM.editorWysiwyg.focus();
            var html = '<img src="' + path + '" alt="' + escapeHtml(alt) + '">';
            try { document.execCommand('insertHTML', false, html); }
            catch (e) { DOM.editorWysiwyg.innerHTML += html; }
            markEditorDirty();
        } else {
            var ta = DOM.editorBody;
            var start = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
            var end = ta.selectionEnd == null ? start : ta.selectionEnd;
            var snippet = '![' + alt + '](' + path + ')';
            ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
            var caret = start + snippet.length;
            ta.selectionStart = ta.selectionEnd = caret;
            ta.focus();
            renderSourcePreview();
        }
    }

    /* =========================================================
       图片尺寸：点一下图片，出现 25% / 50% / 75% / 100% / 自适应
       ========================================================= */
    var ctlImage = null;

    function showImageCtl(img) {
        if (!DOM.imgCtl || !img) return;
        ctlImage = img;
        var old = DOM.editorWysiwyg.querySelectorAll('img.img-selected');
        for (var i = 0; i < old.length; i++) old[i].classList.remove('img-selected');
        img.classList.add('img-selected');

        var r = img.getBoundingClientRect();
        DOM.imgCtl.style.display = 'flex';
        var barW = DOM.imgCtl.offsetWidth || 300;
        var left = r.left + (r.width - barW) / 2;
        if (left < 8) left = 8;
        if (left + barW > window.innerWidth - 8) left = window.innerWidth - barW - 8;
        var top = r.top - DOM.imgCtl.offsetHeight - 8;
        if (top < 8) top = r.bottom + 8;
        DOM.imgCtl.style.left = left + 'px';
        DOM.imgCtl.style.top = top + 'px';

        var cur = img.getAttribute('width') || '';
        var btns = DOM.imgCtl.querySelectorAll('.img-ctl-btn');
        for (var k = 0; k < btns.length; k++) {
            btns[k].classList.toggle('active', btns[k].getAttribute('data-w') === cur);
        }
    }

    function hideImageCtl() {
        if (!DOM.imgCtl) return;
        DOM.imgCtl.style.display = 'none';
        if (DOM.editorWysiwyg) {
            var sel = DOM.editorWysiwyg.querySelectorAll('img.img-selected');
            for (var i = 0; i < sel.length; i++) sel[i].classList.remove('img-selected');
        }
        ctlImage = null;
    }

    function applyImageWidth(w) {
        if (!ctlImage) return;
        if (w) {
            ctlImage.setAttribute('width', w);
            ctlImage.style.width = w;
        } else {
            ctlImage.removeAttribute('width');
            ctlImage.style.width = '';
        }
        ctlImage.style.height = 'auto';   // 始终按比例缩放
        markEditorDirty();
        var target = ctlImage;
        hideImageCtl();
        showImageCtl(target);
    }

    /* ========================================
       工具函数
       ======================================== */
    function escapeHtml(text) {
        if (text === null || text === undefined) return '';
        var div = document.createElement('div');
        div.textContent = String(text);
        // innerHTML 只转义 & < >，不转义引号 —— 必须补上，
        // 否则 id / category / tag 里的引号会破坏 data-* 属性边界。
        return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    /* 由标题生成文件名（服务端只接受 notes/ 下的 .md） */
    function slugify(text) {
        var s = String(text == null ? '' : text)
            .trim()
            .replace(/[\\/:*?"<>|]/g, '')
            .replace(/\s+/g, '-');
        return s || ('note-' + Date.now());
    }

    function cssEscape(value) {
        if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(value);
        return String(value).replace(/["\\]/g, '\\$&');
    }

    /* ========================================
       启动应用
       ======================================== */
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
