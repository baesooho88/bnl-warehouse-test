# 자동 실행만 끈다. 기록, 설정, 로그인 상태는 남는다.
$ErrorActionPreference = 'Stop'
Unregister-ScheduledTask -TaskName 'BNL 자동 업로드' -Confirm:$false
Write-Host '자동 업로드를 껐어요. 다시 켜려면 npm run agent:install'
