# 밤장사 신호등 서버 켜기 · 끄기 · 상태 (A01 · 12/15)
# 쓰는 법: powershell -NoProfile -ExecutionPolicy Bypass -File tools\server.ps1 status|start|stop|restart|ensure [-Port 8765]
#   status  = '8765 켜짐(pid n)' 또는 '8765 꺼짐'
#   start   = 꺼져 있으면 node app\server.mjs 를 창 없이 켬(로그 data\app\server.log · server.err.log · 직전 것은 .prev.log)
#   stop    = 그 포트를 듣는 node 프로세스만 끔(다른 node · 다른 포트는 건드리지 않음)
#   restart = stop → start
#   ensure  = 꺼져 있을 때만 start
# 8765 는 실제 데이터(data\app)로만 켠다 — 셸에 남은 NH_APP_DIR · NH_BUILD_DIR · NH_LIVE_DIR 는 지우고 켬
# 다른 포트(시험)는 셸의 NH_* 를 그대로 넘기고 로그는 NH_APP_DIR(없으면 data\tmp\server-<포트>)에 씀
# 공개 주소(Tailscale funnel)는 이 스크립트가 켜거나 끄지 않는다
param(
  [Parameter(Position = 0)][ValidateSet('status', 'start', 'stop', 'restart', 'ensure')][string]$Cmd = 'status',
  [int]$Port = 8765
)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$Root = Split-Path -Parent $PSScriptRoot
if ($Port -eq 8765) {
  $LogDir = Join-Path $Root 'data\app'
} elseif ($env:NH_APP_DIR) {
  $LogDir = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Root, $env:NH_APP_DIR))
} else {
  $LogDir = Join-Path $Root "data\tmp\server-$Port"
}

function Get-ListenPid {
  $c = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if (-not $c) { return $null }
  return @($c | Select-Object -ExpandProperty OwningProcess -Unique)[0]
}

function Show-Status {
  $p = Get-ListenPid
  if (-not $p) { Write-Output "$Port 꺼짐"; $script:ok = $false; return }
  $extra = ''
  try {
    $proc = Get-Process -Id $p -ErrorAction Stop
    $extra += " · $($proc.ProcessName) · 켠 시각 $($proc.StartTime.ToString('MM-dd HH:mm'))"
  } catch { }
  try {
    $h = Invoke-RestMethod -Uri "http://localhost:$Port/api/health" -TimeoutSec 4
    if ($h.ok) { $extra += ' · health ok' } else { $extra += ' · health 이상' }
  } catch { $extra += ' · health 응답 없음' }
  Write-Output "$Port 켜짐(pid $p)$extra"
}

function Stop-Server {
  $p = Get-ListenPid
  if (-not $p) { Write-Output "$Port 이미 꺼짐"; return }
  $name = ''
  try { $name = (Get-Process -Id $p -ErrorAction Stop).ProcessName } catch { }
  if ($name -ne 'node') { Write-Output "$Port 를 node 가 아닌 프로그램($name · pid $p)이 써서 끄지 않음"; $script:ok = $false; return }
  Stop-Process -Id $p -Force
  for ($i = 0; $i -lt 40; $i++) {
    if (-not (Get-ListenPid)) { Write-Output "$Port 끔(pid $p)"; return }
    Start-Sleep -Milliseconds 250
  }
  Write-Output "$Port 끄기 실패(pid $p 가 아직 들음)"
  $script:ok = $false
}

function Start-Server {
  $p = Get-ListenPid
  if ($p) { Write-Output "$Port 이미 켜짐(pid $p)"; return }
  New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
  $out = Join-Path $LogDir 'server.log'
  $err = Join-Path $LogDir 'server.err.log'
  foreach ($f in @($out, $err)) {
    if (Test-Path $f) { Move-Item -Force -Path $f -Destination ($f -replace '\.log$', '.prev.log') }
  }
  $env:PORT = "$Port"
  if ($Port -eq 8765) {
    foreach ($n in @('NH_APP_DIR', 'NH_BUILD_DIR', 'NH_LIVE_DIR')) { Remove-Item -Path "Env:$n" -ErrorAction SilentlyContinue }
  }
  $node = (Get-Command node -ErrorAction Stop).Source
  $proc = Start-Process -FilePath $node -ArgumentList 'app\server.mjs' -WindowStyle Hidden -WorkingDirectory $Root `
    -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
  for ($i = 0; $i -lt 60; $i++) {
    $lp = Get-ListenPid
    if ($lp) { Write-Output "$Port 켜짐(pid $lp)"; return }
    if ($proc.HasExited) { break }
    Start-Sleep -Milliseconds 250
  }
  Write-Output "$Port 켜기 실패(pid $($proc.Id)) — 오류 기록 끝 10줄:"
  if (Test-Path $err) { Get-Content -Path $err -Tail 10 -Encoding UTF8 | ForEach-Object { Write-Output "  $_" } }
  $script:ok = $false
}

$script:ok = $true
switch ($Cmd) {
  'status' { Show-Status }
  'stop' { Stop-Server }
  'start' { Start-Server }
  'restart' { Stop-Server; if ($script:ok) { Start-Server } }
  'ensure' { if (Get-ListenPid) { Show-Status } else { Start-Server } }
}
if ($script:ok) { exit 0 } else { exit 1 }
