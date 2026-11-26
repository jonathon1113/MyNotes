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
        try {
            var index = await this.request('notes');
            if (!Array.isArray(index)) throw new Error('索引格式不正确');
            var notes = await Promise.all(index.map(async function (meta) {
                var text = await fetch(meta.path, { cache: 'no-store' }).then(function (r) {
                    if (!r.ok) throw new Error(meta.path + ' → HTTP ' + r.status);
                    return r.text();
                });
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
            }));
            this.mode = 'api';
            this.notes = notes;
            try { this.meta = await this.request('meta'); } catch (e) { this.meta = null; }
        } catch (e) {
            console.warn('[KB] 服务端加载失败，回落到内嵌数据：', e);
            this.mode = 'embedded';
            this.notes = this.embeddedNotes();
        }
        return this.notes;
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
        var res = await fetch(this.apiBase + endpoint, {
            cache: 'no-store',
            headers: this.headers()
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
    },

    headers() {
        var h = {};
        // 只读当前会话里的令牌：关掉标签页就失效，不会永久免密
        var t = this.token || sessionStorage.getItem('kb-token');
        if (t) h['X-KB-Token'] = t;
        return h;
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

        var res = await fetch(this.apiBase + 'save', {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, this.headers()),
            body: JSON.stringify({ path: path, content: content })
        });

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
