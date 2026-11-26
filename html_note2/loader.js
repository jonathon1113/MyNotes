/**
 * 数据层：笔记的加载与保存
 *
 * 两种运行模式：
 *   api      —— 通过 HTTP 服务读取 /api/notes 索引 + notes/*.md 原文，支持保存回磁盘
 *   embedded —— 直接用 data.js 内嵌数据（file:// 双击打开时自动回落），只读
 *
 * 设计要点：
 *   1. app.js 全部只依赖 KB.notes（与原 NOTES 同构的数组），切换模式对上层透明
 *   2. 服务端不可用时静默回落，绝不白屏
 *   3. 保存失败（只读 / 需要令牌 / 路径非法）都给出明确的中文提示
 */
const KB = {
    mode: 'embedded',        // 'api' | 'embedded'
    notes: [],               // [{id,title,category,tags,updateTime,content,path}]
    meta: null,              // 服务端权限信息 {tokenRequired, readOnlyAll, lan}
    apiBase: 'api/',
    token: null,

    /* ---------------------------------------------------------
       初始化
       --------------------------------------------------------- */
    async init() {
        // 安全迁移：老版本把写令牌永久存在 localStorage 里，
        // 这里改成只存当前会话（sessionStorage），并清掉永久副本。
        try {
            var legacy = localStorage.getItem('kb-token');
            if (legacy) {
                sessionStorage.setItem('kb-token', legacy);
                localStorage.removeItem('kb-token');
            }
        } catch (e) { }

        if (!/^https?:$/.test(location.protocol)) {
            this.mode = 'embedded';
            this.notes = this.embeddedNotes();
            return this.notes;
        }

        // 最多试 3 次；每次都带超时，避免一直转圈
        var lastErr = null;
        for (var attempt = 0; attempt < 3; attempt++) {
            try {
                var index = await this.request('notes');
                if (!Array.isArray(index)) throw new Error('索引格式不正确');

                var failed = 0;
                var notes = await Promise.all(index.map(async function (meta) {
                    try {
                        var res = await KB.fetchWithTimeout(meta.path, { cache: 'no-store' }, 15000);
                        if (!res.ok) throw new Error('HTTP ' + res.status);
                        var text = await res.text();
                        var parsed = KB.parseFrontmatter(text);
                        return {
                            id:       parsed.meta.id       || meta.id,
                            title:    parsed.meta.title    || meta.title,
                            category: parsed.meta.category || meta.category,
                            tags:     parsed.meta.tags     || meta.tags || [],
                            updateTime: parsed.meta.updateTime || meta.updateTime,
                            content:  parsed.body,
                            path:     meta.path
                        };
                    } catch (oneErr) {
                        // 单个文件坏了不应该拖垮整个知识库
                        failed++;
                        console.warn('[KB] 跳过无法读取的笔记：' + meta.path, oneErr);
                        return null;
                    }
                }));
                notes = notes.filter(function (n) { return n !== null; });

                this.mode = 'api';
                this.notes = notes;
                this.error = null;
                this.failedCount = failed;
                try { this.meta = await this.request('meta'); } catch (e) { this.meta = null; }
                return this.notes;
            } catch (e) {
                lastErr = e;
                if (attempt < 2) await new Promise(function (r) { setTimeout(r, 500); });
            }
        }

        // 服务端彻底连不上：如果本地有内嵌数据就退回只读，否则明确报错
        var embedded = this.embeddedNotes();
        if (embedded.length > 0) {
            console.warn('[KB] 服务端加载失败，回落到内嵌数据：', lastErr);
            this.mode = 'embedded';
            this.notes = embedded;
            this.error = null;
        } else {
            this.mode = 'error';
            this.notes = [];
            this.error = (lastErr && lastErr.message) ? lastErr.message : '无法连接到本地服务';
        }
        return this.notes;
    },

    /* 带超时的 fetch：避免请求挂住导致页面一直空白 */
    fetchWithTimeout(url, opts, ms) {
        opts = opts || {};
        return new Promise(function (resolve, reject) {
            var settled = false;
            var timer = setTimeout(function () {
                if (settled) return;
                settled = true;
                reject(new Error('请求超时：' + url));
            }, ms || 15000);
            fetch(url, opts).then(function (r) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(r);
            }).catch(function (e) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                reject(e);
            });
        });
    },

    embeddedNotes() {
        // data.js 里的 NOTES 是顶层 const（词法绑定），只能读不能写
        if (typeof NOTES !== 'undefined' && NOTES) {
            return NOTES.map(function (n) {
                return {
                    id: n.id, title: n.title, category: n.category,
                    tags: n.tags || [], updateTime: n.updateTime,
                    content: n.content, path: null
                };
            });
        }
        return [];
    },

    async request(endpoint) {
        var res = await this.fetchWithTimeout(this.apiBase + endpoint, {
            cache: 'no-store',
            headers: this.headers()
        }, 15000);
        if (!res.ok) {
            // 把服务端的错误说明带出来，界面才能显示「未被允许访问」这类具体原因
            var msg = 'HTTP ' + res.status;
            try {
                var j = await res.json();
                if (j && j.error) msg = j.error;
            } catch (e) { }
            throw new Error(msg);
        }
        return res.json();
    },

    headers() {
        var h = {};
        // 只读当前会话里的令牌：关掉标签页就失效，不会永久免密
        var t = this.token || sessionStorage.getItem('kb-token');
        if (t) h['X-KB-Token'] = t;
        return h;
    },

    /* 当前来源是否具备写权限（只读模式下局域网访客看不到编辑入口） */
    canWrite() {
        if (this.mode !== 'api') return false;
        if (!this.meta) return true;            // 老版本服务端没有该字段，按可写处理
        return this.meta.canWrite !== false;
    },

    rememberToken(t) {
        this.token = t;
        try { sessionStorage.setItem('kb-token', t); } catch (e) { }
        try { localStorage.removeItem('kb-token'); } catch (e) { }
    },

    forgetToken() {
        this.token = null;
        try { sessionStorage.removeItem('kb-token'); } catch (e) { }
        try { localStorage.removeItem('kb-token'); } catch (e) { }
    },

    /* ---------------------------------------------------------
       保存
       --------------------------------------------------------- */
    async save(note) {
        if (this.mode !== 'api') throw new Error('当前是内嵌只读模式，无法保存');

        // 新建笔记时 path 为空 —— 由标题推导文件名（服务端只接受 notes/*.md）
        var path = note.path;
        if (!path) {
            var base = String(note.id || note.title || 'note')
                .trim()
                .replace(/[\\/:*?"<>|]/g, '')
                .replace(/\s+/g, '-') || 'note';
            path = 'notes/' + base + '.md';
        }

        var content = this.buildFrontmatter(note) + '\n' + String(note.content || '').replace(/^\n+/, '');

        var res = await this.fetchWithTimeout(this.apiBase + 'save', {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, this.headers()),
            body: JSON.stringify({ path: path, content: content })
        }, 20000);

        if (res.status === 401) {
            var t = prompt('服务器启用了写令牌，请输入（启动参数 --token=xxx）：');
            if (t) {
                this.rememberToken(t);
                return this.save(note);
            }
            throw new Error('需要写令牌，已取消保存');
        }
        if (!res.ok) {
            var msg = '保存失败';
            try { var j = await res.json(); if (j && j.error) msg = j.error; } catch (e) { }
            throw new Error(msg + '（HTTP ' + res.status + '）');
        }
        note.updateTime = new Date().toISOString().slice(0, 10);
        note.path = path;
        return res.json();
    },

    /* 上传图片：请求体是原始二进制，文件名放在 query 里 */
    async uploadImage(file) {
        if (this.mode !== 'api') throw new Error('当前是只读模式，无法上传图片');

        var name = file.name || ('img-' + Date.now() + '.png');
        var url = this.apiBase + 'upload?name=' + encodeURIComponent(name);

        var doPost = async function () {
            return KB.fetchWithTimeout(url, {
                method: 'POST',
                headers: Object.assign({ 'Content-Type': file.type || 'application/octet-stream' }, KB.headers()),
                body: file
            }, 60000);
        };

        var res = await doPost();
        if (res.status === 401) {
            var t = prompt('服务器启用了写令牌，请输入（启动参数 --token=xxx）：');
            if (t) { KB.rememberToken(t); res = await doPost(); }
            else throw new Error('需要写令牌，已取消上传');
        }
        if (!res.ok) {
            var msg = '上传失败';
            try { var j = await res.json(); if (j && j.error) msg = j.error; } catch (e) { }
            throw new Error(msg + '（HTTP ' + res.status + '）');
        }
        return res.json();
    },

    /* ---------------------------------------------------------
       frontmatter 解析 / 生成（与服务器端保持一致）
       --------------------------------------------------------- */
    parseFrontmatter(text) {
        var meta = {};
        var m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
        if (!m) return { meta: meta, body: text };
        var body = text.slice(m[0].length);
        m[1].split(/\r?\n/).forEach(function (line) {
            var km = /^\s*([A-Za-z0-9_]+)\s*:\s*(.*)$/.exec(line);
            if (!km) return;
            var key = km[1];
            var val = km[2].trim();
            if (/^\[.*\]$/.test(val)) {
                meta[key] = val.replace(/^\[/, '').replace(/\]$/, '').split(',')
                    .map(function (s) { return s.trim().replace(/^["']/, '').replace(/["']$/, ''); })
                    .filter(function (s) { return s !== ''; });
            } else {
                meta[key] = val.replace(/^["']/, '').replace(/["']$/, '');
            }
        });
        return { meta: meta, body: body };
    },

    buildFrontmatter(note) {
        var q = function (s) { return '"' + String(s == null ? '' : s).replace(/"/g, '\\"') + '"'; };
        var id = String(note.id || 'note').trim().replace(/\s+/g, '-');
        return [
            '---',
            'id: ' + id,
            'title: ' + q(note.title || '未命名'),
            'category: ' + q(note.category || '未分类'),
            'tags: [' + (note.tags || []).join(', ') + ']',
            'updateTime: ' + (note.updateTime || new Date().toISOString().slice(0, 10)),
            '---',
            ''
        ].join('\n');
    }
};
