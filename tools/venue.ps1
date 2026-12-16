# 본선 현장 켜기 · 끄기 (서브 노트북에서 · 2026-12-14 해커톤 준비)
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\venue.ps1 status   지금 전원 설정 · 8765 서버 · 메인 연결 보기
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\venue.ps1 on       잠들기 · 덮개 닫기 = 안 함(지금 값은 data\venue-power-before.txt 에 적어 둠) → 8765 서버 켬
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\venue.ps1 off      적어 둔 전원 값으로 되돌림(서버는 그대로 둠)
# 공개 주소(tailscale funnel)는 이 스크립트가 켜지 않는다 — 다감님이 켜라고 할 때만 따로
param([ValidateSet('on', 'off', 'status')][string]$Do = 'status')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$saved = Join-Path $root 'data\venue-power-before.txt'

# 바꾸는 전원 항목: 잠들기(대기) 시간 · 덮개 닫을 때 동작
$items = @(
  @{ name = '잠들기까지'; sub = 'SUB_SLEEP'; set = 'STANDBYIDLE' },
  @{ name = '덮개 닫으면'; sub = 'SUB_BUTTONS'; set = 'LIDACTION' }
)

function Get-PowerValue($sub, $set) {
  # powercfg 출력의 마지막 두 16진 값 = 전원 연결(AC) · 배터리(DC)
  # /qh = 숨김 항목도 보임(덮개 동작이 숨겨진 PC 가 있음 · 메인이 그랬음)
  $out = powercfg /qh SCHEME_CURRENT $sub $set | Out-String
  $hex = [regex]::Matches($out, '0x[0-9a-fA-F]{8}') | ForEach-Object { $_.Value }
  if ($hex.Count -lt 2) { throw "전원 값을 못 읽음: $sub $set" }
  return @{ ac = [Convert]::ToInt32($hex[-2], 16); dc = [Convert]::ToInt32($hex[-1], 16) }
}

function Show-Status {
  foreach ($it in $items) {
    $v = Get-PowerValue $it.sub $it.set
    "{0}: 전원 연결 {1} · 배터리 {2}" -f $it.name, $v.ac, $v.dc
  }
  '  (잠들기 0 = 안 잠듦 · 단위 초 / 덮개 0 = 아무것도 안 함 · 1 = 잠들기)'
  $l = Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue
  if ($l) { "8765 서버: 켜짐(pid $($l[0].OwningProcess))" } else { '8765 서버: 꺼짐' }
  $ErrorActionPreference = 'Continue'   # ssh 의 오류 글이 스크립트를 멈추지 않게(이 함수 안에서만)
  $p = cmd /c "ssh -o BatchMode=yes -o ConnectTimeout=6 main hostname 2>nul"
  if ($LASTEXITCODE -eq 0) { "메인 연결: 됨($p)" } else { '메인 연결: 안 됨' }
}

if ($Do -eq 'status') { Show-Status; exit 0 }

if ($Do -eq 'on') {
  if (-not (Test-Path $saved)) {
    $lines = foreach ($it in $items) { $v = Get-PowerValue $it.sub $it.set; "$($it.sub) $($it.set) $($v.ac) $($v.dc)" }
    New-Item -ItemType Directory -Force (Split-Path $saved) | Out-Null
    Set-Content -Path $saved -Value $lines -Encoding ASCII
    "지금 전원 값 적어 둠 → $saved"
  } else { "이미 적어 둔 값이 있어 그대로 둠 → $saved" }
  foreach ($it in $items) {
    powercfg /setacvalueindex SCHEME_CURRENT $it.sub $it.set 0
    powercfg /setdcvalueindex SCHEME_CURRENT $it.sub $it.set 0
  }
  powercfg /setactive SCHEME_CURRENT
  '전원: 잠들기 · 덮개 닫기 = 안 함으로 바꿈'
  $l = Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue
  if (-not $l) {
    $env:PORT = '8765'
    Start-Process -FilePath 'node' -ArgumentList 'app\server.mjs' -WorkingDirectory $root -WindowStyle Minimized
    Start-Sleep -Seconds 2
    '8765 서버 켬(작은 창 · 끄려면 그 창을 닫음) → http://localhost:8765/'
  } else { '8765 서버는 이미 켜져 있음' }
  Show-Status
  exit 0
}

if ($Do -eq 'off') {
  if (-not (Test-Path $saved)) { '적어 둔 값이 없음 — 되돌릴 것 없음'; exit 0 }
  foreach ($line in Get-Content $saved) {
    $a = $line -split ' '
    powercfg /setacvalueindex SCHEME_CURRENT $a[0] $a[1] ([int]$a[2])
    powercfg /setdcvalueindex SCHEME_CURRENT $a[0] $a[1] ([int]$a[3])
  }
  powercfg /setactive SCHEME_CURRENT
  Remove-Item $saved
  '전원 값을 처음대로 되돌림'
  Show-Status
}
