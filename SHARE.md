# 分享 Mellow：本机静态服务 + 公网隧道

本目录是 Mellow 的发布脚本。`index.html` 是单文件、零依赖的成品，
所以"发布"只需要做两件事：**在本机把文件用 HTTP 提供出来**，再**把它映射到一个公网地址**。

## 一键：给别人一个临时链接（现在就能用）

```powershell
cd C:\Users\123456\Documents\deepseek-harness\default-workspace\mellow-playground
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```

脚本会：
1. 用内置 Python 在 `0.0.0.0:8765` 提供静态文件（同局域网可直连 `http://<你的内网IP>:8765`）；
2. 启动 tunnelmole 隧道，打印一个 `https://xxx.tunnelmole.net` 公网地址。

注意事项：
- 这个地址**跟着这台电脑走**：电脑睡眠、断网、关闭窗口，链接就失效。
- 免费隧道每次重启会换一个新地址，旧链接作废。
- 隧道速度约 300KB/s，页面 876KB，首次打开 2~3 秒。

## 永久链接（推荐，需要你提供一个账号）

免费临时隧道适合"现在发给他看一眼"，不适合挂在群里长期用。要永久地址，任选一种：

### A. Netlify Drop（最快，不需要命令行）
1. 打开 https://app.netlify.com/drop
2. 把 `mellow-playground` 文件夹拖进去
3. 得到 `https://xxxx.netlify.app`，永久有效、全球 CDN

### B. Netlify CLI（我可以代做，需要 token）
在 https://app.netlify.com/user/applications#personal-access-tokens 生成一个 Personal access token，
交给我后我执行 `netlify deploy --prod`，以后每次改完自动重新发布。

### C. Cloudflare Pages / GitHub Pages（需要账号）
- GitHub Pages：仓库 Settings → Pages → 选择分支，得到 `https://<user>.github.io/<repo>/`
- Cloudflare Pages：连接仓库或直接上传目录，得到 `https://<project>.pages.dev`

### D. 自己的服务器
把 `mellow-playground` 目录整个上传到任意静态托管（Nginx、OSS、COS、S3 均可），
不需要 Node、不需要构建，`index.html` 直接能跑。

## 局域网内分享（同一 WiFi，最省事）

`serve.ps1` 起来后，同一 WiFi 的手机/电脑访问：

```
http://<你的内网IP>:8765
```

内网 IP 查看：`ipconfig`，找 WLAN 的 IPv4 地址（本机当前是 `10.0.51.220`）。
如果对方打不开，多半是 Windows 防火墙拦了 8765 端口，需要在"Windows Defender 防火墙 →
允许应用通过防火墙"里放行（或者用管理员 PowerShell 加一条入站规则）。

## 已验证

- 公网链接在真实 Chromium（430×932 移动视口）里加载完成、WebGL 正常、53,234 个三角面渲染无报错。
- 首屏传输约 2.7 秒（876KB @ 320KB/s）。
