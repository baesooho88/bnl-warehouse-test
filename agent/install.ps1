# 자동 업로드 프로그램을 설치 폴더에 복사하고 1분마다 실행하도록 등록한다. 다시 실행하면 프로그램만 새것으로 바뀐다.
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:USERPROFILE '.bnl-warehouse-agent'
$name = 'BNL 자동 업로드'

New-Item -ItemType Directory -Force $dir | Out-Null
Copy-Item (Join-Path $PSScriptRoot '..\dist-ssr\agent.mjs') (Join-Path $dir 'agent.mjs.new')
Move-Item -Force (Join-Path $dir 'agent.mjs.new') (Join-Path $dir 'agent.mjs')

$folders = Join-Path $dir 'folders.json'
if (-not (Test-Path $folders)) {
  Copy-Item (Join-Path $PSScriptRoot 'folders.example.json') $folders
  Write-Host "폴더 경로를 적은 뒤 다시 실행해 주세요: $folders"
  exit 1
}

$node = (Get-Command node).Source
# conhost --headless: 1분마다 검은 창이 번쩍이지 않게
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless "{0}" "{1}" run' -f $node, (Join-Path $dir 'agent.mjs'))
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Host "'$name'을 켰어요. 기록: $(Join-Path $dir 'logs')"
