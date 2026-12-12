using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace GovOrgSimLauncher
{
    internal static class Program
    {
        private static string _webRoot;
        private static string _webRootWithSep;
        private static string _savesDir;
        private static readonly object _stateLock = new object();
        private static readonly object _saveLock = new object();
        private static DateTime _lastHeartbeatUtc = DateTime.UtcNow;
        private static bool _clientConnectedOnce = false;
        private static volatile bool _running = true;
        private const int MaxBodyBytes = 20 * 1024 * 1024;
        private const double IdleTimeoutSeconds = 65.0;

        [STAThread]
        private static void Main()
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            _webRoot = exeDir;

            if (!File.Exists(Path.Combine(_webRoot, "index.html")))
            {
                string candidate = Path.GetFullPath(Path.Combine(exeDir, "..\\gov-org-sim"));
                if (File.Exists(Path.Combine(candidate, "index.html")))
                {
                    _webRoot = candidate;
                }
                else
                {
                    MessageBox.Show(
                        "index.html が見つかりません。庁舎の系譜.exe を gov-org-sim フォルダ内に配置して起動してください。",
                        "庁舎の系譜 起動エラー",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }
            }

            string normalizedRoot = Path.GetFullPath(_webRoot).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            _webRoot = normalizedRoot;
            _webRootWithSep = normalizedRoot + Path.DirectorySeparatorChar;

            // リポジトリルート（AGENTS.mdがある階層）があれば <repo>/saves を使用、なければ exe隣に saves を作成
            string repoCandidate = Path.GetFullPath(Path.Combine(_webRoot, "..\\.."));
            if (File.Exists(Path.Combine(repoCandidate, "AGENTS.md")))
            {
                _savesDir = Path.Combine(repoCandidate, "saves");
            }
            else
            {
                _savesDir = Path.Combine(_webRoot, "saves");
            }

            if (!Directory.Exists(_savesDir))
            {
                Directory.CreateDirectory(_savesDir);
            }

            TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            string appUrl = string.Format("http://127.0.0.1:{0}/", port);

            Thread serverThread = new Thread(() => AcceptLoop(listener));
            serverThread.IsBackground = true;
            serverThread.Start();

            LaunchAppWindow(appUrl);

            DateTime startUtc = DateTime.UtcNow;
            while (_running)
            {
                Thread.Sleep(1500);
                double idleSec;
                bool connectedOnce;
                lock (_stateLock)
                {
                    idleSec = (DateTime.UtcNow - _lastHeartbeatUtc).TotalSeconds;
                    connectedOnce = _clientConnectedOnce;
                }
                if (connectedOnce)
                {
                    if (idleSec > IdleTimeoutSeconds)
                    {
                        _running = false;
                        break;
                    }
                }
                else
                {
                    if ((DateTime.UtcNow - startUtc).TotalSeconds > 90.0)
                    {
                        _running = false;
                        break;
                    }
                }
            }

            try { listener.Stop(); } catch { }
        }

        private static void LaunchAppWindow(string url)
        {
            string[] browsers = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google\\Chrome\\Application\\chrome.exe")
            };

            var workArea = Screen.PrimaryScreen.WorkingArea;
            int winW = Math.Max(1360, Math.Min(2360, (int)(workArea.Width * 0.90)));
            int winH = Math.Max(840, Math.Min(1340, (int)(workArea.Height * 0.90)));

            foreach (string browserPath in browsers)
            {
                if (!string.IsNullOrEmpty(browserPath) && File.Exists(browserPath))
                {
                    ProcessStartInfo psi = new ProcessStartInfo
                    {
                        FileName = browserPath,
                        Arguments = string.Format("--app=\"{0}\" --window-size={1},{2}", url, winW, winH),
                        UseShellExecute = false
                    };
                    Process.Start(psi);
                    return;
                }
            }

            Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
        }

        private static void AcceptLoop(TcpListener listener)
        {
            while (_running)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(_ => HandleClient(client));
                }
                catch
                {
                    if (!_running) break;
                }
            }
        }

        private static void HandleClient(TcpClient client)
        {
            using (client)
            {
                try
                {
                    client.ReceiveTimeout = 10000;
                    client.SendTimeout = 10000;
                    NetworkStream stream = client.GetStream();

                    byte[] headerBuf = new byte[65536];
                    int readCount = 0;
                    int headerEnd = -1;
                    while (readCount < headerBuf.Length)
                    {
                        int n = stream.Read(headerBuf, readCount, headerBuf.Length - readCount);
                        if (n <= 0) break;
                        readCount += n;
                        headerEnd = FindHeaderEnd(headerBuf, readCount);
                        if (headerEnd >= 0) break;
                    }
                    if (headerEnd < 0) return;

                    string headerText = Encoding.ASCII.GetString(headerBuf, 0, headerEnd);
                    string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                    if (lines.Length == 0) return;

                    string[] reqParts = lines[0].Split(' ');
                    if (reqParts.Length < 2) return;
                    string method = reqParts[0].ToUpperInvariant();
                    string rawTarget = reqParts[1];

                    int contentLength = 0;
                    for (int i = 1; i < lines.Length; i++)
                    {
                        if (lines[i].StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase))
                        {
                            int.TryParse(lines[i].Substring(15).Trim(), out contentLength);
                        }
                    }

                    if (contentLength < 0 || contentLength > MaxBodyBytes)
                    {
                        WriteResponse(stream, "413 Payload Too Large", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"error\":\"payload_too_large\"}"));
                        return;
                    }

                    int bodyStart = headerEnd + 4;
                    int alreadyBodyBytes = readCount - bodyStart;
                    byte[] bodyBytes = new byte[contentLength];
                    if (contentLength > 0)
                    {
                        int copyLen = Math.Min(alreadyBodyBytes, contentLength);
                        if (copyLen > 0)
                        {
                            Array.Copy(headerBuf, bodyStart, bodyBytes, 0, copyLen);
                        }
                        int totalBodyRead = copyLen;
                        while (totalBodyRead < contentLength)
                        {
                            int r = stream.Read(bodyBytes, totalBodyRead, contentLength - totalBodyRead);
                            if (r <= 0) break;
                            totalBodyRead += r;
                        }
                    }

                    string pathOnly = rawTarget;
                    string query = "";
                    int qIdx = rawTarget.IndexOf('?');
                    if (qIdx >= 0)
                    {
                        pathOnly = rawTarget.Substring(0, qIdx);
                        query = rawTarget.Substring(qIdx + 1);
                    }

                    RouteRequest(stream, method, pathOnly, query, bodyBytes);
                }
                catch { }
            }
        }

        private static int FindHeaderEnd(byte[] buf, int len)
        {
            for (int i = 0; i <= len - 4; i++)
            {
                if (buf[i] == 13 && buf[i + 1] == 10 && buf[i + 2] == 13 && buf[i + 3] == 10)
                {
                    return i;
                }
            }
            return -1;
        }

        private static string GetQueryParam(string query, string key)
        {
            if (string.IsNullOrEmpty(query)) return "";
            string[] pairs = query.Split('&');
            foreach (string p in pairs)
            {
                int eq = p.IndexOf('=');
                if (eq > 0 && p.Substring(0, eq) == key)
                {
                    return Uri.UnescapeDataString(p.Substring(eq + 1));
                }
            }
            return "";
        }

        private static string EscapeJson(string s)
        {
            if (s == null) return "";
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"");
        }

        private static void TouchHeartbeat(bool markConnected)
        {
            lock (_stateLock)
            {
                _lastHeartbeatUtc = DateTime.UtcNow;
                if (markConnected) _clientConnectedOnce = true;
            }
        }

        private static void RouteRequest(NetworkStream stream, string method, string path, string query, byte[] body)
        {
            TouchHeartbeat(false);

            if (path == "/api/ping" || path == "/api/heartbeat")
            {
                TouchHeartbeat(true);
                WriteResponse(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":true}"));
                return;
            }

            if (path == "/api/saves" && method == "GET")
            {
                DirectoryInfo di = new DirectoryInfo(_savesDir);
                FileInfo[] files = di.Exists ? di.GetFiles("*.json") : new FileInfo[0];
                Array.Sort(files, (a, b) => b.LastWriteTimeUtc.CompareTo(a.LastWriteTimeUtc));
                StringBuilder sb = new StringBuilder();
                sb.Append("{\"files\":[");
                for (int i = 0; i < files.Length; i++)
                {
                    if (i > 0) sb.Append(",");
                    sb.AppendFormat(
                        "{{\"name\":\"{0}\",\"updated\":\"{1}\"}}",
                        EscapeJson(files[i].Name),
                        EscapeJson(files[i].LastWriteTime.ToString("yyyy/MM/dd HH:mm"))
                    );
                }
                sb.Append("]}");
                WriteResponse(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString()));
                return;
            }

            if (path == "/api/save" && method == "POST")
            {
                string rawName = GetQueryParam(query, "name");
                string baseName = Path.GetFileNameWithoutExtension(rawName);
                if (string.IsNullOrWhiteSpace(baseName)) baseName = "slot1";
                foreach (char invalid in Path.GetInvalidFileNameChars())
                {
                    baseName = baseName.Replace(invalid, '_');
                }
                string fullSavePath = Path.Combine(_savesDir, baseName + ".json");
                string tmpPath = fullSavePath + ".tmp";
                lock (_saveLock)
                {
                    File.WriteAllBytes(tmpPath, body);
                    File.Copy(tmpPath, fullSavePath, true);
                    try { File.Delete(tmpPath); } catch { }
                }
                WriteResponse(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":true}"));
                return;
            }

            if (path == "/api/load" && method == "GET")
            {
                string rawName = Path.GetFileName(GetQueryParam(query, "name"));
                if (!rawName.EndsWith(".json", StringComparison.OrdinalIgnoreCase)) rawName += ".json";
                string fullLoadPath = Path.Combine(_savesDir, rawName);
                if (!File.Exists(fullLoadPath))
                {
                    WriteResponse(stream, "404 Not Found", "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"error\":\"not_found\"}"));
                    return;
                }
                WriteResponse(stream, "200 OK", "application/json; charset=utf-8", File.ReadAllBytes(fullLoadPath));
                return;
            }

            // 静的ファイル配信（末尾区切り文字込みでパストラバーサルを厳密防止）
            string relPath = path == "/" ? "index.html" : path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            string fullFilePath = Path.GetFullPath(Path.Combine(_webRoot, relPath));
            if (!fullFilePath.StartsWith(_webRootWithSep, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullFilePath))
            {
                WriteResponse(stream, "404 Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Not Found"));
                return;
            }

            string ext = Path.GetExtension(fullFilePath).ToLowerInvariant();
            string mime = "application/octet-stream";
            if (ext == ".html") mime = "text/html; charset=utf-8";
            else if (ext == ".css") mime = "text/css; charset=utf-8";
            else if (ext == ".js") mime = "application/javascript; charset=utf-8";
            else if (ext == ".json") mime = "application/json; charset=utf-8";

            TouchHeartbeat(true);
            WriteResponse(stream, "200 OK", mime, File.ReadAllBytes(fullFilePath));
        }

        private static void WriteResponse(NetworkStream stream, string status, string contentType, byte[] body)
        {
            string header = string.Format(
                "HTTP/1.1 {0}\r\nContent-Type: {1}\r\nContent-Length: {2}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                status,
                contentType,
                body.Length
            );
            byte[] hBytes = Encoding.ASCII.GetBytes(header);
            stream.Write(hBytes, 0, hBytes.Length);
            if (body.Length > 0)
            {
                stream.Write(body, 0, body.Length);
            }
            stream.Flush();
        }
    }
}
