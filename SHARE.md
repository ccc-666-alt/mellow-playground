# 分享 Mellow

## 永久地址（推荐，已上线）

**https://ccc-666-alt.github.io/mellow-playground/**

GitHub Pages 托管，仓库：https://github.com/ccc-666-alt/mellow-playground
无需备案、无需客户端，手机/电脑/任何网络都能直接打开。

更新方式：改完 `index.html` 后 push 到 `main`，Pages 会自动重新发布（约 1 分钟）。

## 本地打开（不需要网络）

直接双击 `index.html`。three.js 已内联，完全离线可用，没有任何外部请求。

## 局域网分享（同一 WiFi）

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```

脚本会打印 `http://<内网IP>:8765`，同一 WiFi 的设备和浏览器可直连。
对方打不开多半是 Windows 防火墙拦了 8765 端口，需在"允许应用通过防火墙"里放行。

## 临时公网隧道（应急用）

`serve.ps1` 同时会尝试建立公网隧道。免费隧道每次重启换地址，且依赖本机开机，
只适合临时给人看一眼，长期分享请用上面的 GitHub Pages 地址。

## 其他托管方式

`index.html` 是纯静态单文件，扔到任何静态托管都能跑：Netlify Drop（拖拽上传）、
Cloudflare Pages、Vercel、Nginx、阿里云 OSS / 腾讯云 COS（后者需绑定已备案域名）。
