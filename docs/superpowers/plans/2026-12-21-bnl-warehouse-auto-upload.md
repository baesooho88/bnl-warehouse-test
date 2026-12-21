# 엑셀 자동 업로드 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 공유 폴더 7개에 새로 생기거나 다시 저장된 엑셀을 사무실 PC가 자동으로 앱에 올린다.

**Architecture:** 작업 스케줄러가 1분마다 Node 프로그램(`agent/`)을 창 없이 한 번 실행한다. 프로그램은 파일 목록과 `state.json`을 비교해 올릴 파일을 고르고(순수 함수), 앱의 `uploadFiles`를 그대로 불러 Supabase에 저장한다. 기존 앱 코드는 연말 날짜 수정과 타입 좁히기만 바뀐다.

**Tech Stack:** TypeScript, Node 24, Vite SSR 빌드, Vitest, @supabase/supabase-js, Windows PowerShell 5.1, 작업 스케줄러

**Spec:** `docs/superpowers/specs/2026-12-21-bnl-warehouse-auto-upload-design.md`

## Global Constraints

- 저장소는 공개다. 실제 폴더 경로, 회사 서버 주소, 직원 이름을 코드·테스트·문서·커밋 메시지에 쓰지 않는다.
- 공유 폴더에는 읽기만 한다. 시험용 파일도 만들지 않는다.
- 새 npm 패키지를 추가하지 않는다.
- 비밀번호는 저장하지 않는다. 비밀번호와 토큰은 로그, 명령줄 인자, 채팅에 남기지 않는다. `.env.local`은 읽거나 출력하지 않는다(Vite가 빌드 때 읽는다).
- 폴더 처리 순서: 북항 → 신항 → LCL → 출고 → 배차 → RI → 재고.
- '최신만' = 북항, 신항, LCL, 출고, 재고. '날짜마다' = 배차, RI.
- 시간 값: 14일(미래 날짜), 10분(첫 알림), 1시간(그 뒤 재시도), 30분(폴더 접근 불가), 하루 한 번(로그인 알림), 30일(로그 보관).
- 커밋은 `main`에 하고 push는 하지 않는다(push = 직원 앱 배포). push는 사용자가 요청할 때만 한다.
- 커밋 메시지 끝: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Review Focus

1. **첫 실행 때 공유 폴더 하나가 끊겨 있음** → 나중에 연결됐을 때 그 폴더의 옛 파일을 몰아서 올리면 안 된다. 처음 보이는 순간의 파일을 '이미 본 것'으로 적는다. (Task 2)
2. **폴더가 잠시 끊겼다가 돌아옴** → 기록이 지워져 모든 파일을 새 파일로 보면 안 된다. (Task 2)
3. **월말 정리로 파일이 하위 폴더로 옮겨짐** → 기록에서만 빠지고, 마지막으로 올린 날짜는 남아 옛 파일이 되돌아와도 최신 자료를 덮지 않는다. (Task 2)
4. **파일을 읽는 도중 다시 저장됨** → 반쯤 읽은 내용을 올리지 않고 다음 차례로 미룬다. (Task 3)
5. **배차가 붙은 날의 출고표가 다시 저장됨** → 저장된 배차가 사라지지 않는다. 서버에서 바로 읽는 저장소로도 그래야 한다. (Task 3)

## 파일 구조

| 파일 | 책임 |
|---|---|
| `agent/rules.ts` | 파일 이름 → 종류별 날짜, 연도 폴더 고르기 |
| `agent/plan.ts` | 목록 + 기록 → 올릴 파일, 결과 → 새 기록과 알림(순수 함수) |
| `agent/state.ts` | `state.json` 읽기·쓰기 |
| `agent/run.ts` | 한 바퀴 실행(의존성을 받아 테스트 가능) |
| `agent/windows.ts` | PowerShell 호출: 암호화, 알림 |
| `agent/session.ts` | Supabase 클라이언트와 로그인 상태 |
| `agent/main.ts` | 명령 `run` / `login` / `check` |
| `agent/install.ps1`, `agent/uninstall.ps1` | 설치 폴더와 작업 스케줄러 |

---

### Task 1: 연말 날짜 수정

**Files:**
- Modify: `src/parsers/cells.ts`, `src/parsers/grid.ts:54-61`, `src/parsers/stock.ts:41`
- Test: `tests/cells.test.ts`, `tests/grid.test.ts`, `tests/stock.test.ts`

**Interfaces:**
- Produces: `nameDate(month: number, day: number, now: Date): string` (`src/parsers/cells.ts`) — 시트·파일 이름의 연도 없는 날짜를 `YYYY-MM-DD`로. 내년으로 봤을 때 오늘부터 31일 이내면 내년, 아니면 기존 `inferYear`.

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
// cells.test.ts
test('이름의 날짜: 연말에 본 1월은 내년, 연초에 본 12월은 작년', () => {
  expect(nameDate(1, 4, new Date(2026, 11, 31))).toBe('2027-01-04')
  expect(nameDate(1, 4, new Date(2026, 11, 21))).toBe('2027-01-04')
  expect(nameDate(12, 31, new Date(2027, 0, 4))).toBe('2026-12-31')
  expect(nameDate(12, 22, new Date(2026, 11, 21))).toBe('2026-12-22')
  expect(nameDate(1, 4, new Date(2026, 7, 1))).toBe('2026-01-04')
})
// grid.test.ts
expect(sheetBaseDate('1.4', new Date(2026, 11, 31))).toBe('2027-01-04')
```

`stock.test.ts`: 기존 재고 표본을 이름 `1.4.xlsx`, `now = new Date(2026, 11, 31)`로 해석하면 `date`가 `2027-01-04`.

- [ ] **Step 2: 실패 확인** — `npx vitest run tests/cells.test.ts tests/grid.test.ts tests/stock.test.ts` → 새 테스트만 FAIL
- [ ] **Step 3: `nameDate` 구현, `sheetBaseDate`와 `parseStockWorkbook`에서 사용** — `inferYear`와 셀 날짜(`toIsoDate`)는 그대로 둔다. 재고 이름에 연도가 있으면 지금처럼 그 연도를 쓴다.
- [ ] **Step 4: 통과 확인** — `npm test` → 전부 PASS
- [ ] **Step 5: 커밋** — `fix(parsers): 연말에 올린 1월 시트가 올해로 저장되던 날짜 수정`

---

### Task 2: 파일 고르기와 기록

**Files:**
- Create: `agent/rules.ts`, `agent/plan.ts`, `agent/state.ts`, `tsconfig.agent.json`
- Modify: `tsconfig.json` (references에 추가)
- Test: `tests/agentRules.test.ts`, `tests/agentPlan.test.ts`, `tests/agentState.test.ts`

`tsconfig.agent.json`은 `tsconfig.app.json`을 확장하고 `types: ["vite/client", "node"]`, `include: ["agent"]`, `exclude: []`, 별도 `tsBuildInfoFile`을 둔다.

**Interfaces:**
- Consumes: `nameDate` (Task 1), `addDays`, `todayIso` (`src/lib/dates.ts`), `ImportLine` (`src/lib/importFiles.ts`)
- Produces:

```ts
// rules.ts
export const FOLDERS = ['북항', '신항', 'LCL', '출고', '배차', 'RI', '재고'] as const
export type FolderKey = (typeof FOLDERS)[number]
export const LATEST_ONLY: ReadonlySet<FolderKey>
export function fileDate(key: FolderKey, name: string, now: Date): string | null // 받는 파일이면 날짜, 아니면 null
export function latestYearDir(names: string[]): string | null                      // '…(2026)' 중 가장 큰 해

// plan.ts
export type FileInfo = { name: string; path: string; mtime: number; size: number }
export type Listing = Record<FolderKey, FileInfo[] | null>                         // null = 접근 못함
export type FileRec = { mtime: number; size: number; status: 'pending' | 'settled' | 'failed'; firstFailedAt?: number; lastTryAt?: number; notified?: boolean }
export type FolderRec = { files: Record<string, FileRec>; applied: { date: string; mtime: number } | null; downSince?: number; downNotified?: boolean }
export type State = { version: 1; folders: Partial<Record<FolderKey, FolderRec>>; loginNotifiedOn?: string }
export type Job = { key: FolderKey; file: FileInfo; date: string }
export function plan(prev: State, listing: Listing, now: Date): { state: State; jobs: Job[]; notices: string[] }
export function settle(prev: State, job: Job, lines: ImportLine[], now: Date): { state: State; notices: string[] }

// state.ts
export function loadState(dir: string): State   // 파일이 없으면 { version: 1, folders: {} }, 깨졌으면 throw
export function saveState(dir: string, s: State): void // state.json.tmp에 쓴 뒤 rename
```

동작에서 정해 둔 것:
- `files`의 키는 `FileInfo.path`다. `prev`를 고치지 않고 새 `State`를 돌려준다.
- `prev.folders[key]`가 없으면 그 폴더의 첫 실행이다. 받는 파일을 모두 `settled`로 적고, `applied`는 그중 (날짜, mtime)이 가장 큰 것으로 한다. 받는 파일이 없으면 `null`.
- 새 파일이나 mtime·size가 바뀐 파일은 `pending`이 되고, 다음 `plan`에서도 같으면 작업이 된다.
- '최신만'은 (날짜, mtime)이 `applied`보다 큰 것 중 최댓값 하나만 작업이 되고 나머지 대상은 `settled`가 된다. 아직 `pending`인 더 새 파일은 기다리지 않는다.
- `settle`: `error` 줄이 하나라도 있으면 실패. 아니면 `settled`로 바꾸고 `applied`를 (날짜, mtime)이 더 큰 쪽으로 올린다. `warn` 줄이 있으면 그 문장으로 알림 하나.
- 실패한 파일은 첫 실패 후 10분까지 매번, 그 뒤에는 마지막 시도에서 1시간이 지나면 작업이 된다. 10분이 지난 실패에서 알림 한 번.
- 14일 넘게 뒤인 날짜는 `settled`로 적고 알림 하나.

- [ ] **Step 1: 이름 규칙 테스트 작성** (`now = new Date(2026, 11, 21)`)

```ts
test.each([
  ['북항', '북항보세운송현황(2026.12.22).xlsx', '2026-12-22'],
  ['북항', '북항보세운송현황(2026.12.4)Rev.1.xlsx', '2026-12-04'],
  ['신항', '신항보세운송현황(2026.12.1) REV.1.xlsx', '2026-12-01'],
  ['신항', '입항예정리스트 2026.xls', null],
  ['신항', '북항보세운송현황(2026.12.22).xlsx', null],
  ['LCL', 'LCL 항공 보세운송현황(2026.12.21).xlsx', '2026-12-21'],
  ['LCL', '~$LCL 항공 보세운송현황(2026.12.9).xlsx', null],
  ['출고', '12.21 한화오션 일일출하요청서.xlsx', '2026-12-21'],
  ['출고', '12.21 한화오션 일일출하요청서(편집).xlsx', null],
  ['배차', '12.17 한화오션 일일출하요청서(편집).xlsx', '2026-12-17'],
  ['배차', '12.18 한화오션 일일출하요청서 편집.xlsx', '2026-12-18'],
  ['배차', '12.18 한화오션 일일출하요청서.xlsx', null],
  ['RI', 'RI 준비자재(2026.12.01).xlsx', '2026-12-01'],
  ['재고', '12.18.xlsx', '2026-12-18'],
  ['재고', '12.18 Location.xlsx', null],
  ['재고', '13.40.xlsx', null],
] as const)('%s: %s → %s', (key, name, want) => expect(fileDate(key, name, now)).toBe(want))

test('연말에 만든 1.4 파일은 내년', () => expect(fileDate('재고', '1.4.xlsx', new Date(2026, 11, 31))).toBe('2027-01-04'))
test('연도 폴더', () => {
  expect(latestYearDir(['자료(2025)', '자료(2026)', '자료(2020)', '기타'])).toBe('자료(2026)')
  expect(latestYearDir(['기타'])).toBeNull()
})
```

맥에서 만든 이름(NFD)도 받도록 비교 전에 NFC로 바꾼다. 테스트 한 줄: `fileDate('북항', '북항보세운송현황(2026.12.22).xlsx'.normalize('NFD'), now)` → `2026-12-22`.

- [ ] **Step 2: 고르기 테스트 작성** — `Listing`을 만드는 짧은 도우미를 두고 아래를 각각 한 테스트로 쓴다. '두 번 실행'은 같은 목록으로 `plan`을 두 번 부르는 것이다.

| 테스트 이름 | 확인 |
|---|---|
| 첫 실행은 아무것도 올리지 않는다 | `jobs` 빈 배열, 다음 실행도 빈 배열 |
| 새 파일은 두 번째 실행에서 올린다 | 1회차 `[]`, 2회차 1개 |
| 저장 중(크기가 계속 바뀜)이면 미룬다 | 바뀌는 동안 `[]`, 멈춘 다음 실행에 1개 |
| 다시 저장된 최신 파일을 올린다 | mtime만 커져도 2회차에 1개 |
| 최신만: 옛 날짜 재저장은 건너뛴다 | 신항 12.22 적용 뒤 12.21 변경 → `[]` |
| 최신만: 같은 날짜 Rev는 나중에 저장된 것 | `Rev.1`의 mtime이 크면 1개, 작으면 `[]` |
| 최신만: 여러 개가 생기면 하나만 | 12.21·12.22 동시 → 12.22만, 다음 실행 `[]` |
| 날짜마다: 옛 날짜 재저장도 올린다 | RI 12.18, 배차 12.17 변경 → 각각 작업 |
| 작업 순서는 FOLDERS 순서 | 배차·출고 동시 → `['출고', '배차']` |
| 14일 넘게 뒤는 올리지 않고 한 번 알린다 | 12.21 기준 2027-01-05는 알림 1, 재실행 알림 0. 2027-01-04는 작업이 됨 |
| 처음에 끊겨 있던 폴더는 처음 보일 때 기준을 잡는다 (Review Focus 1) | `null` → 파일 5개 → `jobs` 계속 `[]` |
| 끊겼다 돌아와도 다시 올리지 않는다 (Review Focus 2) | 목록 → `null` → 같은 목록 → `[]` |
| 30분 넘게 끊기면 한 번 알린다 | 29분 0, 31분 1, 40분 0. 돌아왔다 다시 끊기면 새로 셈 |
| 옮겨진 파일은 기록에서 빠지고 적용 날짜는 남는다 (Review Focus 3) | 빈 배열 목록 뒤 옛 파일이 돌아와도 `[]` |
| 실패하면 10분까지 매번, 그 뒤 1시간마다 | 1분·9분 뒤 작업 있음, 10분 뒤 실패로 알림 1, 그로부터 30분 뒤 `[]`, 61분 뒤 작업, 추가 알림 0 |
| 실패 뒤 다시 저장되면 처음부터 | 알림 여부와 첫 실패 시각이 지워짐 |
| 최신만: 더 새 파일이 올라가면 실패한 옛 파일은 그만 | 12.21 실패, 12.22 성공 → 1시간 뒤에도 `[]` |
| 경고는 알리고 완료로 본다 | `warn` 줄 → 알림 1, 다음 실행 `[]` |

- [ ] **Step 3: 기록 테스트 작성** — 임시 폴더에서: 없으면 빈 기록, 저장 후 읽으면 같음, `'{깨짐'`이면 throw, `version`이 1이 아니어도 throw
- [ ] **Step 4: 실패 확인** — `npx vitest run tests/agentRules.test.ts tests/agentPlan.test.ts tests/agentState.test.ts` → 모듈 없음으로 FAIL
- [ ] **Step 5: 세 파일 구현**
- [ ] **Step 6: 통과 확인** — 위 명령 PASS, `npx tsc -b` 오류 없음
- [ ] **Step 7: 커밋** — `feat(agent): 자동 업로드할 파일을 고르는 규칙과 기록`

---

### Task 3: 한 바퀴 실행

**Files:**
- Create: `agent/run.ts`
- Modify: `src/lib/upload.ts:24`, `src/lib/importFiles.ts` (저장소 타입만), `src/storage/repository.ts`
- Test: `tests/agentRun.test.ts`

**Interfaces:**
- Consumes: Task 2 전부, `uploadFiles`, `Remote`, `daysBetween`, `createFakeRemote`
- Produces:

```ts
// src/storage/repository.ts
export type UploadRepository = Pick<Repository, 'getRange' | 'replaceDays'>

// agent/run.ts
export function createRemoteRepo(remote: Remote): { repo: UploadRepository; setFileName: (name: string) => void }
export type Connection = {
  remote: Remote
  saveRi: (date: string, items: RiItem[]) => Promise<void>
  saveStock: (date: string, items: StockItem[]) => Promise<void>
}
export type RunDeps = {
  dir: string; now: () => Date
  list: () => Promise<Listing>
  read: (f: FileInfo) => Promise<ArrayBuffer | null> // 읽는 사이 mtime·size가 바뀌었으면 null
  connect: () => Promise<Connection | 'login'>
  notify: (text: string) => void
  log: (text: string) => void
}
export async function runOnce(deps: RunDeps): Promise<void>
```

정해 둔 것:
- `getRange`는 `remote.fetchDays('출고', daysBetween(from, to))`의 출고만 돌려주고 `inbound`는 빈 배열이다. 업로드 코드는 출고만 읽는다.
- 작업이 없으면 `connect`를 부르지 않는다.
- `connect`가 `'login'`이면 작업을 실패로 적지 않고 기록만 저장한다. `loginNotifiedOn`이 오늘이 아니면 `자동 업로드가 멈췄어요. 다시 로그인해 주세요`를 알린다.
- `connect`나 `read`가 던지면 그 작업은 `error` 줄 하나로 `settle`한다. `read`가 `null`이면 그 파일을 `pending`으로 남긴다.
- 작업 하나가 끝날 때마다 `saveState`를 한다.
- 로그 한 줄은 `HH:MM:SS 종류 파일이름 결과`이며 엑셀 내용은 쓰지 않는다. `ImportLine.text`에는 읽지 못한 배차 줄 원문이 들어갈 수 있으므로, `warn` 줄은 로그에 `경고 있음`으로만 쓰고 전문은 알림에만 쓴다.

- [ ] **Step 1: 테스트 작성** — 가짜 원격과 `tests/fixtures`의 엑셀을 쓰고, `now`는 2026-11-05 부근으로 한다.

| 테스트 이름 | 확인 |
|---|---|
| 새 출고 파일이 원격에 저장된다 | 첫 실행 후 파일 추가, 두 번 실행 → `replaceDays` 1회, 세 번째 실행에도 1회 |
| 올릴 것이 없으면 연결하지 않는다 | `connect` 호출 0 |
| 로그인이 풀리면 파일을 남기고 하루 한 번 알린다 | 같은 날 두 번 실행 알림 1, 다음 날 1 추가, 로그인 회복 후 업로드됨 |
| 한 파일의 실패가 다른 파일을 막지 않는다 | `failNext('replaceDays')` → 뒤 파일은 저장, 실패 파일은 다음 실행에 저장 |
| 배차가 먼저 오면 출고 뒤에 붙는다 | 배차만 → 실패 기록, 출고 추가 후 → 저장된 출고에 `dispatch.vehicles` 있음 |
| 출고표를 다시 올려도 배차가 남는다 (Review Focus 5) | 배차 적용 후 출고 mtime 변경 → `dispatch.vehicles` 그대로 |
| 읽는 도중 바뀐 파일은 미룬다 (Review Focus 4) | `read`가 `null` 한 번 → 저장 0, 이후 실행에 저장 |
| 기록이 깨지면 올리지 않고 던진다 | `runOnce` reject, `connect` 0, 깨진 파일 그대로 |
| 경고의 원문은 로그에 없다 | 읽지 못한 배차 줄이 `log` 인자에 없고 `notify`에는 있음 |

- [ ] **Step 2: 실패 확인** — `npx vitest run tests/agentRun.test.ts` → FAIL
- [ ] **Step 3: 타입을 `UploadRepository`로 좁히고 `agent/run.ts` 구현** — `upload.ts`와 `importFiles.ts`는 동작을 바꾸지 않는다.
- [ ] **Step 4: 통과 확인** — `npm test` 전부 PASS, `npx tsc -b` 오류 없음
- [ ] **Step 5: 커밋** — `feat(agent): 폴더를 한 번 살펴 새 엑셀을 올리는 실행부`

---

### Task 4: 로그인, 알림, 명령

**Files:**
- Create: `agent/windows.ts`, `agent/session.ts`, `agent/main.ts`, `agent/folders.example.json`, `vite.agent.config.ts`
- Modify: `package.json` (scripts), `tsconfig.node.json` (include에 `vite.agent.config.ts`)
- Test: `tests/agentSession.test.ts`

**Interfaces:**
- Consumes: `runOnce`, `RunDeps`, `Connection`, `adminEmail`, `roleOf` (`src/auth/auth.ts`), `createSupabaseRemote`, `saveRi`, `saveStock`
- Produces:

```ts
// windows.ts
export function protect(text: string): string     // DPAPI, 현재 사용자
export function unprotect(blob: string): string
export function toast(body: string): void         // 제목 'BNL 자동 업로드'. 실패해도 던지지 않는다

// session.ts
export type Crypto = { protect(s: string): string; unprotect(s: string): string }
export function fileStorage(file: string, crypto: Crypto): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export function openClient(dir: string, crypto: Crypto): SupabaseClient
export async function connect(client: SupabaseClient): Promise<Connection | 'login'>
```

정해 둔 것:
- PowerShell은 `powershell.exe -NoProfile -NonInteractive -EncodedCommand`로 부르고 값은 base64로 표준 입력에 넣는다. 명령 앞에 `$ProgressPreference='SilentlyContinue'`를 두고 `windowsHide: true`를 준다. 암호화는 `ConvertTo-SecureString`과 `ConvertFrom-SecureString`(2026-12-21 이 PC에서 4KB 값 왕복 확인), 알림은 WinRT `ToastNotificationManager`에 PowerShell의 AppUserModelID를 쓴다. 알림 글은 XML 이스케이프한다.
- 로그인 상태는 `<dir>/session.dat` 하나다. `setItem`은 임시 파일에 쓴 뒤 rename한다. 풀 수 없는 파일은 `null`로 본다.
- 클라이언트 옵션: `persistSession: true, autoRefreshToken: false, detectSessionInUrl: false`. `connect`는 `getSession()`을 부른다. 세션이 없거나 역할이 `admin`이 아니면 `'login'`, 네트워크 오류(`AuthRetryableFetchError`)면 던진다.
- 설치 폴더는 `path.join(os.homedir(), '.bnl-warehouse-agent')`. `%LOCALAPPDATA%`는 쓰지 않는다.
- `folders.json`은 `FOLDERS`의 7개 키와 경로 문자열이다. LCL 경로는 연도 폴더들이 들어 있는 상위 폴더이고 `latestYearDir`로 고른다. 키가 빠졌거나 빈 값이면 어떤 키인지 말하고 끝낸다. 예시 파일의 경로는 `\\\\server\\share\\북항` 같은 가짜 값이다.
- 목록은 폴더별로 읽고 실패한 폴더만 `null`로 한다. 폴더 자체는 접근되지만 하위 항목 하나의 정보를 읽지 못하면 그 폴더도 `null`로 한다(기록이 빠지는 것을 막음).
- `run`: 로그는 `<dir>/logs/YYYY-MM-DD.log`에 쓰고 30일 지난 로그를 지운다. 예상 못 한 오류는 로그에 쓰고 같은 내용의 알림은 하루 한 번만 한다(`<dir>/last-error.json`에 날짜와 문장). 끝나면 `process.exit`한다.
- `login`: 아이디는 보이게, 비밀번호는 보이지 않게 입력받고 `signInWithPassword`를 부른다. 역할이 `admin`이 아니면 로그아웃하고 실패로 끝낸다. 성공 문구는 `로그인됐어요. 비밀번호는 저장하지 않았어요.`
- `check`: 폴더마다 (날짜, mtime)이 가장 큰 파일을 골라 해석하고 `폴더 · 파일 이름 · 날짜 · 건수`를 출력한다. 연결, 기록 저장, 업로드를 하지 않는다. 건수는 `uploadFiles`에 아무것도 저장하지 않는 저장소를 넣어 얻는다. 배차는 같은 실행의 출고 해석 결과에 붙인다.

`package.json`:

```json
"agent:build": "vite build --config vite.agent.config.ts",
"agent:login": "node dist-ssr/agent.mjs login",
"agent:check": "node dist-ssr/agent.mjs check"
```

`vite.agent.config.ts`: `build.ssr = 'agent/main.ts'`, `outDir = 'dist-ssr'`(이미 git 제외), 출력 `agent.mjs`, `ssr.noExternal = true`, `target = 'node24'`, PWA 플러그인 없음, `publicDir: false`.

- [ ] **Step 1: 테스트 작성** — 뒤집기 함수를 가짜 `Crypto`로 쓴다: 저장 후 읽으면 같음, 파일에 원문이 없음, 깨진 파일은 `null`, `removeItem` 뒤 `null`. `connect`는 가짜 클라이언트로: 세션 없음 → `'login'`, `staff` → `'login'`, `admin` → 객체, 재시도 가능한 오류 → reject.
- [ ] **Step 2: 실패 확인** — `npx vitest run tests/agentSession.test.ts` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과와 빌드 확인** — `npm test`, `npx tsc -b`, `npm run agent:build`를 실행해 모두 성공, `dist-ssr/agent.mjs` 생성
- [ ] **Step 5: 이 PC에서 확인** — 시험값으로 `protect`→`unprotect` 왕복, `toast('시험 알림')`이 화면에 뜨는지 확인. 설치 폴더에 실제 경로로 `folders.json`을 만들고 `npm run agent:check` → 7개 폴더 모두 파일 이름과 1건 이상의 건수, 오류 없음. 출력에 직원 이름이나 경로가 없는지도 본다.
- [ ] **Step 6: 커밋** — `git status`로 `folders.json`이 없는지 본 뒤 `feat(agent): 로그인 보관, 윈도우 알림, 점검 명령`

---

### Task 5: 설치와 문서

**Files:**
- Create: `agent/install.ps1`, `agent/uninstall.ps1` (둘 다 한글이 있으므로 UTF-8 BOM)
- Modify: `package.json`, `docs/operations.md`, `README.md`

**Interfaces:**
- Consumes: `dist-ssr/agent.mjs`, 설치 폴더 규칙 (Task 4)
- Produces: 작업 스케줄러 작업 `BNL 자동 업로드`

`package.json`: `agent:install` = `npm run agent:build && powershell -NoProfile -ExecutionPolicy Bypass -File agent/install.ps1`, `agent:uninstall` = `powershell -NoProfile -ExecutionPolicy Bypass -File agent/uninstall.ps1`. `agent:login`과 `agent:check`는 그대로 `dist-ssr`을 쓴다(설치 폴더의 기록과 설정을 함께 쓴다).

`install.ps1`이 하는 일:
1. 설치 폴더를 만들고 `agent.mjs`를 복사한다(임시 이름으로 복사한 뒤 바꾸기).
2. `folders.json`이 없으면 예시를 복사하고 `폴더 경로를 적은 뒤 다시 실행해 주세요`를 출력한 뒤, 등록하지 않고 끝낸다.
3. 작업을 등록한다(있으면 바꿈).
   - 동작: `conhost.exe --headless "<node 전체 경로>" "<설치 폴더>\agent.mjs" run`
   - 트리거: 지금부터 1분마다, 끝없이
   - 사용자: 현재 사용자, `LogonType Interactive`, 보통 권한
   - 설정: `MultipleInstances IgnoreNew`, `ExecutionTimeLimit` 10분, 배터리에서도 실행, `StartWhenAvailable`

`conhost --headless`는 창 없이 실행되지만 종료 코드를 전달하지 않는다(2026-12-21 확인). 성공 여부는 로그로 본다.

- [ ] **Step 1: 스크립트 작성**
- [ ] **Step 2: 문서 작성** — `docs/operations.md`에 '엑셀 자동 업로드' 절: 설치, 로그인, 점검, 끄기, 로그 위치, `git pull` 뒤 `agent:install` 다시 실행, 알림별 할 일. `README.md` 관리자 절에 자동 업로드 한 줄과 올리기 탭이 비상용이라는 안내. 실제 경로와 이름은 쓰지 않는다.
- [ ] **Step 3: 전체 확인** — `npm test`, `npx tsc -b`, `npm run lint`, `npm run build` 모두 성공(린트는 기존 경고만)
- [ ] **Step 4: 공개 저장소 점검** — 커밋할 내용에서 회사 서버 주소와 실제 `folders.json`의 경로 문자열을 검색해 0건
- [ ] **Step 5: 커밋** — `feat(agent): 자동 업로드 설치 스크립트와 운영 문서`

---

### Task 6: 이 PC에서 켜기

사용자가 함께해야 하는 단계다. 실제 앱에 자료가 올라가므로 시작 전에 사용자에게 알린다.

- [ ] **Step 1: 로그인** — 사용자가 직접 터미널에서 `npm run agent:login`을 실행한다. 비밀번호를 대신 입력하지 않는다.
- [ ] **Step 2: 최종 점검** — `npm run agent:check` → 7개 폴더 정상
- [ ] **Step 3: 켜기** — `npm run agent:install`. 2분 뒤 `state.json`이 생기고 로그에 업로드가 없는지(첫 실행 기준 잡기) 확인
- [ ] **Step 4: 창 확인** — 3분 동안 1분마다 실행되는데 창이 번쩍이지 않는지 사용자에게 확인
- [ ] **Step 5: 실제 파일 확인** — 다음에 들어오는 파일이 약 3분 안에 올라갔는지 로그와 앱에서 확인. 확인한 종류를 적고, 아직 들어오지 않은 종류는 '미확인'으로 보고한다.
- [ ] **Step 6: 다시 켠 뒤 확인** — 사용자가 PC를 다시 켠 뒤 로그가 이어지는지 확인
- [ ] **Step 7: 배포 여부 묻기** — 연말 날짜 수정이 직원 앱(올리기 탭)에 적용되려면 push가 필요하다. 사용자가 요청하면 push한다.
