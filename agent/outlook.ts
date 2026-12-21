import { powershell } from './windows'

/** received는 UTC ISO. id는 폴더를 옮겨도 그대로인 인터넷 메시지 ID, 없으면 '' */
export interface Mail { id: string; subject: string; body: string; received: string }
export type MailBox = { status: 'ok'; mails: Mail[] } | { status: 'off' } | { status: 'no-folder' }

// GetActiveObject: 켜져 있는 아웃룩에만 붙는다(New-Object는 아웃룩을 켠다). 읽기만 한다.
const SCRIPT = `
$q=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($in))|ConvertFrom-Json
function Send($o){[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $o -Depth 4 -Compress)))}
try{$ol=[Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application')}catch{Send @{status='off'};exit}
# 이름으로 바로 연다: 모두 훑으면 연결된 큰 보관 파일까지 건드린다
try{$f=$ol.GetNamespace('MAPI').Folders.Item($q.account).Folders.Item($q.folder)}catch{$f=$null}
if(-not $f){Send @{status='no-folder'};exit}
$skip=@{};foreach($s in $q.skip){$skip[$s]=1}
$items=$f.Items;$items.Sort('[ReceivedTime]',$true)
$out=New-Object Collections.ArrayList
foreach($m in $items){
  if($m.Class -ne 43){continue}
  $at=$m.ReceivedTime
  if($q.days -and $at -lt (Get-Date).AddDays(-$q.days)){break}
  $id='';try{$id=[string]$m.PropertyAccessor.GetProperty('http://schemas.microsoft.com/mapi/proptag/0x1035001F')}catch{}
  if($id -and $skip[$id]){continue}
  [void]$out.Add(@{id=$id;subject=[string]$m.Subject;body=[string]$m.Body;received=$at.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')})
}
$out.Reverse()
Send @{status='ok';mails=$out.ToArray()}`

/** 휴가 폴더의 메일을 받은 순서대로. days가 null이면 폴더 전체. skip의 메일은 본문을 읽지 않는다. */
export function readMails(box: { account: string; folder: string }, days: number | null, skip: string[], timeout = 20_000): MailBox {
  const input = Buffer.from(JSON.stringify({ ...box, days, skip })).toString('base64')
  return JSON.parse(Buffer.from(powershell(SCRIPT, input, timeout), 'base64').toString()) as MailBox
}
