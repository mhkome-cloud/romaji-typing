using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace RomajiTypingOnlineInstaller
{
    public class InstallerForm : Form
    {
        private const string LatestJsonUrl =
            "https://github.com/mhkome-cloud/romaji-typing/releases/latest/download/latest.json";

        private readonly Label _titleLabel;
        private readonly Label _statusLabel;
        private readonly ProgressBar _progressBar;
        private readonly Button _cancelButton;
        private WebClient _webClient;
        private bool _cancelled;

        public InstallerForm()
        {
            Text = "日本語入力マスター 最新インストーラー";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = true;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(460, 175);
            BackColor = Color.FromArgb(248, 250, 252);
            Font = new Font("Yu Gothic UI", 9.5f, FontStyle.Regular);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            _titleLabel = new Label
            {
                Text = "日本語入力マスター（最新版）",
                Font = new Font("Yu Gothic UI", 13f, FontStyle.Bold),
                ForeColor = Color.FromArgb(15, 23, 42),
                Location = new Point(22, 18),
                Size = new Size(416, 28)
            };

            _statusLabel = new Label
            {
                Text = "最新バージョンを確認しています...",
                ForeColor = Color.FromArgb(71, 85, 105),
                Location = new Point(22, 54),
                Size = new Size(416, 24)
            };

            _progressBar = new ProgressBar
            {
                Location = new Point(22, 86),
                Size = new Size(416, 24),
                Style = ProgressBarStyle.Marquee,
                MarqueeAnimationSpeed = 30
            };

            _cancelButton = new Button
            {
                Text = "キャンセル",
                Location = new Point(342, 126),
                Size = new Size(96, 32),
                FlatStyle = FlatStyle.System
            };
            _cancelButton.Click += (s, e) =>
            {
                _cancelled = true;
                try { if (_webClient != null) _webClient.CancelAsync(); } catch { }
                Close();
            };

            Controls.Add(_titleLabel);
            Controls.Add(_statusLabel);
            Controls.Add(_progressBar);
            Controls.Add(_cancelButton);

            Shown += async (s, e) => await RunInstallFlowAsync();
        }

        private async Task RunInstallFlowAsync()
        {
            string tempFile = null;
            try
            {
                ServicePointManager.SecurityProtocol =
                    SecurityProtocolType.Tls12 | (SecurityProtocolType)3072;

                string json;
                using (var wc = new WebClient())
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers.Add("User-Agent", "RomajiTyping-OnlineInstaller/1.0");
                    json = await wc.DownloadStringTaskAsync(new Uri(LatestJsonUrl));
                }

                if (_cancelled) return;

                string version = ExtractJsonString(json, "version");
                string downloadUrl = ExtractJsonString(json, "url");

                if (string.IsNullOrEmpty(downloadUrl))
                {
                    throw new Exception("最新版のダウンロード URL を取得できませんでした。");
                }

                string displayVer = string.IsNullOrEmpty(version) ? "最新版" : "v" + version;
                _statusLabel.Text = displayVer + " をダウンロードしています...";
                _progressBar.Style = ProgressBarStyle.Continuous;
                _progressBar.Minimum = 0;
                _progressBar.Maximum = 100;
                _progressBar.Value = 0;

                tempFile = Path.Combine(
                    Path.GetTempPath(),
                    "nihongo-nyuryoku-master-" + (string.IsNullOrEmpty(version) ? "latest" : version) + "-setup.exe"
                );

                using (_webClient = new WebClient())
                {
                    _webClient.Headers.Add("User-Agent", "RomajiTyping-OnlineInstaller/1.0");
                    _webClient.DownloadProgressChanged += (s, ev) =>
                    {
                        if (!IsDisposed)
                        {
                            _progressBar.Value = Math.Min(100, Math.Max(0, ev.ProgressPercentage));
                            double mb = ev.BytesReceived / (1024.0 * 1024.0);
                            double totalMb = ev.TotalBytesToReceive / (1024.0 * 1024.0);
                            if (totalMb > 0)
                            {
                                _statusLabel.Text = string.Format(
                                    "{0} をダウンロード中... {1}% ({2:F1} / {3:F1} MB)",
                                    displayVer, ev.ProgressPercentage, mb, totalMb
                                );
                            }
                            else
                            {
                                _statusLabel.Text = string.Format("{0} をダウンロード中... {1:F1} MB", displayVer, mb);
                            }
                        }
                    };
                    await _webClient.DownloadFileTaskAsync(new Uri(downloadUrl), tempFile);
                }

                if (_cancelled)
                {
                    TryDelete(tempFile);
                    return;
                }

                _statusLabel.Text = displayVer + " のインストーラーを起動しています...";
                _progressBar.Style = ProgressBarStyle.Marquee;
                _cancelButton.Enabled = false;

                var proc = Process.Start(new ProcessStartInfo
                {
                    FileName = tempFile,
                    UseShellExecute = true
                });

                if (proc != null)
                {
                    Hide();
                    await Task.Run(() => proc.WaitForExit());
                }

                TryDelete(tempFile);
                Close();
            }
            catch (WebException wex)
            {
                if (_cancelled || wex.Status == WebExceptionStatus.RequestCanceled)
                {
                    TryDelete(tempFile);
                    return;
                }
                TryDelete(tempFile);
                MessageBox.Show(
                    "最新版のダウンロードに失敗しました。\nインターネット接続を確認してもう一度お試しください。\n\n詳細: " + wex.Message,
                    "エラー",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                Close();
            }
            catch (Exception ex)
            {
                if (_cancelled)
                {
                    TryDelete(tempFile);
                    return;
                }
                TryDelete(tempFile);
                MessageBox.Show(
                    "インストールの準備中にエラーが発生しました。\n\n詳細: " + ex.Message,
                    "エラー",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                Close();
            }
        }

        private static string ExtractJsonString(string json, string key)
        {
            var m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"((?:\\\\.|[^\"])*)\"");
            if (!m.Success) return null;
            return Regex.Unescape(m.Groups[1].Value);
        }

        private static void TryDelete(string path)
        {
            if (string.IsNullOrEmpty(path)) return;
            try
            {
                if (File.Exists(path)) File.Delete(path);
            }
            catch { }
        }

        [STAThread]
        public static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm());
        }
    }
}
