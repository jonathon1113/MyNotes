using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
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
        public bool Log = true;             // 是否写日志
        public bool Hide = false;           // 无控制台窗口运行
        public bool Console = false;      // 是否附加控制台窗口（默认完全无窗口）
        public string Allow = "";           // 局域网访问白名单（IP 或 CIDR，逗号分隔）
        public string CategoryOrder = "";   // 左侧分类自定义顺序（| , ; 分隔）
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
        private static string ImageDir = "image";
        private static readonly Dictionary<string, byte[]> Assets =
            new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        private static readonly Dictionary<string, string> AssetETag =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private static bool ConsoleReady = false;
        private static volatile bool Stopping = false;
        private static volatile bool RestartRequested = false;
        private static string[] OriginalArgs = new string[0];
        private static TcpListener Listener = null;

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AttachConsole(int dwProcessId);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AllocConsole();
        [DllImport("kernel32.dll")]
        private static extern uint GetConsoleOutputCP();
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

        private static int Main(string[] args)
        {
            ExeDir = ResolveExeDir();
            NotesDir = Path.Combine(ExeDir, "notes");
            ImageDir = Path.Combine(ExeDir, "image");

            if (HasFlag(args, "-h") || HasFlag(args, "--help"))
            {
                // 从 cmd 运行时附着到父控制台；双击运行时用说明弹窗，避免无反馈。
                InitConsole(false);
                ShowHelp();
                return 0;
            }

            try
            {
                OriginalArgs = args ?? new string[0];
                Cfg.ConfigPath = Path.Combine(ExeDir, "config.txt");
                // 顺序很重要：先读配置文件，再用命令行覆盖。
                // 但 --config 必须最先处理，才能读对文件。
                PreScanConfigPath(args);
                LoadConfigFile();
                // GUI 子系统程序默认完全没有控制台；只有用户明确要求时才创建。
                InitConsole(ShouldShowConsole(args));
                ParseArgs(args);
                ApplyNotesDir();
                LoadAssets();
                EnsureDataDir();
                MigrateImagesFromNotes();
                InitLog();
                return RunServer();
            }
            catch (Exception ex)
            {
                ReportError("启动失败：" + ex.Message);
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
            if (!ConsoleReady) return;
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
            if (!ConsoleReady)
            {
                ReportInfo(PlainHelpText(), "本地知识库 - 帮助");
                return;
            }
            string exe = ExeDisplayName();
            // 列宽按最长的那条示例算，避免 exe 名字变长后把说明挤掉
            string[] samples = new string[] {
                exe,
                exe + " 8081",
                exe + " --lan",
                exe + " --lan --readonly",
                exe + " --lan --readonly-all",
                exe + " --lan --token=abc123",
                exe + " --open"
            };
            int w = 0;
            for (int i = 0; i < samples.Length; i++) if (samples[i].Length > w) w = samples[i].Length;
            w += 2;

            Console.WriteLine();
            WriteColor("  本地知识库 · 服务器", ConsoleColor.Cyan);
            WriteColor("  ────────────────────────────────────────────────────────────", ConsoleColor.DarkGray);
            Console.WriteLine();
            WriteColor("  用法", ConsoleColor.White);
            Console.WriteLine("    " + exe + " [端口] [选项…]");
            Console.WriteLine();
            WriteColor("  示例", ConsoleColor.White);
            Console.WriteLine("    " + exe.PadRight(w) + "按 config.txt 运行");
            Console.WriteLine("    " + (exe + " 8081").PadRight(w) + "换端口");
            Console.WriteLine("    " + (exe + " --lan").PadRight(w) + "允许局域网访问（无需管理员）");
            Console.WriteLine("    " + (exe + " --lan --readonly").PadRight(w) + "局域网只读，本机仍可编辑");
            Console.WriteLine("    " + (exe + " --lan --readonly-all").PadRight(w) + "所有人只读");
            Console.WriteLine("    " + (exe + " --lan --token=abc123").PadRight(w) + "局域网可写（需令牌）");
            Console.WriteLine("    " + (exe + " --open").PadRight(w) + "启动后自动打开浏览器");
            Console.WriteLine();
            WriteColor("  选项", ConsoleColor.White);
            Console.WriteLine("    --port N          端口（等价于第一个数字参数）");
            Console.WriteLine("    --lan / --local   是否监听局域网");
            Console.WriteLine("    --readwrite       可编辑（默认）");
            Console.WriteLine("    --readonly        局域网只读，本机可写");
            Console.WriteLine("    --readonly-all    全部只读");
            Console.WriteLine("    --token=xxx       写接口令牌");
            Console.WriteLine("    --allow=ip[,ip/24] 局域网白名单（本机始终可访问）");
            Console.WriteLine("    --notes path      指定笔记目录（默认 exe 同级 notes）");
            Console.WriteLine("    --log / --no-log  是否写日志（默认写，日志在 log 目录）");
            Console.WriteLine("    --console         显示控制台窗口，并实时输出日志（调试用）");
            Console.WriteLine("    --no-console      强制不显示控制台窗口");
            Console.WriteLine("    --hide            旧版兼容：保持后台无窗口运行");
            Console.WriteLine("    --open            启动后自动打开浏览器");
            Console.WriteLine("    --config path     使用指定的配置文件");
            Console.WriteLine("    -h, --help        显示本帮助");
            Console.WriteLine();
            WriteColor("  配置文件", ConsoleColor.White);
            Console.WriteLine("    首次运行会在 exe 同级生成 config.txt，可直接编辑；");
            Console.WriteLine("    命令行参数优先级高于配置文件。");
            Console.WriteLine();
            WriteColor("  日志", ConsoleColor.White);
            Console.WriteLine("    自动写入 exe 同级的 log 目录，单个文件满 10 MB 自动滚动；");
            Console.WriteLine("    当前文件 mynotes.log，滚动后旧文件为 mynotes-2.log。");
            Console.WriteLine();
            WriteColor("  停止服务", ConsoleColor.White);
            Console.WriteLine("    在窗口按 Q 或 Esc，或按 Ctrl+C。");
            Console.WriteLine("    无窗口运行时，可用网页右上角的「重启 / 停止」按钮（仅本机可见）。");
            Console.WriteLine();
        }

        /* 帮助里显示真实文件名，而不是写死的程序名 */
        private static string PlainHelpText()
        {
            string exe = ExeDisplayName();
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("用法:");
            sb.AppendLine("  " + exe + " [端口] [选项...]");
            sb.AppendLine();
            sb.AppendLine("常用:");
            sb.AppendLine("  " + exe + "                    按 config.txt 运行（无窗口）");
            sb.AppendLine("  " + exe + " 8081               换端口");
            sb.AppendLine("  " + exe + " --console          显示控制台并实时输出日志（调试用）");
            sb.AppendLine("  " + exe + " --no-console       强制后台无窗口");
            sb.AppendLine("  " + exe + " --lan              允许局域网访问");
            sb.AppendLine("  " + exe + " --lan --readonly   局域网只读，本机可编辑");
            sb.AppendLine("  " + exe + " --lan --allow=192.168.1.0/24  限制网段");
            sb.AppendLine("  " + exe + " --open             启动后自动打开浏览器");
            sb.AppendLine();
            sb.AppendLine("其它选项:");
            sb.AppendLine("  --token=xxx        写接口令牌");
            sb.AppendLine("  --notes path       指定笔记目录");
            sb.AppendLine("  --config path      指定配置文件");
            sb.AppendLine("  --no-log           本次不写日志");
            sb.AppendLine("  --hide             旧版兼容：后台无窗口");
            sb.AppendLine();
            sb.AppendLine("停止服务：网页右上角「停止」按钮（仅 127.0.0.1 可见）");
            sb.Append("         或任务管理器结束进程");
            return sb.ToString();
        }

        private static string ExeDisplayName()
        {
            try
            {
                string loc = Assembly.GetExecutingAssembly().Location;
                if (!string.IsNullOrEmpty(loc))
                {
                    string n = Path.GetFileName(loc);
                    if (!string.IsNullOrEmpty(n)) return n;
                }
            }
            catch { }
            return "MyNotes.exe";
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
                if (a.Equals("--log", StringComparison.OrdinalIgnoreCase)) { Cfg.Log = true; continue; }
                if (a.Equals("--no-log", StringComparison.OrdinalIgnoreCase)) { Cfg.Log = false; continue; }
                if (a.Equals("--console", StringComparison.OrdinalIgnoreCase)) { Cfg.Console = true; continue; }
                if (a.Equals("--no-console", StringComparison.OrdinalIgnoreCase)) { Cfg.Console = false; continue; }
                if (a.Equals("--hide", StringComparison.OrdinalIgnoreCase) ||
                    a.Equals("--silent", StringComparison.OrdinalIgnoreCase) ||
                    a.Equals("--background", StringComparison.OrdinalIgnoreCase)) { Cfg.Hide = true; continue; }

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
                if (a.StartsWith("--allow=", StringComparison.OrdinalIgnoreCase))
                {
                    Cfg.Allow = a.Substring(8);
                    continue;
                }
                if (a.Equals("--allow", StringComparison.OrdinalIgnoreCase))
                {
                    if (i + 1 < args.Length) { i++; Cfg.Allow = args[i]; }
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

                ReportError("未知参数: " + a + Environment.NewLine +
                            "用 " + ExeDisplayName() + " --help 查看用法");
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
                else if (key == "log") { Cfg.Log = ParseBool(val); }
                else if (key == "hide") { Cfg.Hide = ParseBool(val); }
                else if (key == "console") { Cfg.Console = ParseBool(val); }
                else if (key == "allow") { Cfg.Allow = val; }
                else if (key == "category_order" || key == "categoryorder") { Cfg.CategoryOrder = val; }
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
            sb.AppendLine("# 左侧分类的自定义顺序（可选）");
            sb.AppendLine("# 按这里列出的顺序显示；未列出的分类排在后面");
            sb.AppendLine("# 用 | 或逗号分隔，例：category_order=开始使用|工作|学习|生活");
            sb.AppendLine("category_order=");
            sb.AppendLine();
            sb.AppendLine("# 启动后自动打开浏览器：true / false");
            sb.AppendLine("open=false");
            sb.AppendLine();
            sb.AppendLine("# 是否写日志到 log 目录：true / false");
            sb.AppendLine("# 单个日志满 10 MB 会自动滚动（mynotes.log -> mynotes-2.log）");
            sb.AppendLine("log=true");
            sb.AppendLine();
            sb.AppendLine("# 是否显示控制台窗口，并同步输出日志（默认 false：完全无窗口，不占任务栏）");
            sb.AppendLine("# 调试时可改为 true，或启动时加 --console");
            sb.AppendLine("console=false");
            sb.AppendLine();
            sb.AppendLine("# 旧版兼容项：true 表示保持后台无窗口；默认已经是无窗口");
            sb.AppendLine("hide=false");
            sb.AppendLine();
            sb.AppendLine("# 局域网访问白名单（只在 bind=lan 时生效；留空表示不限）");
            sb.AppendLine("# 支持单个 IP 或 CIDR 网段，逗号分隔。本机 127.0.0.1 始终可访问。");
            sb.AppendLine("# 例：allow=192.168.1.10,192.168.1.0/24");
            sb.AppendLine("allow=");
            return sb.ToString();
        }

        /* ================= 数据目录与模板 ================= */

        private static void EnsureDataDir()
        {
            bool firstRun = !Directory.Exists(NotesDir);

            if (firstRun) Directory.CreateDirectory(NotesDir);
            if (!Directory.Exists(ImageDir)) Directory.CreateDirectory(ImageDir);

            // 内置示例（打包时放在 samples/ 下）首次运行释放：
            //   .md   -> notes\
            //   图片  -> image\
            int wrote = 0;
            if (firstRun)
            {
                foreach (KeyValuePair<string, byte[]> kv in Assets)
                {
                    if (!kv.Key.StartsWith("samples/", StringComparison.OrdinalIgnoreCase)) continue;
                    string name = kv.Key.Substring(8);
                    if (name.Length == 0 || name.IndexOf('/') >= 0) continue;

                    bool isMd = name.EndsWith(".md", StringComparison.OrdinalIgnoreCase);
                    string destDir = isMd ? NotesDir : ImageDir;
                    string dest = Path.Combine(destDir, name);
                    if (File.Exists(dest)) continue;
                    try
                    {
                        File.WriteAllBytes(dest, kv.Value);
                        if (isMd) wrote++;
                    }
                    catch { }
                }
            }

            // 兜底：万一没嵌入示例，至少给一篇能打开的最小笔记
            if (wrote == 0)
            {
                if (!firstRun) return;
                StringBuilder sb = new StringBuilder();
                sb.AppendLine("---");
                sb.AppendLine("id: welcome");
                sb.AppendLine("title: \"欢迎使用\"");
                sb.AppendLine("category: \"开始使用\"");
                sb.AppendLine("tags: [入门]");
                sb.AppendLine("updateTime: " + DateTime.Now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
                sb.AppendLine("---");
                sb.AppendLine();
                sb.AppendLine("# 欢迎使用");
                sb.AppendLine();
                sb.AppendLine("把你的 Markdown 文件放进 notes 文件夹，刷新页面即可看到。");
                File.WriteAllText(Path.Combine(NotesDir, "welcome.md"), sb.ToString(), new UTF8Encoding(false));
            }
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
                        byte[] data = ms.ToArray();
                        Assets[key] = data;
                        AssetETag[key] = HashHex(data);
                    }
                }
            }
        }

        private static string HashHex(byte[] data)
        {
            using (MD5 md5 = MD5.Create())
            {
                byte[] h = md5.ComputeHash(data);
                StringBuilder sb = new StringBuilder(h.Length * 2);
                for (int i = 0; i < h.Length; i++) sb.Append(h[i].ToString("x2", CultureInfo.InvariantCulture));
                return sb.ToString();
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
            // Ctrl+C 只注册一次（重启时不要重复挂）
            if (ConsoleReady)
            {
                ConsoleCancelEventHandler cancelHandler = delegate(object sender, ConsoleCancelEventArgs e)
                {
                    e.Cancel = true;
                    Stopping = true;
                };
                Console.CancelKeyPress += cancelHandler;
            }

            bool firstRun = true;
            while (true)
            {
                RestartRequested = false;
                Stopping = false;

                IPAddress addr = Cfg.Bind == "lan" ? IPAddress.Any : IPAddress.Loopback;
                // 首次启动只试一次（端口占用要立刻报错）；
                // 重启时旧连接可能还没释放，重试几秒
                if (!TryStartListener(addr, !firstRun)) return 1;
                firstRun = false;

                PrintBanner();
                Log.Info("服务已启动 http://127.0.0.1:" + Cfg.Port + "/  监听=" + addr.ToString());

                if (Cfg.Open) TryOpenBrowser();

                Thread worker = new Thread(AcceptLoop);
                worker.IsBackground = true;
                worker.Start();

                while (!Stopping)
                {
                    if (ConsoleReady)
                    {
                        try
                        {
                            if (Console.KeyAvailable)
                            {
                                ConsoleKeyInfo k = Console.ReadKey(true);
                                if (k.Key == ConsoleKey.Q || k.Key == ConsoleKey.Escape) Stopping = true;
                            }
                        }
                        catch { }
                    }
                    Thread.Sleep(120);
                }

                try { Listener.Stop(); } catch { }
                Thread.Sleep(250);   // 给系统一点时间释放端口

                if (RestartRequested)
                {
                    WriteColor("  正在重启…", ConsoleColor.Yellow);
                    Log.Info("==== 重启 ====");
                    ReloadConfig();
                    continue;
                }

                WriteColor("  已停止。", ConsoleColor.Green);
                Log.Info("==== 停止 ====");
                return 0;
            }
        }

        private static bool TryStartListener(IPAddress addr, bool allowRetry)
        {
            int attempts = allowRetry ? 15 : 1;
            Exception last = null;
            for (int i = 0; i < attempts; i++)
            {
                try
                {
                    Listener = new TcpListener(addr, Cfg.Port);
                    Listener.Start();
                    return true;
                }
                catch (Exception ex)
                {
                    last = ex;
                    if (i < attempts - 1) Thread.Sleep(200);
                }
            }
            string message = "无法监听端口 " + Cfg.Port + "：" + last.Message + Environment.NewLine +
                             "端口可能被占用，换一个试试：" + ExeDisplayName() + " 8081";
            ReportError(message);
            Log.Error("监听端口失败 " + Cfg.Port + " : " + last.Message);
            return false;
        }

        /* 重启时重新读取 config.txt（改了配置不用手动退出重开） */
        private static void ReloadConfig()
        {
            try
            {
                ResetDefaults();
                Cfg.ConfigPath = Path.Combine(ExeDir, "config.txt");
                PreScanConfigPath(OriginalArgs);
                LoadConfigFile();
                ParseArgs(OriginalArgs);   // 重新套用命令行覆盖，否则端口会跳回默认值
                ApplyNotesDir();
                Log.Info("已重新读取配置：端口=" + Cfg.Port + " 绑定=" + Cfg.Bind
                         + " 权限=" + Cfg.Access + " 令牌=" + (Cfg.Token.Length > 0 ? "启用" : "关闭"));
            }
            catch (Exception ex)
            {
                Log.Error("重新读取配置失败：" + ex.Message);
            }
        }

        private static void ResetDefaults()
        {
            Cfg.Port = 8080;
            Cfg.Bind = "local";
            Cfg.Access = "readwrite";
            Cfg.Token = "";
            Cfg.Open = false;
            Cfg.NotesOverride = "";
            Cfg.Log = true;
            Cfg.Hide = false;
            Cfg.Console = false;
            Cfg.CategoryOrder = "";
        }

        private static void AcceptLoop()
        {
            while (!Stopping)
            {
                try
                {
                    // 阻塞等待连接：不再轮询，新连接没有任何额外延迟
                    // （之前每 60ms 轮询一次，首屏 30 多个资源会被拖慢）
                    TcpClient client = Listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(HandleClient, client);
                }
                catch
                {
                    if (Stopping) break;
                    Thread.Sleep(50);
                }
            }
        }

        private static void HandleClient(object state)
        {
            TcpClient client = (TcpClient)state;
            Stopwatch sw = Stopwatch.StartNew();
            string ip = "?";
            try
            {
                client.ReceiveTimeout = 20000;
                client.SendTimeout = 20000;
                using (client)
                using (NetworkStream ns = client.GetStream())
                {
                    string method, path;
                    string query;
                    Dictionary<string, string> headers;
                    byte[] body;
                    if (!ReadRequest(ns, out method, out path, out query, out headers, out body)) return;

                    IPEndPoint ep = null;
                    try { ep = (IPEndPoint)client.Client.RemoteEndPoint; } catch { }
                    bool isLocal = IsLoopback(ep);
                    ip = ep == null ? "?" : ep.Address.ToString();

                    int status = Route(ns, method, path, query, headers, body, isLocal, ep);
                    sw.Stop();

                    // 静态资源量太大，只在出错或非 200/304 时记录，避免日志被刷爆
                    bool isAsset = !(path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
                                  || path.StartsWith("/notes/", StringComparison.OrdinalIgnoreCase));
                    if (!isAsset || (status != 200 && status != 304))
                    {
                        Log.Info(ip + " " + method + " " + path + " -> " + status + " (" + sw.ElapsedMilliseconds + "ms)");
                    }
                }
            }
            catch (Exception ex)
            {
                sw.Stop();
                Log.Error("请求处理异常 来源=" + ip + " : " + ex.Message);
                try { client.Close(); } catch { }
            }
        }

        private static int Route(NetworkStream ns, string method, string path, string query,
                                 Dictionary<string, string> headers, byte[] body, bool isLocal, IPEndPoint ep)
        {
            // 局域网白名单：只拦截数据接口，静态页面仍然放行，
            // 这样未授权来源能看到页面并读到明确的拒绝原因，而不是一片空白。
            bool dataPath = path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
                         || path.StartsWith("/notes/", StringComparison.OrdinalIgnoreCase)
                         || path.StartsWith("/image/", StringComparison.OrdinalIgnoreCase);
            if (dataPath && !isLocal && !IsAddressAllowed(ep))
            {
                string ip = ep == null ? "?" : ep.Address.ToString();
                Log.Warn("拒绝访问（不在白名单）来源=" + ip + " 路径=" + path);
                return SendError(ns, 403, "该 IP（" + ip + "）不在允许访问的列表中，请在 config.txt 的 allow 里添加。");
            }

            if (path == "/api/notes" && method == "GET")
            {
                List<NoteMeta> notes = LoadNotes();
                return Send(ns, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(NotesJson(notes)));
            }

            if (path == "/api/meta" && method == "GET")
            {
                // canWrite：当前这个来源能不能写（只读模式对局域网生效时，本机仍可写）
                bool canWrite = !IsFullReadOnly() && !(IsRemoteReadOnly() && !isLocal);
                StringBuilder sb = new StringBuilder();
                sb.Append("{\"tokenRequired\":").Append(Cfg.Token.Length > 0 ? "true" : "false");
                sb.Append(",\"readOnlyAll\":").Append(IsFullReadOnly() ? "true" : "false");
                sb.Append(",\"lan\":").Append(Cfg.Bind == "lan" ? "true" : "false");
                sb.Append(",\"localClient\":").Append(isLocal ? "true" : "false");
                sb.Append(",\"canWrite\":").Append(canWrite ? "true" : "false");
                sb.Append(",\"categoryOrder\":\"").Append(JsonEsc(Cfg.CategoryOrder)).Append("\"");
                sb.Append("}");
                return Send(ns, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString()));
            }

            if (path == "/api/save")
            {
                if (method != "POST") return SendError(ns, 405, "该接口只接受 POST。");
                return HandleSave(ns, headers, body, isLocal, ep);
            }

            if (path == "/api/control")
            {
                if (method != "POST") return SendError(ns, 405, "该接口只接受 POST。");
                return HandleControl(ns, headers, body, isLocal);
            }

            if (path == "/api/upload")
            {
                if (method != "POST") return SendError(ns, 405, "该接口只接受 POST。");
                return HandleUpload(ns, headers, body, isLocal, ep, query);
            }

            if (path.StartsWith("/notes/", StringComparison.OrdinalIgnoreCase))
            {
                return ServeNoteFile(ns, path.Substring(7));
            }

            if (path.StartsWith("/image/", StringComparison.OrdinalIgnoreCase))
            {
                return ServeImageFile(ns, path.Substring(7));
            }

            return ServeAsset(ns, path, headers);
        }

        private static int HandleSave(NetworkStream ns, Dictionary<string, string> headers, byte[] body,
                                      bool isLocal, IPEndPoint ep)
        {
            if (IsFullReadOnly())
            {
                Log.Warn("拒绝写入（完全只读）");
                return SendError(ns, 403, "服务器处于完全只读模式，不允许写入（本机同样受限）。");
            }
            if (IsRemoteReadOnly() && !isLocal)
            {
                string ip = ep == null ? "?" : ep.Address.ToString();
                Log.Warn("拒绝写入（局域网只读）来源=" + ip);
                return SendError(ns, 403, "局域网只读模式：只有本机（127.0.0.1）可以保存，来自 " + ip + " 的写入被拒绝。");
            }
            if (Cfg.Token.Length > 0)
            {
                string provided;
                if (!headers.TryGetValue("X-KB-Token", out provided) || provided != Cfg.Token)
                {
                    Log.Warn("拒绝写入（令牌无效）来源=" + (ep == null ? "?" : ep.Address.ToString()));
                    return SendError(ns, 401, "写接口令牌无效或缺失（需要 X-KB-Token 头）。");
                }
            }

            string json = Encoding.UTF8.GetString(body);
            string relPath = JsonGetString(json, "path");
            string content = JsonGetString(json, "content");
            if (string.IsNullOrEmpty(relPath)) return SendError(ns, 400, "缺少 path 字段。");
            if (content == null) content = "";

            if (!IsSafeNotePath(relPath))
            {
                Log.Warn("拒绝写入（非法路径）" + relPath);
                return SendError(ns, 400, "非法路径：" + relPath + "（只允许 notes/ 目录下的 .md 文件）");
            }

            string fileName = relPath.Substring(6);
            string target = Path.Combine(NotesDir, fileName);
            try
            {
                string full = Path.GetFullPath(target);
                string root = Path.GetFullPath(NotesDir).TrimEnd('\\') + Path.DirectorySeparatorChar;
                if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                {
                    Log.Warn("拒绝写入（路径越界）" + relPath);
                    return SendError(ns, 403, "路径越界，已拒绝。");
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
                Log.Error("写入失败 " + relPath + " : " + ex.Message);
                return SendError(ns, 500, "写入失败：" + ex.Message);
            }

            byte[] bytes = Encoding.UTF8.GetBytes(content);
            Log.Info("保存 " + relPath + " (" + bytes.Length + " 字节) 来源=" + (ep == null ? "?" : ep.Address.ToString()));
            StringBuilder sb = new StringBuilder();
            sb.Append("{\"ok\":true,\"path\":\"").Append(JsonEsc(relPath)).Append("\"");
            sb.Append(",\"bytes\":").Append(bytes.Length.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"savedAt\":\"").Append(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture)).Append("\"}");
            return Send(ns, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString()));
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
                          || c == '_' || c == '-' || c == '.' || c == ' ' || c >= 0x4E00;
                if (!ok) return false;
            }
            return true;
        }

        /* 控制接口：停止 / 重启。只允许本机（127.0.0.1）调用。 */
        private static int HandleControl(NetworkStream ns, Dictionary<string, string> headers,
                                         byte[] body, bool isLocal)
        {
            if (!isLocal)
            {
                Log.Warn("拒绝控制请求（非本机）");
                return SendError(ns, 403, "只有本机（127.0.0.1）可以控制服务。");
            }
            if (!IsSameOrigin(headers))
            {
                Log.Warn("拒绝控制请求（来源不合法）");
                return SendError(ns, 403, "请求来源不合法。");
            }

            string json = Encoding.UTF8.GetString(body);
            string action = JsonGetString(json, "action");
            if (string.IsNullOrEmpty(action)) return SendError(ns, 400, "缺少 action 字段。");
            action = action.Trim().ToLowerInvariant();

            if (action != "stop" && action != "restart")
                return SendError(ns, 400, "未知的 action：" + action);

            Log.Info("收到控制指令：" + action);

            // 先回响应，再停服务，避免浏览器拿到连接错误
            Send(ns, 200, "OK", "application/json; charset=utf-8",
                 Encoding.UTF8.GetBytes("{\"ok\":true,\"action\":\"" + action + "\"}"));

            if (action == "restart") RestartRequested = true;
            Stopping = true;
            return 200;
        }

        /* 简单防 CSRF：浏览器带了 Origin 就必须和请求的 Host 一致 */
        private static bool IsSameOrigin(Dictionary<string, string> headers)
        {
            string origin;
            if (headers == null || !headers.TryGetValue("Origin", out origin) || string.IsNullOrEmpty(origin))
                return true;

            string originHost = NormalizeOriginHost(origin.Trim());
            if (string.IsNullOrEmpty(originHost)) return false;

            // 优先和 Host 头比对：这是浏览器「同源」的标准判定，
            // 自动兼容 80 / 443 默认端口（浏览器不会在 Origin 里带 :80）。
            string hostHeader;
            if (headers.TryGetValue("Host", out hostHeader) && !string.IsNullOrEmpty(hostHeader))
            {
                string requestHost = NormalizeRequestHost(hostHeader.Trim());
                if (!string.IsNullOrEmpty(requestHost))
                {
                    if (requestHost == originHost) return true;
                    // 127.0.0.1 与 localhost 视为同一个本机
                    if (IsLoopbackHost(requestHost) && IsLoopbackHost(originHost)) return true;
                    return false;
                }
            }

            // 少数客户端不带 Host 头：退回按服务端口判断
            string p = Cfg.Port.ToString(CultureInfo.InvariantCulture);
            return originHost == "127.0.0.1" || originHost == "localhost"
                || originHost == "127.0.0.1:" + p || originHost == "localhost:" + p;
        }

        /* 取 Origin 里的 host[:port]，默认端口（http 80 / https 443）不保留 */
        private static string NormalizeOriginHost(string origin)
        {
            try
            {
                Uri u = new Uri(origin);
                if (u.Scheme != "http" && u.Scheme != "https") return null;
                string host = u.Host.ToLowerInvariant();
                if (host.Length == 0) return null;
                bool defaultPort = (u.Scheme == "http" && u.Port == 80)
                                || (u.Scheme == "https" && u.Port == 443);
                if (defaultPort || u.IsDefaultPort) return host;
                return host + ":" + u.Port.ToString(CultureInfo.InvariantCulture);
            }
            catch { return null; }
        }

        /* Host 头去掉默认端口，和 Origin 归一化后的结果对比 */
        private static string NormalizeRequestHost(string host)
        {
            string h = host.ToLowerInvariant();
            if (h.StartsWith("[", StringComparison.Ordinal))
            {
                // IPv6 字面量：[::1]:8080
                int close = h.IndexOf(']');
                if (close > 0)
                {
                    string hostOnly = h.Substring(0, close + 1);
                    string rest = h.Substring(close + 1);
                    if (rest == ":80") return hostOnly;
                    return h;
                }
                return h;
            }
            if (h.EndsWith(":80", StringComparison.Ordinal)) h = h.Substring(0, h.Length - 3);
            return h;
        }

        private static bool IsLoopbackHost(string host)
        {
            if (string.IsNullOrEmpty(host)) return false;
            string h = host;
            if (h.StartsWith("[", StringComparison.Ordinal))
            {
                int close = h.IndexOf(']');
                if (close > 0) h = h.Substring(0, close + 1);
            }
            else
            {
                // 去掉端口：localhost:8081 -> localhost
                int colon = h.LastIndexOf(':');
                if (colon > 0 && h.IndexOf(':') == colon) h = h.Substring(0, colon);
            }
            if (h == "localhost" || h == "127.0.0.1" || h == "[::1]" || h == "::1") return true;
            if (h.StartsWith("127.", StringComparison.Ordinal)) return true;
            return false;
        }

        /* ---------------------------------------------------------
           局域网访问白名单
           allow 为空 = 不限；配置后只允许列表内的地址访问数据接口。
           支持单个 IP 和 CIDR（如 192.168.1.0/24）。
           --------------------------------------------------------- */
        private static bool IsAddressAllowed(IPEndPoint ep)
        {
            if (string.IsNullOrWhiteSpace(Cfg.Allow)) return true;
            if (ep == null) return false;

            string clientIp = ep.Address.ToString();
            string[] rules = Cfg.Allow.Split(new char[] { ',', ';', ' ' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < rules.Length; i++)
            {
                if (IpMatchesRule(clientIp, rules[i].Trim())) return true;
            }
            return false;
        }

        private static bool IpMatchesRule(string clientIp, string rule)
        {
            if (string.IsNullOrEmpty(rule)) return false;

            int slash = rule.IndexOf('/');
            if (slash > 0)
            {
                int prefix;
                if (!int.TryParse(rule.Substring(slash + 1), out prefix) || prefix < 0 || prefix > 32) return false;
                uint net = IpToUInt(rule.Substring(0, slash));
                uint ip = IpToUInt(clientIp);
                if (ip == 0) return false;
                uint mask = prefix == 0 ? 0u : (0xFFFFFFFFu << (32 - prefix));
                return (ip & mask) == (net & mask);
            }
            return string.Equals(clientIp, rule, StringComparison.OrdinalIgnoreCase);
        }

        private static uint IpToUInt(string ip)
        {
            try
            {
                byte[] b = IPAddress.Parse(ip).GetAddressBytes();
                if (b.Length != 4) return 0;
                return ((uint)b[0] << 24) | ((uint)b[1] << 16) | ((uint)b[2] << 8) | b[3];
            }
            catch { return 0; }
        }

        /* ---------------------------------------------------------
           图片上传：POST /api/upload?name=xxx.png  请求体为原始二进制
           保存到 notes 目录，返回 Markdown 里可用的相对路径
           --------------------------------------------------------- */
        private static int HandleUpload(NetworkStream ns, Dictionary<string, string> headers, byte[] body,
                                        bool isLocal, IPEndPoint ep, string query)
        {
            if (IsFullReadOnly())
            {
                Log.Warn("拒绝上传（完全只读）");
                return SendError(ns, 403, "服务器处于完全只读模式，不允许上传。");
            }
            if (IsRemoteReadOnly() && !isLocal)
            {
                string ip = ep == null ? "?" : ep.Address.ToString();
                Log.Warn("拒绝上传（局域网只读）来源=" + ip);
                return SendError(ns, 403, "局域网只读模式：只有本机可以上传图片。");
            }
            if (Cfg.Token.Length > 0)
            {
                string provided;
                if (!headers.TryGetValue("X-KB-Token", out provided) || provided != Cfg.Token)
                {
                    Log.Warn("拒绝上传（令牌无效）");
                    return SendError(ns, 401, "写接口令牌无效或缺失（需要 X-KB-Token 头）。");
                }
            }
            if (body == null || body.Length == 0) return SendError(ns, 400, "请求体为空。");
            if (body.Length > 20 * 1024 * 1024) return SendError(ns, 413, "图片不能超过 20 MB。");

            string wanted = GetQueryValue(query, "name");
            string safeName = MakeSafeImageName(wanted);
            if (safeName == null) return SendError(ns, 400, "只支持 png / jpg / jpeg / gif / webp / bmp / svg / avif 格式。");

            try
            {
                if (!Directory.Exists(NotesDir)) Directory.CreateDirectory(NotesDir);
                if (!Directory.Exists(ImageDir)) Directory.CreateDirectory(ImageDir);
                string target = Path.Combine(ImageDir, safeName);
                string root = Path.GetFullPath(ImageDir).TrimEnd('\\') + Path.DirectorySeparatorChar;
                if (!Path.GetFullPath(target).StartsWith(root, StringComparison.OrdinalIgnoreCase))
                    return SendError(ns, 403, "路径越界，已拒绝。");

                File.WriteAllBytes(target, body);
                Log.Info("上传图片 " + safeName + " (" + body.Length + " 字节) 来源="
                         + (ep == null ? "?" : ep.Address.ToString()));

                StringBuilder sb = new StringBuilder();
                sb.Append("{\"ok\":true,\"path\":\"").Append(JsonEsc("image/" + safeName)).Append("\"");
                sb.Append(",\"name\":\"").Append(JsonEsc(safeName)).Append("\"");
                sb.Append(",\"bytes\":").Append(body.Length.ToString(CultureInfo.InvariantCulture)).Append("}");
                return Send(ns, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString()));
            }
            catch (Exception ex)
            {
                Log.Error("上传失败：" + ex.Message);
                return SendError(ns, 500, "上传失败：" + ex.Message);
            }
        }

        private static string GetQueryValue(string query, string key)
        {
            if (string.IsNullOrEmpty(query)) return "";
            string[] parts = query.Split('&');
            for (int i = 0; i < parts.Length; i++)
            {
                int eq = parts[i].IndexOf('=');
                if (eq <= 0) continue;
                string k = parts[i].Substring(0, eq);
                if (!string.Equals(k, key, StringComparison.OrdinalIgnoreCase)) continue;
                string v = parts[i].Substring(eq + 1).Replace("+", " ");
                try { return Uri.UnescapeDataString(v); } catch { return v; }
            }
            return "";
        }

        /* 生成安全的文件名：去掉路径、非法字符，保证扩展名合法，重名自动加序号 */
        private static string MakeSafeImageName(string wanted)
        {
            string ext = "";
            string baseName = "";
            try
            {
                string n = string.IsNullOrEmpty(wanted) ? "" : Path.GetFileName(wanted);
                ext = Path.GetExtension(n).ToLowerInvariant();
                baseName = Path.GetFileNameWithoutExtension(n);
            }
            catch { }

            if (!IsImageFile("x" + ext)) return null;
            if (string.IsNullOrWhiteSpace(baseName)) baseName = "img-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);

            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < baseName.Length; i++)
            {
                char c = baseName[i];
                bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                          || c == '_' || c == '-' || c == ' ' || c >= 0x4E00;
                sb.Append(ok ? c : '-');
            }
            baseName = sb.ToString().Trim('-');
            if (baseName.Length == 0) baseName = "img-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
            if (baseName.Length > 60) baseName = baseName.Substring(0, 60);

            string candidate = baseName + ext;
            int n2 = 1;
            while (File.Exists(Path.Combine(ImageDir, candidate)))
            {
                candidate = baseName + "-" + n2.ToString(CultureInfo.InvariantCulture) + ext;
                n2++;
            }
            return candidate;
        }

        private static int ServeNoteFile(NetworkStream ns, string name)
        {
            if (string.IsNullOrEmpty(name) || name.IndexOf("..", StringComparison.Ordinal) >= 0
                || name.IndexOf('/') >= 0 || name.IndexOf('\\') >= 0)
                return SendError(ns, 403, "非法路径");

            // notes 目录只放 .md；图片统一放在 image 目录
            if (!name.EndsWith(".md", StringComparison.OrdinalIgnoreCase))
                return SendError(ns, 403, "notes 目录只提供 .md 文件，图片请放在 image 目录");

            string full = Path.Combine(NotesDir, name);
            if (!File.Exists(full))
                return Send(ns, 404, "Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("404 Not Found"));
            try
            {
                byte[] data = File.ReadAllBytes(full);
                return Send(ns, 200, "OK", MimeType(name), data);
            }
            catch (Exception ex)
            {
                Log.Error("读取文件失败 " + name + " : " + ex.Message);
                return Send(ns, 500, "Internal Server Error", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("500"));
            }
        }

        private static bool IsImageFile(string name)
        {
            string ext = Path.GetExtension(name).ToLowerInvariant();
            return ext == ".png" || ext == ".jpg" || ext == ".jpeg" || ext == ".gif"
                || ext == ".webp" || ext == ".bmp" || ext == ".svg" || ext == ".avif";
        }

        /* 图片目录：只提供图片文件 */
        private static int ServeImageFile(NetworkStream ns, string name)
        {
            if (string.IsNullOrEmpty(name) || name.IndexOf("..", StringComparison.Ordinal) >= 0
                || name.IndexOf('/') >= 0 || name.IndexOf('\\') >= 0 || !IsImageFile(name))
                return SendError(ns, 403, "非法路径");

            string full = Path.Combine(ImageDir, name);
            if (!File.Exists(full))
                return Send(ns, 404, "Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("404 Not Found"));
            try
            {
                byte[] data = File.ReadAllBytes(full);
                return Send(ns, 200, "OK", MimeType(name), data);
            }
            catch (Exception ex)
            {
                Log.Error("读取图片失败 " + name + " : " + ex.Message);
                return Send(ns, 500, "Internal Server Error", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("500"));
            }
        }

        /* 1.2.x 把图片放在 notes/ 里，1.3 起统一放到 image/，这里做一次性迁移 */
        private static void MigrateImagesFromNotes()
        {
            try
            {
                if (!Directory.Exists(NotesDir)) return;
                string[] files = Directory.GetFiles(NotesDir);
                List<string> moved = new List<string>();

                for (int i = 0; i < files.Length; i++)
                {
                    if (!IsImageFile(files[i])) continue;
                    string name = Path.GetFileName(files[i]);
                    string dest = Path.Combine(ImageDir, name);
                    try
                    {
                        if (File.Exists(dest)) File.Delete(files[i]);
                        else File.Move(files[i], dest);
                        moved.Add(name);
                    }
                    catch { }
                }
                if (moved.Count == 0) return;

                // 同步改掉 .md 里的引用
                string[] mds = Directory.GetFiles(NotesDir, "*.md");
                int rewritten = 0;
                for (int i = 0; i < mds.Length; i++)
                {
                    try
                    {
                        string text = File.ReadAllText(mds[i], Encoding.UTF8);
                        string updated = text;
                        for (int k = 0; k < moved.Count; k++)
                            updated = updated.Replace("notes/" + moved[k], "image/" + moved[k]);
                        if (updated != text)
                        {
                            File.WriteAllText(mds[i], updated, new UTF8Encoding(false));
                            rewritten++;
                        }
                    }
                    catch { }
                }
                Log.Info("已把 " + moved.Count + " 张图片迁移到 image 目录，更新 " + rewritten + " 篇笔记的引用");
            }
            catch { }
        }

        private static int ServeAsset(NetworkStream ns, string path, Dictionary<string, string> headers)
        {
            string key = path.TrimStart('/');
            if (key.Length == 0) key = "index.html";
            key = key.Replace('\\', '/');
            if (key.IndexOf("..", StringComparison.Ordinal) >= 0)
            {
                return Send(ns, 403, "Forbidden", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("403 Forbidden"));
            }
            byte[] data;
            if (Assets.TryGetValue(key, out data))
            {
                string etag = "\"" + AssetETag[key] + "\"";
                string inm;
                if (headers != null && headers.TryGetValue("If-None-Match", out inm) && inm == etag)
                {
                    // 内容没变：回 304，浏览器直接用缓存，不再传正文
                    return Send(ns, 304, "Not Modified", "text/plain", new byte[0],
                                "ETag: " + etag + "\r\nCache-Control: no-cache\r\n");
                }
                return Send(ns, 200, "OK", MimeType(key), data,
                            "ETag: " + etag + "\r\nCache-Control: no-cache\r\n");
            }
            return Send(ns, 404, "Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("404 Not Found"));
        }

        /* ================= HTTP 底层 ================= */

        private static bool ReadRequest(NetworkStream ns, out string method, out string path,
                                        out string query, out Dictionary<string, string> headers, out byte[] body)
        {
            method = null; path = null; query = ""; body = new byte[0];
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
            if (q >= 0)
            {
                query = path.Substring(q + 1);
                path = path.Substring(0, q);
            }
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
            // 图片上传可能较大，放宽到 25 MB（保存 .md 时另外再限制）
            if (contentLength < 0 || contentLength > 25 * 1024 * 1024) return false;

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

        private static int Send(NetworkStream ns, int code, string reason, string contentType, byte[] body)
        {
            return Send(ns, code, reason, contentType, body, "");
        }

        private static int Send(NetworkStream ns, int code, string reason, string contentType, byte[] body, string extraHeaders)
        {
            StringBuilder head = new StringBuilder();
            head.Append("HTTP/1.1 ").Append(code).Append(' ').Append(reason).Append("\r\n");
            if (code != 304) head.Append("Content-Type: ").Append(contentType).Append("\r\n");
            head.Append("Content-Length: ").Append(body.Length.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
            if (string.IsNullOrEmpty(extraHeaders)) head.Append("Cache-Control: no-store\r\n");
            else head.Append(extraHeaders);
            head.Append("Connection: close\r\n");
            head.Append("\r\n");

            byte[] hb = Encoding.ASCII.GetBytes(head.ToString());
            ns.Write(hb, 0, hb.Length);
            if (body.Length > 0) ns.Write(body, 0, body.Length);
            ns.Flush();
            return code;
        }

        private static int SendError(NetworkStream ns, int code, string message)
        {
            string reason = code == 400 ? "Bad Request"
                          : code == 401 ? "Unauthorized"
                          : code == 403 ? "Forbidden"
                          : code == 405 ? "Method Not Allowed"
                          : "Internal Server Error";
            string json = "{\"error\":\"" + JsonEsc(message) + "\",\"code\":" + code + "}";
            return Send(ns, code, reason, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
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
            if (!ConsoleReady) return;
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
            if (lan) Console.WriteLine("  局域网白名单: " + (string.IsNullOrWhiteSpace(Cfg.Allow) ? "未限制（所有来源可访问）" : Cfg.Allow));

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

        /* GUI 子系统程序默认完全没有控制台；只有用户明确要求时才添加。 */
        private static bool ShouldShowConsole(string[] args)
        {
            if (HasFlag(args, "--no-console")) return false;
            if (HasFlag(args, "--console")) return true;
            return Cfg.Console && !Cfg.Hide;
        }

        private static void InitConsole(bool allowAlloc)
        {
            bool attached = false;
            try
            {
                attached = AttachConsole(-1);
            }
            catch { }

            if (!attached)
            {
                if (!allowAlloc) return;
                try
                {
                    if (!AllocConsole()) return;
                }
                catch { return; }
            }

            try
            {
                // 中文 Windows 的 cmd 默认代码页通常是 936。
                // 这里必须跟随当前控制台代码页，不能强制 UTF-8，否则会显示乱码。
                Encoding enc = GetConsoleEncoding();
                try { Console.OutputEncoding = enc; } catch { }
                StreamWriter so = new StreamWriter(Console.OpenStandardOutput(), enc);
                so.AutoFlush = true;
                Console.SetOut(so);
                StreamWriter se = new StreamWriter(Console.OpenStandardError(), enc);
                se.AutoFlush = true;
                Console.SetError(se);
                ConsoleReady = true;
                Log.EchoToConsole = true;
                try { Console.Title = "本地知识库"; } catch { }
            }
            catch
            {
                ConsoleReady = false;
                Log.EchoToConsole = false;
            }
        }

        private static Encoding GetConsoleEncoding()
        {
            try
            {
                uint cp = GetConsoleOutputCP();
                if (cp != 0) return Encoding.GetEncoding((int)cp);
            }
            catch { }
            try { return Console.OutputEncoding; } catch { }
            return new UTF8Encoding(false);
        }

        /* 没有控制台时用弹窗报错，避免双击后“什么都没发生” */
        private static void ReportError(string message)
        {
            if (ConsoleReady)
            {
                WriteColor("  " + message, ConsoleColor.Red);
                return;
            }
            try { MessageBoxW(IntPtr.Zero, message, "本地知识库 - 错误", 0x10); } catch { }
        }

        private static void ReportInfo(string message, string caption)
        {
            if (ConsoleReady)
            {
                Console.WriteLine(message);
                return;
            }
            try { MessageBoxW(IntPtr.Zero, message, caption, 0x40); } catch { }
        }

        private static string VersionText()
        {
            try
            {
                Version v = Assembly.GetExecutingAssembly().GetName().Version;
                if (v != null) return v.Major + "." + v.Minor + "." + v.Build;
            }
            catch { }
            return "?";
        }

        /* 初始化日志；失败时只在控制台提示，不影响服务 */
        private static void InitLog()
        {
            if (!Cfg.Log) return;
            string dir = Path.Combine(ExeDir, "log");
            if (!Log.Init(dir))
            {
                WriteColor("  提示：无法创建日志目录 " + dir + "，本次不写日志", ConsoleColor.Yellow);
                return;
            }
            Log.Info("==== 启动 ====");
            Log.Info("版本=" + VersionText() + "  程序=" + ExeNameSafe());
            Log.Info("程序目录=" + ExeDir);
            Log.Info("笔记目录=" + NotesDir + "  篇数=" + CountNotes());
            Log.Info("端口=" + Cfg.Port + "  绑定=" + Cfg.Bind + "  权限=" + Cfg.Access
                     + "  令牌=" + (Cfg.Token.Length > 0 ? "启用" : "关闭"));
            Log.Info("配置文件=" + Cfg.ConfigPath);
        }

        private static string ExeNameSafe()
        {
            try { return ExeDisplayName(); } catch { return "MyNotes.exe"; }
        }

        private static int CountNotes()
        {
            try
            {
                if (!Directory.Exists(NotesDir)) return 0;
                return Directory.GetFiles(NotesDir, "*.md").Length;
            }
            catch { return 0; }
        }
    }

    /* =========================================================
       日志：写到 exe 同级 log\mynotes.log
       单个文件满 10 MB 自动滚动：mynotes.log -> mynotes-2.log，然后新建 mynotes.log
       ========================================================= */
    internal static class Log
    {
        private const long MaxBytes = 10L * 1024 * 1024;
        private static readonly object Sync = new object();
        private static bool Enabled = false;
        internal static bool EchoToConsole = false;
        private static string CurrentPath = "";
        private static string RotatedPath = "";
        private static long CurrentSize = 0;

        public static bool Init(string dir)
        {
            try
            {
                Directory.CreateDirectory(dir);
                CurrentPath = Path.Combine(dir, "mynotes.log");
                RotatedPath = Path.Combine(dir, "mynotes-2.log");
                CurrentSize = File.Exists(CurrentPath) ? new FileInfo(CurrentPath).Length : 0;
                Enabled = true;
                return true;
            }
            catch
            {
                Enabled = false;
                return false;
            }
        }

        public static void Info(string msg) { Write("INFO", msg); }
        public static void Warn(string msg) { Write("WARN", msg); }
        public static void Error(string msg) { Write("ERROR", msg); }

        private static void Write(string level, string msg)
        {
            if (!Enabled && !EchoToConsole) return;
            lock (Sync)
            {
                string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture)
                            + " [" + level + "] " + msg;
                try
                {
                    if (Enabled)
                    {
                        byte[] bytes = new UTF8Encoding(false).GetBytes(line + Environment.NewLine);
                        RotateIfNeeded(bytes.Length);
                        File.AppendAllText(CurrentPath, line + Environment.NewLine, new UTF8Encoding(false));
                        CurrentSize += bytes.Length;
                    }
                }
                catch { }
                if (EchoToConsole)
                {
                    try { Console.WriteLine(line); } catch { }
                }
            }
        }

        private static void RotateIfNeeded(int incoming)
        {
            if (CurrentSize + incoming <= MaxBytes) return;
            try
            {
                if (File.Exists(RotatedPath)) File.Delete(RotatedPath);
                if (File.Exists(CurrentPath)) File.Move(CurrentPath, RotatedPath);
            }
            catch { }
            CurrentSize = 0;
        }
    }
}
