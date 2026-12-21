import { execFileSync } from 'node:child_process'

/** 값은 명령줄이 아니라 표준 입력으로 넘긴다(다른 프로그램이 명령줄을 볼 수 있다) */
export function powershell(script: string, input: string, timeout = 30_000): string {
  const command = Buffer.from(`$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';$in=[Console]::In.ReadToEnd().Trim();${script}`, 'utf16le').toString('base64')
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', command],
    { input, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 32 << 20, stdio: ['pipe', 'pipe', 'ignore'] }).trim()
}
const b64 = (s: string) => Buffer.from(s).toString('base64')

/** 윈도우 암호화(DPAPI): 이 PC의 이 사용자만 풀 수 있다 */
export const protect = (text: string) => powershell('ConvertFrom-SecureString (ConvertTo-SecureString $in -AsPlainText -Force)', b64(text))
export const unprotect = (blob: string) =>
  Buffer.from(powershell("[Net.NetworkCredential]::new('',(ConvertTo-SecureString $in)).Password", blob), 'base64').toString()

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** 윈도우 알림. 알림이 실패해도 업로드는 계속한다. */
export function toast(body: string): void {
  const doc = `<toast><visual><binding template="ToastGeneric"><text>BNL 자동 업로드</text><text>${xml(body.slice(0, 300))}</text></binding></visual></toast>`
  try {
    powershell(`
[void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom,ContentType=WindowsRuntime]
$x=New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($in)))
$id='{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show((New-Object Windows.UI.Notifications.ToastNotification $x))`, b64(doc))
  } catch { /* 로그에는 이미 남아 있다 */ }
}
