# Mellow 一键分享：本机静态服务 + 公网隧道
#   powershell -ExecutionPolicy Bypass -File .\serve.ps1
# 关闭本窗口即停止分享。
param([int]$Port = 8765)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$py = 'D:\chi\DSHDesktop\data\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'
if (-not (Test-Path $py)) { $py = 'python' }

$lan = (Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } |
        Select-Object -First 1 -ExpandProperty IPAddress)

Write-Host ''
Write-Host '  Mellow' -ForegroundColor Yellow
Write-Host "  本机:   http://127.0.0.1:$Port" -ForegroundColor Gray
if ($lan) { Write-Host "  局域网: http://${lan}:$Port   (同一 WiFi 可用)" -ForegroundColor Gray }
Write-Host ''

# 1) 静态服务（前台后台皆可，这里用 Start-Process 让它独立存活）
$serverArgs = @('-c', "import socketserver,http.server,functools;socketserver.TCPServer.allow_reuse_address=True;socketserver.ThreadingTCPServer(('0.0.0.0',$Port),functools.partial(http.server.SimpleHTTPRequestHandler,directory=r'$here')).serve_forever()")
$server = Start-Process -FilePath $py -ArgumentList $serverArgs -PassThru -WindowStyle Hidden

# 2) 公网隧道
$tmScript = @'
const tm = require('tunnelmole');
(async () => {
  try {
    const url = await tm.tunnelmole({ port: process.argv[2] });
    console.log('\n  >>> 公网地址: ' + url + '  <<<\n');
    setInterval(() => {}, 1 << 30);
  } catch (e) {
    console.log('隧道启动失败: ' + (e && e.message ? e.message : e));
    process.exit(1);
  }
})();
'@
$tmFile = Join-Path $env:TEMP 'mellow-tunnel.cjs'
Set-Content -Path $tmFile -Value $tmScript -Encoding UTF8

$toolsDir = Join-Path $env:TEMP 'mellow-tunnel'
if (-not (Test-Path (Join-Path $toolsDir 'node_modules\tunnelmole'))) {
  New-Item -ItemType Directory -Force -Path $toolsDir | Out-Null
  Push-Location $toolsDir
  npm install tunnelmole --no-audit --no-fund --silent | Out-Null
  Pop-Location
}
Copy-Item $tmFile (Join-Path $toolsDir 'run.cjs') -Force

Write-Host '  正在建立公网隧道…' -ForegroundColor Gray
$tunnel = Start-Process -FilePath 'node' -ArgumentList @((Join-Path $toolsDir 'run.cjs'), "$Port") -WorkingDirectory $toolsDir -PassThru -WindowStyle Hidden

Write-Host ''
Write-Host '  按 Ctrl+C 停止分享。' -ForegroundColor DarkGray
Write-Host ''

try {
  while ($true) {
    Start-Sleep -Seconds 2
    if ($tunnel.HasExited) { throw '隧道进程退出了（网络被限制时会出现），局域网地址仍然可用。' }
    if ($server.HasExited) { throw '静态服务退出了。' }
  }
} finally {
  foreach ($p in @($tunnel, $server)) { try { if ($p -and -not $p.HasExited) { $p | Stop-Process -Force } } catch {} }
  Remove-Item $tmFile -Force -ErrorAction SilentlyContinue
}
