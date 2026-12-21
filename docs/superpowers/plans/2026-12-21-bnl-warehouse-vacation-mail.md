# 휴가 메일 자동 등록 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 아웃룩 휴가 폴더의 새 메일에서 신청·취소·변경을 읽어 앱 달력에 반영하고, 분명하지 않은 것은 윈도우 알림으로 알린다.

**Architecture:** 1분마다 도는 `agent/`의 `run`에 엑셀 단계와 독립된 휴가 단계를 더한다. 휴가 단계는 오전 9시와 오후 2시에만 아웃룩을 읽는다. `outlook.ts`(읽기) → `vacationMail.ts`(순수 해석) → `vacationRun.ts`(비교·저장·기록) 순서다. 처음 켤 때는 `vacation-check`가 만든 목록 파일을 `vacation-start`가 그대로 쓴다.

**Tech Stack:** TypeScript, Vite SSR 번들, Vitest, supabase-js, Windows PowerShell 5.1(Outlook COM, 읽기 전용)

**Spec:** `docs/superpowers/specs/2026-12-21-bnl-warehouse-vacation-mail-design.md`

## Global Constraints

- 새 npm 패키지, DB 구조 변경, 앱 화면 변경 없음.
- 저장소가 공개다. 메일 주소, 실제 이름, 메일 원문, 실제 폴더 이름을 코드·테스트·문서·커밋에 넣지 않는다. 테스트 이름은 `홍길동`, `김철수`, `이영희`만 쓴다.
- 아웃룩은 읽기만 한다. 아웃룩을 켜지 않는다. 링크와 첨부를 열지 않는다.
- `.env.local`과 `session.dat`의 내용을 읽거나 출력하지 않는다.
- 아웃룩은 매일 09:00, 14:00(PC 시각)에 읽고, 끝내지 못했으면 10분마다 다시 시도한다. 그 외 시간에는 PowerShell도 띄우지 않는다.
- 읽는 범위 60일, 아웃룩 제한 시간 20초, 응답 없음 알림은 60분 뒤 한 번.
- `README.md`의 기존 미커밋 수정은 커밋에 섞지 않는다. push는 사용자가 요청할 때만 한다.

## Review Focus

1. 해석하지 못한 글자가 남은 줄 → 추측하지 않고 `unclear`로 간다. (Task 2)
2. 저장 도중 인터넷이 끊긴 메일 → 다음 실행에서 이어서 처리하고, 이미 지운 휴가의 알림도 빠지지 않는다. (Task 3)
3. 오래된 신청 메일이 취소 메일보다 늦게 폴더에 들어옴 → 취소된 휴가가 되살아나지 않는다. (Task 3)
4. 엑셀 단계와 휴가 단계가 함께 실패함 → 매분 알림이 뜨지 않는다. (Task 4)
5. 목록을 확인하는 사이 새 메일이 옴 → `--except` 번호가 다른 사람을 가리키지 않고, 새 메일은 켠 뒤 처리된다. (Task 4)

---

### Task 1: 아웃룩 읽기와 예약 작업 시험

**Files:**
- Create: `agent/outlook.ts`
- Modify: `agent/windows.ts` (`powershell`을 export하고 제한 시간 인자 추가), `agent/main.ts`

**Interfaces:**
- Produces: `powershell(script: string, input: string, timeout = 30_000): string`, `maxBuffer` 32MB
- Produces: `interface Mail { id: string; subject: string; body: string; received: string }` (`received`는 UTC ISO 문자열, `id`는 인터넷 메시지 ID이며 없으면 `''`)
- Produces: `type MailBox = { status: 'ok'; mails: Mail[] } | { status: 'off' } | { status: 'no-folder' }`
- Produces: `readMails(box: { account: string; folder: string }, days: number | null, skip: string[]): MailBox` (`days`가 null이면 폴더 전체. 받은 순서대로 정렬)

- [ ] **Step 1: `readMails` 구현**
  - 입력은 JSON을 base64로 바꿔 표준 입력으로, 출력도 base64 JSON으로 주고받는다(한글 깨짐 방지).
  - `[Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application')`만 쓴다. `New-Object`는 아웃룩을 켜므로 쓰지 않는다. 연결 실패는 `off`.
  - 받은 시각 내림차순으로 정렬하고 `days`보다 오래된 메일에서 멈춘다. `Restrict`는 윈도우 날짜 형식에 따라 달라지므로 쓰지 않는다.
  - 메시지 ID는 `PropertyAccessor.GetProperty('http://schemas.microsoft.com/mapi/proptag/0x1035001F')`. `skip`에 있는 메일은 본문을 읽지 않는다.
- [ ] **Step 2: 시험용 명령 `outlook-test` 추가** — `vacation.json`을 읽어 상태, 메일 수, ID 없는 메일 수, 걸린 시간만 `~/.bnl-warehouse-agent/outlook-test.txt`에 쓴다. 제목과 본문은 쓰지 않는다.
- [ ] **Step 3: 저장소 밖에 `~/.bnl-warehouse-agent/vacation.json` 작성** — `{"account": "...", "folder": "..."}`
- [ ] **Step 4: 예약 작업으로 시험** — `install.ps1`과 같은 설정(`conhost --headless`, Interactive, Limited)의 한 번짜리 작업 `BNL 휴가 시험`을 등록하고 실행한 뒤 지운다.
  Expected: `status ok`, 메일 1통 이상, ID 없는 메일 0, 20초 미만, 아웃룩 보안 창 없음.
  **실패하면 여기서 멈추고 사용자에게 알린다.**
- [ ] **Step 5: `outlook-test` 명령과 결과 파일 삭제, `npx tsc -b`(Expected: 오류 0), 커밋** — `feat(agent): 켜져 있는 아웃룩에서 휴가 메일 읽기`

### Task 2: 메일 해석

**Files:**
- Create: `agent/vacationMail.ts`
- Test: `tests/agentVacationMail.test.ts`

**Interfaces:**
- Consumes: `Mail`(Task 1), `VacationType`(`src/vacation/calendar.ts`), `daysBetween`, `isWeekend`, `todayIso`(`src/lib/dates.ts`)
- Produces:
```ts
export type Entry = { name: string; date: string } & (
  | { op: 'apply' | 'cancel'; type: VacationType }
  | { op: 'change'; from: VacationType; to: VacationType })
export function parseVacationMail(mail: Pick<Mail, 'subject' | 'body' | 'received'>): { entries: Entry[]; unclear: string[] }
```

- [ ] **Step 1: 실패하는 테스트 작성** — `mail(subject, body, received = '2026-12-21T01:00:00Z')`로 아래 표를 `test.each`에 넣는다.

분명한 메일(`unclear`는 빈 배열):

| 제목 | 본문 | 결과 |
|---|---|---|
| 휴가 신청서 송부 건 (홍길동 외 1명) | `홍길동 : 2026.12.21~23 (3일) 연차` / `김철수 : 2026.12.24 (0.5일) 오후 반차` | 홍길동 21·22·23 연차, 김철수 24 오후반차 |
| 휴가 신청서 송부 건 (홍길동) | `김철수 : 2026.12.22 (1일) 연차` | 김철수 22 연차(본문 우선) |
| 휴가 신청서 송부 건 (홍길동) | `홍길동 : 2026.12.22 (0.5일) 오전반차` / `2026.12.28 (1일) 연차` | 두 줄 모두 홍길동 |
| 휴가신청서 (홍길동, 12/22 오전반차) | `신청자 : 홍길동` / `일시 : 12/22 (오전 0.5일)` | 22 오전반차 |
| 연차 신청서(12.28(월) 홍길동) | `12.28(월) ~ 12.28(월) / 1일` / `Mobile : 010-0000-0000` | 28 연차 |
| 연차 신청서 (홍길동) | `2026년 12월 24일 ~ 2026년 12월 28일` | 24·25·28 연차(주말 제외) |
| 연차 신청서(홍길동) | `12/22(화)` | 22 연차 |
| 연차 신청서(홍길동) | `26년 12월 22일, 년차` | 22 연차 |
| 휴가 신청서 (홍길동) | `홍길동 : 2026.12.22,23 (2일) 연차` | 22·23 연차 |
| 휴가신청서 (홍길동) | `12/22 (건강검진)` | 22 기타 |
| 휴가 신청서 (홍길동) | `1/5 (1일)` | 2027-01-05 연차 |
| 휴가 신청서 12/22 (1일 연차 / 홍길동) 외 | `12/22 추가하여 제출 드립니다.` / `12/22 – 1일 연차` | 22 연차(문장의 날짜가 분명한 줄에 이미 있음) |
| RE: 휴가 신청서 (홍길동 외 7명) | `홍길동 : 2026.12.24 (0.5일) 오후반차 취소` / `2026.12.28 (1일) 연차` | 24 오후반차 취소, 28 연차 |
| RE: 연차 신청서(홍길동) | `12/21(월) ~ 12/22(화)` / `12/22(화) - 연차 > 오전반차 변경` | 21 연차, 22 연차→오전반차 |
| 휴가 신청서 (홍길동) | `12/22 (1일)` / `From: x` / `12/23 (1일)` | 22 연차만 |

`entries`가 비고 `unclear`가 1개 이상인 메일(제목은 따로 적지 않으면 `휴가 신청서 (홍길동)`):

| 본문 | 이유 |
|---|---|
| `12/22 (0.5일) 반차` | 오전·오후 없음 |
| `12/22 오후 ~ 12/23 (1.5일)` | 하루와 반일이 섞임 |
| `12/22(월) 1일` | 요일이 다름 |
| `12/24~12/28 (2일)` | 평일 수와 일수가 다름 |
| `2025.12.22 (1일) 연차` | 60일 넘게 지남 |
| `2026.12.22(취소), 23 (1일) 연차` | 일부만 취소 |
| `2026.12.22 (1일) 연차 변경-> 2026.12.23 (1일) 연차` | 날짜 변경 |
| `2026.12.22 (1일) 연차 2026.12.22 (0.5일) 오전반차` | 한 줄에 둘 |
| `12/22 연차 취소` / `12/22 오후반차` | 같은 날 내용이 엇갈림 |
| `12/22 (1일) 건강건진` | 모르는 말이 남음 |
| `2026.12.32 (1일) 연차` | 없는 날짜 |
| `첨부 확인 부탁드립니다.` | 휴가 줄 없음 |
| 제목 `년차 휴가 신청`, `12월22일 년차 휴가를 신청 합니다` / `홍길동 드림.` | 신청자 없음(서명은 쓰지 않음) |
| 제목 `휴가 신청서 (홍길동 외 1명)`, `12/22 (1일) 연차` | 누구인지 모름 |
| 제목 `반차 신청서(홍길동)`, `12/22(화)` | 제목은 반차인데 종류 없음 |

섞인 메일: `홍길동 : 12/22 (1일) 연차` / `김철수 : 12/23 반차` → `entries` 1개, `unclear` 1개.

- [ ] **Step 2: 실행** — `npx vitest run tests/agentVacationMail.test.ts`. Expected: FAIL, `vacationMail`을 찾지 못함.
- [ ] **Step 3: `parseVacationMail` 구현**
  - 본문을 답장 표시나 10자 이상의 구분선(`---`, `___`)에서 자른다. 연락처와 주소 줄은 버린다.
  - 날짜가 있는 줄에서 이름, 날짜 묶음, 요일, 일수, 종류, 취소·변경, 구분 기호를 차례로 떼어 낸다. **글자가 남으면 `unclear`다.** 남은 줄의 날짜가 모두 분명한 줄에 있으면 버린다.
  - `신청자`, `일시`, `기간`, `날짜`는 이름이 아니라 항목 이름이다. 제목의 이름은 첫 괄호 뒤에서 아는 낱말을 떼고 남은 2~4자 한글이 하나뿐일 때만 쓴다.
  - 연도 없는 날짜는 받은 날(한국 시각)에 가장 가까운 해로 정한다.
  - 같은 사람·같은 날짜가 여러 번이면 똑같은 줄은 하나로 합친다. 같은 종류의 신청+취소는 취소, 옛 종류의 신청+변경은 변경, 나머지는 `unclear`다.
- [ ] **Step 4: 실행** — 같은 명령. Expected: PASS.
- [ ] **Step 5: 커밋** — `feat(agent): 휴가 메일에서 신청·취소·변경 읽기`

### Task 3: 달력 반영과 기록

**Files:**
- Create: `agent/vacationRun.ts`
- Modify: `src/vacation/vacations.ts`, `agent/run.ts`(`Connection`에 `db: SupabaseClient`), `agent/session.ts`(`db` 반환)
- Test: `tests/agentVacationRun.test.ts`, `tests/vacations.test.ts`, `tests/agentRun.test.ts`(가짜 연결에 `db` 추가)

**Interfaces:**
- Consumes: `readMails` 결과, `parseVacationMail`, `addVacation`, `writeWhole`
- Produces(`src/vacation/vacations.ts`):
  - `fetchDates(client, dates: string[]): Promise<Vacation[]>`
  - `deleteVacationIf(client, v: Pick<Vacation, 'id' | 'type'>): Promise<boolean>`
  - `changeTypeIf(client, v: Pick<Vacation, 'id' | 'type'>, to: VacationType): Promise<boolean>`
  - 뒤의 둘은 `id`와 `type`이 모두 맞는 줄만 바꾸고, 바뀐 줄이 없으면 `false`
- Produces(`agent/vacationRun.ts`):
```ts
export interface VacationState { version: 1; seen: Record<string, string>; touched: Record<string, string>
  doneSlot?: string; triedAt?: string; loginNotifiedOn?: string; downSince?: string; downNotified?: boolean; folderNotified?: boolean }
export function dueSlot(s: Pick<VacationState, 'doneSlot' | 'triedAt'>, now: Date): string | null
export type Decision = 'add' | 'delete' | 'change' | 'keep' | 'ask'
export function decide(row: Vacation | undefined, e: Entry): Decision
export interface Calendar { fetch(dates: string[]): Promise<Vacation[]>; add(v: { date: string; name: string; type: VacationType }): Promise<'ok' | 'duplicate'>
  remove(v: Vacation): Promise<boolean>; change(v: Vacation, to: VacationType): Promise<boolean> }
export interface VacationDeps { dir: string; now: () => Date; read: (skip: string[]) => MailBox
  connect: () => Promise<Calendar | 'login'>; notify: (text: string) => void; log: (text: string) => void }
export function runVacations(deps: VacationDeps): Promise<void>
```
  `dueSlot`은 지금까지 지난 가장 최근 확인 시각(`2026-12-21 09:00`)을 돌려준다. 그 시각을 이미 끝냈거나 마지막 시도 뒤 10분이 안 지났으면 null이다.
  `seen`은 메일 ID → 받은 시각, `touched`는 `날짜|이름` → 마지막으로 반영한 메일의 받은 시각.

- [ ] **Step 1: 실패하는 테스트 작성** — 메모리 달력과 임시 폴더를 쓴다.
  - `decide`: 스펙 4장 표의 아홉 경우와, 같은 이름의 `일정` 줄이 있을 때 `ask`
  - `dueSlot`: 08:59에는 어제 14:00, 09:00에는 오늘 09:00. 끝낸 시각이면 null. 실패한 뒤 9분은 null, 10분은 같은 시각. 이틀 꺼져 있었어도 가장 최근 시각 하나
  - 09:00에 끝낸 뒤 13:59까지는 `read`를 부르지 않고, 14:00에 다시 부른다
  - 아웃룩이 꺼져 있거나 저장에 실패하면 `doneSlot`을 남기지 않는다. 메일이 없어도 읽기에 성공했으면 남긴다
  - 기록 파일이 없으면 아웃룩을 읽지 않고 끝난다
  - 새 메일을 받은 순서대로 반영하고, 두 번째 실행에서는 아무것도 바꾸지 않는다
  - 관리자가 지운 휴가는 다음 실행에서 되살아나지 않는다
  - 취소를 반영한 뒤 더 오래된 신청 메일이 들어오면 추가하지 않고 알린다
  - 삭제 뒤 추가에서 인터넷이 끊김 → 삭제 알림은 뜨고 메일은 `seen`에 없음 → 다음 실행에서 추가까지 끝나고 삭제 알림은 다시 뜨지 않음
  - `remove`나 `change`가 `false`면 알리고, 그 메일은 처리한 것으로 기록한다
  - ID 없는 메일은 반영하지 않고 하루 한 번만 알린다
  - `off`는 알림 없음. `no-folder`는 한 번만 알림. `read`가 던지면 60분 뒤 한 번 알리고, 다시 되면 초기화
  - 로그인이 필요하면 하루 한 번 알리고 메일은 남겨 둔다
  - 61일 지난 `seen`과 지난 지 60일 넘은 `touched`는 지운다
  - 깨진 기록 파일이면 던지고 파일을 덮어쓰지 않는다
  - `deleteVacationIf`, `changeTypeIf`: `id`와 `type` 조건을 모두 보내고, 빈 결과는 `false`, 오류는 던진다
- [ ] **Step 2: 실행** — `npx vitest run tests/agentVacationRun.test.ts tests/vacations.test.ts`. Expected: 새 테스트 FAIL.
- [ ] **Step 3: 구현**
  - `dueSlot`이 null이면 바로 끝낸다. 새 메일이 없으면 앱 서버에 연결하지 않는다.
  - 메일 하나를 끝낼 때마다 기록을 저장한다. 삭제·변경 알림과 로그는 성공 직후, 확인이 필요한 줄의 알림은 메일을 끝낸 뒤 한 번에 보낸다.
  - ID 없는 메일은 `seen`에 `제목|받은 시각`으로 넣어 다시 알리지 않게 한다.
  - 로그 형식: `휴가 추가 2026-12-22 홍길동 연차`. 삭제와 변경도 옛 종류까지 남긴다.
- [ ] **Step 4: 전체 테스트** — `npm test`와 `npx tsc -b`. Expected: 모두 통과, 오류 0.
- [ ] **Step 5: 커밋** — `feat(agent): 휴가 메일을 달력에 반영하고 기록`

### Task 4: 명령 연결과 처음 켜기

**Files:**
- Create: `agent/vacationStart.ts`
- Modify: `agent/main.ts`, `package.json`, `docs/operations.md`
- Test: `tests/agentVacationStart.test.ts`, `tests/agentRun.test.ts`

**Interfaces:**
- Consumes: Task 1~3의 모든 것
- Produces(`agent/vacationStart.ts`):
```ts
export interface Preview { made: string; rows: { date: string; name: string; type: VacationType }[]
  seen: Record<string, string>; touched: Record<string, string> }
export function preview(mails: Mail[], calendar: Vacation[], now: Date): { preview: Preview; clear: number; unclear: { subject: string; lines: string[] }[]; differs: string[] }
export function start(p: Preview, except: number[], calendar: Calendar, now: Date): Promise<VacationState>
export function guarded(file: string, step: () => Promise<void>, report: (text: string) => void, now: Date): Promise<void>
```

- [ ] **Step 1: 실패하는 테스트 작성**
  - `preview`: 신청 뒤 취소된 휴가, 지난 휴가, 달력에 이미 있는 휴가는 `rows`에 없다
  - `preview`: 달력과 종류가 다르거나, 취소 메일이 있는데 달력에 남은 휴가는 `differs`에 나온다
  - `start`: `[2]`를 빼면 두 번째만 빠진다. 범위 밖 번호면 아무것도 넣지 않고 던진다
  - `start`: 만든 지 하루 넘은 목록이면 던진다. 이미 있는 줄(`duplicate`)은 건너뛴다
  - `start`가 돌려준 `seen`에는 목록을 만들 때의 메일만 있어, 그 뒤에 온 메일은 `runVacations`가 처리한다
  - `guarded`: 두 단계가 서로 다른 오류로 계속 실패해도 각각 하루 한 번만 알린다
- [ ] **Step 2: 실행** — `npx vitest run tests/agentVacationStart.test.ts`. Expected: FAIL.
- [ ] **Step 3: 구현**
  - `run`: 엑셀 단계는 `last-error.json`, 휴가 단계는 `last-error-vacation.json`으로 각각 감싼다. 엑셀이 실패해도 휴가 단계를 실행한다. 휴가 단계는 `vacation.json`이 있을 때만 한다.
  - `vacation-check`: 폴더 전체를 읽어 자동 처리 수, 확인할 메일, `differs`, 번호 목록을 보여 주고 `vacation-preview.json`을 쓴다. 달력은 읽기만 한다.
  - `vacation-start [--except 2,5]`: 목록 파일을 읽어 넣고 `vacation-state.json`을 쓴 뒤 목록 파일을 지운다. 이미 켜져 있으면 거절한다.
  - 스크립트: `"agent:vacation-check": "node dist-ssr/agent.mjs vacation-check"`, `"agent:vacation-start": "node dist-ssr/agent.mjs vacation-start"`
  - `docs/operations.md`: 켜는 순서, 알림별로 할 일, 끄는 법(`vacation.json` 이름 바꾸기), 잘못 지운 휴가를 기록에서 찾는 법
- [ ] **Step 4: 전체 확인** — `npm test`, `npx tsc -b`, `npm run lint`, `npm run build`, `npm run agent:build`. Expected: 모두 통과.
- [ ] **Step 5: 커밋** — `feat(agent): 휴가 메일 확인·시작 명령과 운영 문서`

### Task 5: 검토, 실제 메일 시험, 켜기

- [ ] **Step 1: 새 검토자 한 명이 전체 변경을 검토** — Review Focus 다섯 가지를 하나씩 확인한다. 중요한 지적은 실패하는 테스트를 먼저 쓰고 한 번에 고친다.
- [ ] **Step 2: `npm run agent:vacation-check`** — 결과를 실제 메일과 한 통씩 대조한다. 잘못 읽은 메일이 하나라도 있으면 지어낸 이름으로 테스트를 더해 고치고 다시 한다. 알림으로 간 메일은 이유를 확인한다.
- [ ] **Step 3: 개인정보 점검** — 커밋할 내용에 실제 이름, 메일 주소, 폴더 이름이 없는지 확인한다. Expected: 0건.
- [ ] **Step 4: 사용자에게 번호 목록을 보여 주고 뺄 번호를 받는다.** 답을 받기 전에는 달력에 넣지 않는다.
- [ ] **Step 5: `npm run agent:install` 후 `npm run agent:vacation-start -- --except <번호>`** — Expected: 고른 휴가만 달력에 있고, 바로 이어진 첫 읽기에서 오류와 추가 변경이 없고, 그 뒤 1분 실행에서는 아웃룩을 읽지 않는다.
- [ ] **Step 6: 켠 뒤 첫 새 메일이 달력에 맞게 들어갔는지 기록으로 확인한다.**
