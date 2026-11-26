using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;

namespace MyNotes
{
    internal sealed class AppConfig
    {
        public int Port = 8080;
        public string Bind = "local";        // local | lan
        public string Access = "readwrite";  // readwrite | readonly | readonly-all
        public string Token = "";
        public bool Open = false;
        public string ConfigPath = "";
        public string NotesOverride = "";   // 可选：指向别处的笔记目录
    }

    internal sealed class NoteMeta
    {
        public string Id = "";
        public string Title = "";
        public string Category = "";
        public List<string> Tags = new List<string>();
        public string UpdateTime = "";
        public string RelPath = "";
        public long Size = 0;
    }

    internal static class Program
    {
        private static readonly AppConfig Cfg = new AppConfig();
        private static string ExeDir = ".";
        private static string NotesDir = "notes";
        private static readonly Dictionary<string, byte[]> Assets =
            new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        private static volatile bool Stopping = false;
        private static TcpListener Listener = null;

        private static int Main(string[] args)
        {
            try { Console.OutputEncoding = new UTF8Encoding(false); } catch { }
            try { Console.Title = "本地知识库"; } catch { }

            ExeDir = ResolveExeDir();
            NotesDir = Path.Combine(ExeDir, "notes");

            if (HasFlag(args, "-h") || HasFlag(args, "--help")) { ShowHelp(); return 0; }

            try
            {
                Cfg.ConfigPath = Path.Combine(ExeDir, "config.txt");
                // 顺序很重要：先读配置文件，再用命令行覆盖。
                // 但 --config 必须最先处理，才能读对文件。
                PreScanConfigPath(args);
                LoadConfigFile();
                ParseArgs(args);
                ApplyNotesDir();
                EnsureDataDir();
                LoadAssets();
                return RunServer();
            }
            catch (Exception ex)
            {
                Console.WriteLine();
                WriteColor("  启动失败：" + ex.Message, ConsoleColor.Red);
                Console.WriteLine();
                return 1;
            }
        }

        /* ================= 基础工具 ================= */

        private static string ResolveExeDir()
        {
            try
            {
                string loc = Assembly.GetExecutingAssembly().Location;
                if (!string.IsNullOrEmpty(loc))
                {
                    string d = Path.GetDirectoryName(loc);
                    if (!string.IsNullOrEmpty(d)) return d;
                }
            }
            catch { }
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            if (!string.IsNullOrEmpty(baseDir)) return baseDir.TrimEnd('\\');
            return Directory.GetCurrentDirectory();
        }

        private static bool HasFlag(string[] args, string flag)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], flag, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        /* 先找出 --config，保证后面能读对配置文件 */
        private static void PreScanConfigPath(string[] args)
        {
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (string.IsNullOrEmpty(a)) continue;
                if (a.StartsWith("--config=", StringComparison.OrdinalIgnoreCase))
                {
                    Cfg.ConfigPath = a.Substring(9);
                    return;
                }
                if (a.Equals("--config", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    Cfg.ConfigPath = args[i + 1];
                    return;
                }
            }
        }

        private static void WriteColor(string text, ConsoleColor color)
        {
            ConsoleColor old = Console.ForegroundColor;
            try { Console.ForegroundColor = color; } catch { }
            Console.WriteLine(text);
            try { Console.ForegroundColor = old; } catch { }
        }

        private static bool IsLoopback(IPEndPoint ep)
        {
            if (ep == null) return false;
            return IPAddress.IsLoopback(ep.Address);
        }

        /* ================= 帮助 ================= */

        private static void ShowHelp()
        {
            Console.WriteLine();
            WriteColor("  本地知识库 · 服务器", ConsoleColor.Cyan);
            WriteColor("  ────────────────────────────────────────────────────────────", ConsoleColor.DarkGray);
            Console.WriteLine();
            WriteColor("  用法", ConsoleColor.White);
            Console.WriteLine("    KB.exe [端口] [选项…]");
            Console.WriteLine();
            WriteColor("  示例", ConsoleColor.White);
            Console.WriteLine("    KB.exe                         按 config.txt 运行");
            Console.WriteLine("    KB.exe 8081                    换端口");
            Console.WriteLine("    KB.exe --lan                   允许局域网访问（无需管理员）");
            Console.WriteLine("    KB.exe --lan --readonly        局域网只读，本机仍可编辑");
            Console.WriteLine("    KB.exe --lan --readonly-all    所有人只读");
            Console.WriteLine("    KB.exe --lan --token=abc123    局域网可写（需令牌）");
            Console.WriteLine("    KB.exe --open                  启动后自动打开浏览器");
            Console.WriteLine();
            WriteColor("  选项", ConsoleColor.White);
            Console.WriteLine("    --port N          端口（等价于第一个数字参数）");
            Console.WriteLine("    --lan / --local   是否监听局域网");
            Console.WriteLine("    --readwrite       可编辑（默认）");
            Console.WriteLine("    --readonly        局域网只读，本机可写");
            Console.WriteLine("    --readonly-all    全部只读");
            Console.WriteLine("    --token=xxx       写接口令牌");
            Console.WriteLine("    --notes path      指定笔记目录（默认 exe 同级 notes）");
            Console.WriteLine("    --open            启动后自动打开浏览器");
            Console.WriteLine("    --config path     使用指定的配置文件");
            Console.WriteLine("    -h, --help        显示本帮助");
            Console.WriteLine();
            WriteColor("  配置文件", ConsoleColor.White);
            Console.WriteLine("    首次运行会在 exe 同级生成 config.txt，可直接编辑；");
            Console.WriteLine("    命令行参数优先级高于配置文件。");
            Console.WriteLine();
            WriteColor("  停止服务", ConsoleColor.White);
            Console.WriteLine("    在窗口按 Q 或 Esc，或按 Ctrl+C。");
            Console.WriteLine();
        }

        /* ================= 参数与配置 ================= */

        private static void ParseArgs(string[] args)
        {
            // 注意：这里只处理"覆盖配置"的参数。
            // 配置文件已经先读过了，所以命令行填的值最终生效。
            int positional = 0;
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (string.IsNullOrEmpty(a)) continue;

                if (a.Equals("--lan", StringComparison.OrdinalIgnoreCase)) { Cfg.Bind = "lan"; continue; }
                if (a.Equals("--local", StringComparison.OrdinalIgnoreCase)) { Cfg.Bind = "local"; continue; }
                if (a.Equals("--readonly", StringComparison.OrdinalIgnoreCase) ||
                    a.Equals("--ro", StringComparison.OrdinalIgnoreCase)) { Cfg.Access = "readonly"; continue; }
                if (a.Equals("--readonly-all", StringComparison.OrdinalIgnoreCase)) { Cfg.Access = "readonly-all"; continue; }
                if (a.Equals("--readwrite", StringComparison.OrdinalIgnoreCase)) { Cfg.Access = "readwrite"; continue; }
                if (a.Equals("--open", StringComparison.OrdinalIgnoreCase)) { Cfg.Open = true; continue; }
                if (a.Equals("--noopen", StringComparison.OrdinalIgnoreCase)) { Cfg.Open = false; continue; }

                if (a.StartsWith("--token=", StringComparison.OrdinalIgnoreCase))
                {
                    Cfg.Token = a.Substring(8);
                    continue;
                }
                if (a.Equals("--token", StringComparison.OrdinalIgnoreCase))
                {
                    if (i + 1 < args.Length) { i++; Cfg.Token = args[i]; }
                    continue;
                }
                if (a.StartsWith("--notes=", StringComparison.OrdinalIgnoreCase))
                {
                    Cfg.NotesOverride = a.Substring(8);
                    continue;
                }
                if (a.Equals("--notes", StringComparison.OrdinalIgnoreCase))
                {
                    if (i + 1 < args.Length) { i++; Cfg.NotesOverride = args[i]; }
                    continue;
                }
                if (a.Equals("--port", StringComparison.OrdinalIgnoreCase))
                {
                    if (i + 1 < args.Length)
                    {
                        i++;
                        int p;
                        if (int.TryParse(args[i], out p)) Cfg.Port = p;
                    }
                    continue;
                }
                if (a.StartsWith("--config=", StringComparison.OrdinalIgnoreCase))
                {
                    Cfg.ConfigPath = args[i].Substring(9);
                    continue;
                }
                if (a.Equals("--config", StringComparison.OrdinalIgnoreCase))
                {
                    if (i + 1 < args.Length) { i++; Cfg.ConfigPath = args[i]; }
                    continue;
                }

                int num;
                if (positional == 0 && int.TryParse(a, out num)) { Cfg.Port = num; positional++; continue; }

                WriteColor("  未知参数: " + a, ConsoleColor.Yellow);
                WriteColor("  用 KB.exe --help 查看用法", ConsoleColor.Yellow);
                Environment.Exit(1);
            }
        }

        private static void LoadConfigFile()
        {
            if (string.IsNullOrEmpty(Cfg.ConfigPath))
                Cfg.ConfigPath = Path.Combine(ExeDir, "config.txt");

            if (!File.Exists(Cfg.ConfigPath))
            {
                File.WriteAllText(Cfg.ConfigPath, DefaultConfigText(), new UTF8Encoding(false));
                return;
            }

            string[] lines = File.ReadAllLines(Cfg.ConfigPath, Encoding.UTF8);
            for (int i = 0; i < lines.Length; i++)
            {
                string line = lines[i].Trim();
                if (line.Length == 0) continue;
                if (line.StartsWith("#") || line.StartsWith(";")) continue;

                int eq = line.IndexOf('=');
                if (eq <= 0) continue;
                string key = line.Substring(0, eq).Trim().ToLowerInvariant();
                string val = line.Substring(eq + 1).Trim();

                if (key == "port") { int p; if (int.TryParse(val, out p)) Cfg.Port = p; }
                else if (key == "bind") { if (val.Length > 0) Cfg.Bind = val.ToLowerInvariant(); }
                else if (key == "access") { if (val.Length > 0) Cfg.Access = val.ToLowerInvariant(); }
                else if (key == "token") { Cfg.Token = val; }
                else if (key == "open") { Cfg.Open = ParseBool(val); }
                else if (key == "notes") { Cfg.NotesOverride = val; }
            }
        }

        /* 支持把笔记目录指到别处（相对路径按 exe 所在目录解析） */
        private static void ApplyNotesDir()
        {
            if (string.IsNullOrWhiteSpace(Cfg.NotesOverride)) return;
            string p = Cfg.NotesOverride.Trim();
            try
            {
                if (!Path.IsPathRooted(p)) p = Path.Combine(ExeDir, p);
                NotesDir = Path.GetFullPath(p);
            }
            catch
            {
                WriteColor("  配置项 notes 路径无效，已回退到默认 notes 目录", ConsoleColor.Yellow);
            }
        }

        private static bool ParseBool(string s)
        {
            string v = s.Trim().ToLowerInvariant();
            return v == "1" || v == "true" || v == "yes" || v == "on" || v == "是";
        }

        private static string DefaultConfigText()
        {
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("# ============================================");
            sb.AppendLine("#  本地知识库 配置文件");
            sb.AppendLine("#  改完重启程序生效；命令行参数优先级更高");
            sb.AppendLine("# ============================================");
            sb.AppendLine();
            sb.AppendLine("# 端口（建议 1024-65535）");
            sb.AppendLine("port=8080");
            sb.AppendLine();
            sb.AppendLine("# 访问范围");
            sb.AppendLine("#   local = 仅本机");
            sb.AppendLine("#   lan   = 允许局域网访问（无需管理员权限）");
            sb.AppendLine("bind=local");
            sb.AppendLine();
            sb.AppendLine("# 写权限");
            sb.AppendLine("#   readwrite    = 都可以编辑保存");
            sb.AppendLine("#   readonly     = 局域网只读，本机仍可保存");
            sb.AppendLine("#   readonly-all = 全部只读");
            sb.AppendLine("access=readwrite");
            sb.AppendLine();
            sb.AppendLine("# 写令牌（留空表示不需要）");
            sb.AppendLine("token=");
            sb.AppendLine();
            sb.AppendLine("# 笔记目录（留空 = exe 同级的 notes 文件夹；也可填绝对路径）");
            sb.AppendLine("notes=");
            sb.AppendLine();
            sb.AppendLine("# 启动后自动打开浏览器：true / false");
            sb.AppendLine("open=false");
            return sb.ToString();
        }

        /* ================= 数据目录与模板 ================= */

        private static void EnsureDataDir()
        {
            if (!Directory.Exists(NotesDir))
            {
                Directory.CreateDirectory(NotesDir);
                WriteSample(NotesDir, "示例-快速上手.md", SampleQuickStart());
                WriteSample(NotesDir, "示例-任务清单.md", SampleTasks());
                WriteSample(NotesDir, "示例-代码与公式.md", SampleCode());
            }
        }

        private static void WriteSample(string dir, string name, string content)
        {
            string full = Path.Combine(dir, name);
            if (File.Exists(full)) return;
            File.WriteAllText(full, content, new UTF8Encoding(false));
        }

        private static string SampleQuickStart()
        {
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("---");
            sb.AppendLine("id: 示例-快速上手");
            sb.AppendLine("title: \"示例 · 快速上手\"");
            sb.AppendLine("category: \"示例\"");
            sb.AppendLine("tags: [示例, 入门]");
            sb.AppendLine("updateTime: 2026-01-01");
            sb.AppendLine("---");
            sb.AppendLine();
            sb.AppendLine("# 快速上手");
            sb.AppendLine();
            sb.AppendLine("这是 `notes` 目录下的一份普通 Markdown 文件，可以直接编辑。");
            sb.AppendLine();
            sb.AppendLine("## 怎么新增笔记");
            sb.AppendLine();
            sb.AppendLine("1. 点右上角「＋ 新建笔记」");
            sb.AppendLine("2. 填标题、分类、标签");
            sb.AppendLine("3. 写正文，Ctrl+S 保存");
            sb.AppendLine();
            sb.AppendLine("也可以直接在本文件夹里新建一个 `.md` 文件，格式见下方「笔记格式」。");
            sb.AppendLine();
            sb.AppendLine("## 笔记格式");
            sb.AppendLine();
            sb.AppendLine("文件开头的 `---` 之间是元信息，必须包含 id / title / category / tags / updateTime：");
            sb.AppendLine();
            sb.AppendLine("```markdown");
            sb.AppendLine("---");
            sb.AppendLine("id: my-note");
            sb.AppendLine("title: \"标题\"");
            sb.AppendLine("category: \"分类\"");
            sb.AppendLine("tags: [标签1, 标签2]");
            sb.AppendLine("updateTime: 2026-01-01");
            sb.AppendLine("---");
            sb.AppendLine("```");
            sb.AppendLine();
            sb.AppendLine("> 分类是自由文本，写一个新名字就等于新增了一个分类。");
            return sb.ToString();
        }

        private static string SampleTasks()
        {
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("---");
            sb.AppendLine("id: 示例-任务清单");
            sb.AppendLine("title: \"示例 · 任务清单\"");
            sb.AppendLine("category: \"示例\"");
            sb.AppendLine("tags: [示例, 任务]");
            sb.AppendLine("updateTime: 2026-01-01");
            sb.AppendLine("---");
            sb.AppendLine();
            sb.AppendLine("# 任务清单");
            sb.AppendLine();
            sb.AppendLine("勾选状态保存在浏览器本地，不会改动画盘文件。");
            sb.AppendLine();
            sb.AppendLine("- [ ] 整理上周的会议纪要");
            sb.AppendLine("- [ ] 备份 config.txt");
            sb.AppendLine("- [x] 完成首次启动");
            sb.AppendLine();
            sb.AppendLine("## 表格");
            sb.AppendLine();
            sb.AppendLine("| 项目 | 状态 |");
            sb.AppendLine("|------|------|");
            sb.AppendLine("| 服务 | 正常 |");
            sb.AppendLine("| 备份 | 待做 |");
            return sb.ToString();
        }

        private static string SampleCode()
        {
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("---");
            sb.AppendLine("id: 示例-代码与公式");
            sb.AppendLine("title: \"示例 · 代码与公式\"");
            sb.AppendLine("category: \"示例\"");
            sb.AppendLine("tags: [示例, 代码]");
            sb.AppendLine("updateTime: 2026-01-01");
            sb.AppendLine("---");
            sb.AppendLine();
            sb.AppendLine("# 代码与公式");
            sb.AppendLine();
            sb.AppendLine("## 代码块");
            sb.AppendLine();
            sb.AppendLine("```bash");
            sb.AppendLine("# 列出监听的端口");
            sb.AppendLine("netstat -ano | findstr LISTENING");
            sb.AppendLine("```");
            sb.AppendLine();
            sb.AppendLine("## 公式");
            sb.AppendLine();
            sb.AppendLine("块级公式：");
            sb.AppendLine();
            sb.AppendLine("$$");
            sb.AppendLine("E = mc^2");
            sb.AppendLine("$$");
            sb.AppendLine();
            sb.AppendLine("行内公式：$a^2 + b^2 = c^2$");
            sb.AppendLine();
            sb.AppendLine("## 流程图");
            sb.AppendLine();
            sb.AppendLine("```mermaid");
            sb.AppendLine("flowchart LR");
            sb.AppendLine("    A[启动] --> B[打开浏览器]");
            sb.AppendLine("    B --> C[编辑笔记]");
            sb.AppendLine("```");
            return sb.ToString();
        }

        /* ================= 内置资源 ================= */

        private static void LoadAssets()
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            Stream s = asm.GetManifestResourceStream("KB.assets");
            if (s == null) throw new Exception("内置前端资源缺失（打包时未嵌入 assets.zip）");

            using (s)
            using (ZipArchive zip = new ZipArchive(s, ZipArchiveMode.Read))
            {
                foreach (ZipArchiveEntry e in zip.Entries)
                {
                    if (e.FullName.EndsWith("/")) continue;
                    using (Stream es = e.Open())
                    {
                        MemoryStream ms = new MemoryStream();
                        es.CopyTo(ms);
                        string key = e.FullName.Replace('\\', '/').TrimStart('/');
                        Assets[key] = ms.ToArray();
                    }
                }
            }
        }

        private static string MimeType(string path)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            switch (ext)
            {
                case ".html": case ".htm": return "text/html; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".js": case ".mjs": return "application/javascript; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".md": return "text/markdown; charset=utf-8";
                case ".png": return "image/png";
                case ".jpg": case ".jpeg": return "image/jpeg";
                case ".gif": return "image/gif";
                case ".webp": return "image/webp";
                case ".svg": return "image/svg+xml";
                case ".ico": return "image/x-icon";
                case ".woff": return "font/woff";
                case ".woff2": return "font/woff2";
                case ".ttf": return "font/ttf";
                case ".otf": return "font/otf";
                case ".txt": return "text/plain; charset=utf-8";
                default: return "application/octet-stream";
            }
        }

        /* ================= 笔记索引 ================= */

        private static List<NoteMeta> LoadNotes()
        {
            List<NoteMeta> list = new List<NoteMeta>();
            if (!Directory.Exists(NotesDir)) return list;

            string[] files = Directory.GetFiles(NotesDir, "*.md");
            Array.Sort(files, StringComparer.OrdinalIgnoreCase);

            for (int i = 0; i < files.Length; i++)
            {
                string full = files[i];
                try
                {
                    string text = File.ReadAllText(full, Encoding.UTF8);
                    NoteMeta m = ParseFrontmatter(text);
                    string baseName = Path.GetFileNameWithoutExtension(full);
                    if (string.IsNullOrEmpty(m.Id)) m.Id = baseName;
                    if (string.IsNullOrEmpty(m.Title)) m.Title = baseName;
                    if (string.IsNullOrEmpty(m.Category)) m.Category = "未分类";
                    if (string.IsNullOrEmpty(m.UpdateTime))
                        m.UpdateTime = File.GetLastWriteTime(full).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                    m.RelPath = "notes/" + Path.GetFileName(full);
                    m.Size = new FileInfo(full).Length;
                    list.Add(m);
                }
                catch { }
            }
            return list;
        }

        private static NoteMeta ParseFrontmatter(string text)
        {
            NoteMeta m = new NoteMeta();
            if (string.IsNullOrEmpty(text)) return m;

            string[] lines = text.Replace("\r\n", "\n").Split('\n');
            if (lines.Length == 0 || lines[0].Trim() != "---") return m;

            for (int i = 1; i < lines.Length; i++)
            {
                string line = lines[i];
                if (line.Trim() == "---") break;

                int colon = line.IndexOf(':');
                if (colon <= 0) continue;
                string key = line.Substring(0, colon).Trim().ToLowerInvariant();
                string val = line.Substring(colon + 1).Trim();

                if (key == "id") m.Id = Unquote(val);
                else if (key == "title") m.Title = Unquote(val);
                else if (key == "category") m.Category = Unquote(val);
                else if (key == "updateTime".ToLowerInvariant()) m.UpdateTime = Unquote(val);
                else if (key == "tags") m.Tags = ParseTags(val);
            }
            return m;
        }

        private static string Unquote(string s)
        {
            string v = s.Trim();
            if (v.Length >= 2 && v[0] == '"' && v[v.Length - 1] == '"') v = v.Substring(1, v.Length - 2);
            else if (v.Length >= 2 && v[0] == '\'' && v[v.Length - 1] == '\'') v = v.Substring(1, v.Length - 2);
            return v.Replace("\\\"", "\"");
        }

        private static List<string> ParseTags(string val)
        {
            List<string> tags = new List<string>();
            string v = val.Trim();
            if (v.StartsWith("[") && v.EndsWith("]")) v = v.Substring(1, v.Length - 2);
            string[] parts = v.Split(',');
            for (int i = 0; i < parts.Length; i++)
            {
                string t = Unquote(parts[i]);
                if (t.Length > 0) tags.Add(t);
            }
            return tags;
        }

        /* ================= JSON ================= */

        private static string JsonEsc(string s)
        {
            if (s == null) return "";
            StringBuilder sb = new StringBuilder(s.Length + 8);
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < ' ') sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        else sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }

        private static string NotesJson(List<NoteMeta> notes)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append("[");
            for (int i = 0; i < notes.Count; i++)
            {
                NoteMeta n = notes[i];
                if (i > 0) sb.Append(",");
                sb.Append("{\"id\":\"").Append(JsonEsc(n.Id)).Append("\"");
                sb.Append(",\"title\":\"").Append(JsonEsc(n.Title)).Append("\"");
                sb.Append(",\"category\":\"").Append(JsonEsc(n.Category)).Append("\"");
                sb.Append(",\"tags\":[");
                for (int t = 0; t < n.Tags.Count; t++)
                {
                    if (t > 0) sb.Append(",");
                    sb.Append("\"").Append(JsonEsc(n.Tags[t])).Append("\"");
                }
                sb.Append("]");
                sb.Append(",\"updateTime\":\"").Append(JsonEsc(n.UpdateTime)).Append("\"");
                sb.Append(",\"path\":\"").Append(JsonEsc(n.RelPath)).Append("\"");
                sb.Append(",\"size\":").Append(n.Size.ToString(CultureInfo.InvariantCulture));
                sb.Append("}");
            }
            sb.Append("]");
            return sb.ToString();
        }

        private static string JsonGetString(string json, string key)
        {
            if (json == null) return null;
            string pat = "\"" + key + "\"";
            int i = json.IndexOf(pat, StringComparison.Ordinal);
            if (i < 0) return null;
            i = json.IndexOf(':', i + pat.Length);
            if (i < 0) return null;
            i++;
            while (i < json.Length && char.IsWhiteSpace(json[i])) i++;
            if (i >= json.Length || json[i] != '"') return null;
            i++;

            StringBuilder sb = new StringBuilder();
            while (i < json.Length)
            {
                char c = json[i];
                if (c == '"') return sb.ToString();
                if (c == '\\' && i + 1 < json.Length)
                {
                    i++;
                    char e = json[i];
                    if (e == 'n') sb.Append('\n');
                    else if (e == 'r') sb.Append('\r');
                    else if (e == 't') sb.Append('\t');
                    else if (e == 'b') sb.Append('\b');
                    else if (e == 'f') sb.Append('\f');
                    else if (e == 'u' && i + 4 < json.Length)
                    {
                        string hex = json.Substring(i + 1, 4);
                        int cp;
                        if (int.TryParse(hex, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out cp))
                            sb.Append((char)cp);
                        i += 4;
                    }
                    else sb.Append(e);
                }
                else sb.Append(c);
                i++;
            }
            return sb.ToString();
        }

        /* ================= 写权限判定 ================= */

        private static bool IsFullReadOnly()
        {
            string a = (Cfg.Access == null ? "readwrite" : Cfg.Access).ToLowerInvariant();
            if (a == "readonly-all") return true;
            if (a == "readonly" && Cfg.Bind != "lan") return true;
            return false;
        }

        private static bool IsRemoteReadOnly()
        {
            string a = (Cfg.Access == null ? "readwrite" : Cfg.Access).ToLowerInvariant();
            return a == "readonly" && Cfg.Bind == "lan";
        }

        /* ================= 服务器 ================= */

        private static int RunServer()
        {
            IPAddress addr = Cfg.Bind == "lan" ? IPAddress.Any : IPAddress.Loopback;
            try
            {
                Listener = new TcpListener(addr, Cfg.Port);
                Listener.Start();
            }
            catch (Exception ex)
            {
                WriteColor("  无法监听端口 " + Cfg.Port + "：" + ex.Message, ConsoleColor.Red);
                WriteColor("  端口可能被占用，换一个试试：KB.exe 8081", ConsoleColor.Yellow);
                return 1;
            }

            PrintBanner();

            if (Cfg.Open) TryOpenBrowser();

            Thread worker = new Thread(AcceptLoop);
            worker.IsBackground = true;
            worker.Start();

            ConsoleCancelEventHandler cancelHandler = delegate(object sender, ConsoleCancelEventArgs e)
            {
                e.Cancel = true;
                Stopping = true;
            };
            Console.CancelKeyPress += cancelHandler;

            while (!Stopping)
            {
                try
                {
                    if (Console.KeyAvailable)
                    {
                        ConsoleKeyInfo k = Console.ReadKey(true);
                        if (k.Key == ConsoleKey.Q || k.Key == ConsoleKey.Escape) Stopping = true;
                    }
                }
                catch { Thread.Sleep(150); }
                Thread.Sleep(100);
            }

            try { Listener.Stop(); } catch { }
            Console.WriteLine();
            WriteColor("  已停止。", ConsoleColor.Green);
            return 0;
        }

        private static void AcceptLoop()
        {
            while (!Stopping)
            {
                try
                {
                    if (!Listener.Pending())
                    {
                        Thread.Sleep(60);
                        continue;
                    }
                    TcpClient client = Listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(HandleClient, client);
                }
                catch
                {
                    if (!Stopping) Thread.Sleep(60);
                }
            }
        }

        private static void HandleClient(object state)
        {
            TcpClient client = (TcpClient)state;
            try
            {
                client.ReceiveTimeout = 20000;
                client.SendTimeout = 20000;
                using (client)
                using (NetworkStream ns = client.GetStream())
                {
                    string method, path;
                    Dictionary<string, string> headers;
                    byte[] body;
                    if (!ReadRequest(ns, out method, out path, out headers, out body)) return;

                    IPEndPoint ep = null;
                    try { ep = (IPEndPoint)client.Client.RemoteEndPoint; } catch { }
                    bool isLocal = IsLoopback(ep);

                    Route(ns, method, path, headers, body, isLocal, ep);
                }
            }
            catch
            {
                try { client.Close(); } catch { }
            }
        }

        private static void Route(NetworkStream ns, string method, string path, Dictionary<string, string> headers,
                                  byte[] body, bool isLocal, IPEndPoint ep)
        {
            if (path == "/api/notes" && method == "GET")
            {
                List<NoteMeta> notes = LoadNotes();
                Send(ns, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(NotesJson(notes)));
                return;
            }

            if (path == "/api/meta" && method == "GET")
            {
                StringBuilder sb = new StringBuilder();
                sb.Append("{\"tokenRequired\":").Append(Cfg.Token.Length > 0 ? "true" : "false");
                sb.Append(",\"readOnlyAll\":").Append(IsFullReadOnly() ? "true" : "false");
                sb.Append(",\"lan\":").Append(Cfg.Bind == "lan" ? "true" : "false");
                sb.Append(",\"localClient\":").Append(isLocal ? "true" : "false");
                sb.Append("}");
                Send(ns, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString()));
                return;
            }

            if (path == "/api/save")
            {
                if (method != "POST") { SendError(ns, 405, "该接口只接受 POST。"); return; }
                HandleSave(ns, headers, body, isLocal, ep);
                return;
            }

            if (path.StartsWith("/notes/", StringComparison.OrdinalIgnoreCase))
            {
                ServeNoteFile(ns, path.Substring(7));
                return;
            }

            ServeAsset(ns, path);
        }

        private static void HandleSave(NetworkStream ns, Dictionary<string, string> headers, byte[] body,
                                       bool isLocal, IPEndPoint ep)
        {
            if (IsFullReadOnly())
            {
                SendError(ns, 403, "服务器处于完全只读模式，不允许写入（本机同样受限）。");
                return;
            }
            if (IsRemoteReadOnly() && !isLocal)
            {
                string ip = ep == null ? "?" : ep.Address.ToString();
                SendError(ns, 403, "局域网只读模式：只有本机（127.0.0.1）可以保存，来自 " + ip + " 的写入被拒绝。");
                return;
            }
            if (Cfg.Token.Length > 0)
            {
                string provided;
                if (!headers.TryGetValue("X-KB-Token", out provided) || provided != Cfg.Token)
                {
                    SendError(ns, 401, "写接口令牌无效或缺失（需要 X-KB-Token 头）。");
                    return;
                }
            }

            string json = Encoding.UTF8.GetString(body);
            string relPath = JsonGetString(json, "path");
            string content = JsonGetString(json, "content");
            if (string.IsNullOrEmpty(relPath)) { SendError(ns, 400, "缺少 path 字段。"); return; }
            if (content == null) content = "";

            if (!IsSafeNotePath(relPath))
            {
                SendError(ns, 400, "非法路径：" + relPath + "（只允许 notes/ 目录下的 .md 文件）");
                return;
            }

            string fileName = relPath.Substring(6);
            string target = Path.Combine(NotesDir, fileName);
            try
            {
                string full = Path.GetFullPath(target);
                string root = Path.GetFullPath(NotesDir).TrimEnd('\\') + Path.DirectorySeparatorChar;
                if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                {
                    SendError(ns, 403, "路径越界，已拒绝。");
                    return;
                }
                if (!Directory.Exists(NotesDir)) Directory.CreateDirectory(NotesDir);

                string tmp = full + ".tmp";
                File.WriteAllText(tmp, content, new UTF8Encoding(false));
                if (File.Exists(full))
                {
                    try { File.Replace(tmp, full, null); }
                    catch
                    {
                        File.Delete(full);
                        File.Move(tmp, full);
                    }
                }
                else
                {
                    File.Move(tmp, full);
                }
            }
            catch (Exception ex)
            {
                SendError(ns, 500, "写入失败：" + ex.Message);
                return;
            }

            byte[] bytes = Encoding.UTF8.GetBytes(content);
            StringBuilder sb = new StringBuilder();
            sb.Append("{\"ok\":true,\"path\":\"").Append(JsonEsc(relPath)).Append("\"");
            sb.Append(",\"bytes\":").Append(bytes.Length.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"savedAt\":\"").Append(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture)).Append("\"}");
            Send(ns, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString()));
        }

        private static bool IsSafeNotePath(string relPath)
        {
            if (string.IsNullOrEmpty(relPath)) return false;
            if (!relPath.StartsWith("notes/", StringComparison.OrdinalIgnoreCase)) return false;
            if (relPath.IndexOf("..", StringComparison.Ordinal) >= 0) return false;
            if (relPath.IndexOf('\\') >= 0 || relPath.IndexOf('/') != 5) return false;
            if (!relPath.EndsWith(".md", StringComparison.OrdinalIgnoreCase)) return false;
            if (relPath.Length <= 9) return false;
            string name = relPath.Substring(6);
            for (int i = 0; i < name.Length; i++)
            {
                char c = name[i];
                bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                          || c == '_' || c == '-' || c == '.' || c >= 0x4E00;
                if (!ok) return false;
            }
            return true;
        }

        private static void ServeNoteFile(NetworkStream ns, string name)
        {
            if (string.IsNullOrEmpty(name) || name.IndexOf("..", StringComparison.Ordinal) >= 0
                || name.IndexOf('/') >= 0 || name.IndexOf('\\') >= 0
                || !name.EndsWith(".md", StringComparison.OrdinalIgnoreCase))
            {
                SendError(ns, 403, "非法路径");
                return;
            }
            string full = Path.Combine(NotesDir, name);
            if (!File.Exists(full)) { Send(ns, 404, "Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("404 Not Found")); return; }
            try
            {
                byte[] data = File.ReadAllBytes(full);
                Send(ns, 200, "OK", "text/markdown; charset=utf-8", data);
            }
            catch { Send(ns, 500, "Internal Server Error", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("500")); }
        }

        private static void ServeAsset(NetworkStream ns, string path)
        {
            string key = path.TrimStart('/');
            if (key.Length == 0) key = "index.html";
            key = key.Replace('\\', '/');
            if (key.IndexOf("..", StringComparison.Ordinal) >= 0)
            {
                Send(ns, 403, "Forbidden", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("403 Forbidden"));
                return;
            }
            byte[] data;
            if (Assets.TryGetValue(key, out data))
            {
                Send(ns, 200, "OK", MimeType(key), data);
                return;
            }
            Send(ns, 404, "Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("404 Not Found"));
        }

        /* ================= HTTP 底层 ================= */

        private static bool ReadRequest(NetworkStream ns, out string method, out string path,
                                        out Dictionary<string, string> headers, out byte[] body)
        {
            method = null; path = null; body = new byte[0];
            headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            MemoryStream ms = new MemoryStream();
            byte[] buf = new byte[4096];
            int headerEnd = -1;

            while (headerEnd < 0)
            {
                int n = ns.Read(buf, 0, buf.Length);
                if (n <= 0) return false;
                ms.Write(buf, 0, n);
                headerEnd = FindHeaderEnd(ms.GetBuffer(), (int)ms.Length);
                if (ms.Length > 65536) return false;
            }

            byte[] all = ms.ToArray();
            string head = Encoding.UTF8.GetString(all, 0, headerEnd);
            string[] lines = head.Split(new string[] { "\r\n" }, StringSplitOptions.None);
            if (lines.Length == 0) return false;

            string[] first = lines[0].Split(' ');
            if (first.Length < 2) return false;
            method = first[0].ToUpperInvariant();
            path = first[1];
            int q = path.IndexOf('?');
            if (q >= 0) path = path.Substring(0, q);
            try { path = Uri.UnescapeDataString(path); } catch { }

            for (int i = 1; i < lines.Length; i++)
            {
                int c = lines[i].IndexOf(':');
                if (c <= 0) continue;
                headers[lines[i].Substring(0, c).Trim()] = lines[i].Substring(c + 1).Trim();
            }

            int contentLength = 0;
            string cl;
            if (headers.TryGetValue("Content-Length", out cl)) int.TryParse(cl, out contentLength);
            if (contentLength < 0 || contentLength > 8 * 1024 * 1024) return false;

            int bodyStart = headerEnd + 4;
            MemoryStream bs = new MemoryStream();
            int already = all.Length - bodyStart;
            if (already > 0) bs.Write(all, bodyStart, already);

            while (bs.Length < contentLength)
            {
                int n = ns.Read(buf, 0, buf.Length);
                if (n <= 0) break;
                bs.Write(buf, 0, n);
            }
            byte[] raw = bs.ToArray();
            if (raw.Length > contentLength && contentLength > 0)
            {
                body = new byte[contentLength];
                Array.Copy(raw, body, contentLength);
            }
            else body = raw;

            return true;
        }

        private static int FindHeaderEnd(byte[] buf, int len)
        {
            for (int i = 0; i + 3 < len; i++)
            {
                if (buf[i] == 13 && buf[i + 1] == 10 && buf[i + 2] == 13 && buf[i + 3] == 10) return i;
            }
            return -1;
        }

        private static void Send(NetworkStream ns, int code, string reason, string contentType, byte[] body)
        {
            StringBuilder head = new StringBuilder();
            head.Append("HTTP/1.1 ").Append(code).Append(' ').Append(reason).Append("\r\n");
            head.Append("Content-Type: ").Append(contentType).Append("\r\n");
            head.Append("Content-Length: ").Append(body.Length.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
            head.Append("Cache-Control: no-store\r\n");
            head.Append("Connection: close\r\n");
            head.Append("\r\n");

            byte[] hb = Encoding.ASCII.GetBytes(head.ToString());
            ns.Write(hb, 0, hb.Length);
            if (body.Length > 0) ns.Write(body, 0, body.Length);
            ns.Flush();
        }

        private static void SendError(NetworkStream ns, int code, string message)
        {
            string reason = code == 400 ? "Bad Request"
                          : code == 401 ? "Unauthorized"
                          : code == 403 ? "Forbidden"
                          : code == 405 ? "Method Not Allowed"
                          : "Internal Server Error";
            string json = "{\"error\":\"" + JsonEsc(message) + "\",\"code\":" + code + "}";
            Send(ns, code, reason, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
        }

        /* ================= 控制台 ================= */

        private static List<string> GetLocalIPv4()
        {
            List<string> list = new List<string>();
            try
            {
                NetworkInterface[] nics = NetworkInterface.GetAllNetworkInterfaces();
                for (int i = 0; i < nics.Length; i++)
                {
                    NetworkInterface ni = nics[i];
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    UnicastIPAddressInformationCollection addrs = ni.GetIPProperties().UnicastAddresses;
                    foreach (UnicastIPAddressInformation a in addrs)
                    {
                        if (a.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                        string s = a.Address.ToString();
                        if (s.StartsWith("127.") || s.StartsWith("169.254.")) continue;
                        list.Add(s);
                    }
                }
            }
            catch { }
            return list;
        }

        private static void PrintBanner()
        {
            Console.WriteLine();
            WriteColor("==============================================================", ConsoleColor.Cyan);
            WriteColor("  本地知识库", ConsoleColor.Green);
            WriteColor("==============================================================", ConsoleColor.Cyan);
            Console.WriteLine("  程序目录   : " + ExeDir);
            Console.WriteLine("  笔记目录   : " + NotesDir);
            Console.WriteLine("  配置文件   : " + Cfg.ConfigPath);

            bool lan = Cfg.Bind == "lan";
            Console.WriteLine("  访问范围   : " + (lan ? "本机 + 局域网" : "仅本机 127.0.0.1"));

            bool fullRo = IsFullReadOnly();
            if (fullRo) Console.WriteLine("  写权限     : 完全只读（本机也不能保存）");
            else if (IsRemoteReadOnly()) Console.WriteLine("  写权限     : 局域网只读 / 本机可保存");
            else Console.WriteLine("  写权限     : 允许保存");
            if (Cfg.Token.Length > 0) Console.WriteLine("  写令牌     : 已启用（需 X-KB-Token 头）");

            WriteColor("--------------------------------------------------------------", ConsoleColor.DarkGray);
            WriteColor("  本机访问   : http://127.0.0.1:" + Cfg.Port + "/", ConsoleColor.Green);
            if (lan)
            {
                List<string> ips = GetLocalIPv4();
                if (ips.Count == 0) Console.WriteLine("  局域网访问 : 未检测到可用网卡地址");
                for (int i = 0; i < ips.Count; i++)
                    WriteColor("  局域网访问 : http://" + ips[i] + ":" + Cfg.Port + "/", ConsoleColor.Green);
            }
            else
            {
                Console.WriteLine("  局域网访问 : 未开启（--lan 或 config.txt 里 bind=lan）");
            }
            WriteColor("--------------------------------------------------------------", ConsoleColor.DarkGray);
            WriteColor("  停止服务：按 Q 或 Esc，或 Ctrl+C", ConsoleColor.White);
            WriteColor("==============================================================", ConsoleColor.Cyan);
            Console.WriteLine();
        }

        private static void TryOpenBrowser()
        {
            try
            {
                string url = "http://127.0.0.1:" + Cfg.Port + "/";
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch { }
        }
    }
}
