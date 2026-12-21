# 운영 절차 (v2 클라우드)

비밀 값(관리자 비밀번호, 직원 PIN, VAPID 비밀 키, service role 키)은 이 문서·저장소·채팅에 쓰지 않는다.
명령은 저장소 폴더에서 **터미널 앱**으로 실행한다. 프로젝트는 `npx supabase link`로 연결되어 있어야 한다.

## 구성

| 항목 | 위치 |
|---|---|
| 앱 공개 설정 (URL, publishable 키, VAPID 공개 키) | `.env.local`(git 제외), GitHub Actions Variables `VITE_*` |
| 계정 | Supabase › Authentication › Users — 관리자 1명(`role=admin`), 직원 개인 계정(`role=staff`, 직원 탭에서 만듦) |
| 역할 | `auth.users.raw_app_meta_data.role` (사용자가 바꿀 수 없음) |
| 서버 비밀 값 | `npx supabase secrets list --remote` — `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` |
| DB 구조 | `supabase/migrations/` |
| 서버 함수 | `supabase/functions/` — `staff-login`(로그인 전 호출, JWT 검사 끔), `staff-accounts`(직원 계정), `notify`, `holidays`(구글 공휴일 캘린더 중계) |

## 직원 계정·권한

관리자로 앱 로그인 › **직원** 탭에서 직원마다 계정(이름·아이디·개인 PIN)을 만들고 권한(컨테이너 상태 변경·휴가 달력 편집)을 켠다. 권한이 없으면 보기만 한다. 권한은 표(`staff_accounts`)에서 읽어 바로 적용된다. 개인 PIN을 바꾸면 그 폰은 1시간 안에 로그아웃되고, 계정을 지우면 알림 구독도 함께 지워진다. 계정 비밀번호는 아무도 모르는 난수라 로그인은 `staff-login`으로만 된다.

로그인이 15분 동안 20번 틀리면 모두 15분간 잠긴다. 기다리면 풀린다.

## 관리자 비밀번호 변경

Supabase › Authentication › Users › 관리자 › **Send password recovery**, 또는 같은 화면에서 직접 변경.

## 알림(VAPID) 키 교체

키를 바꾸면 모든 폰의 알림 구독이 무효가 된다(각자 알림 다시 켜기).

1. `npx -y web-push@3.6.7 generate-vapid-keys --json > vapid.local` (출력을 화면에 띄우지 않는다)
2. 공개 키 → `.env.local`의 `VITE_VAPID_PUBLIC_KEY`와 GitHub Variables, 그리고 `VAPID_PUBLIC_KEY` 비밀 값. 비밀 키 → `VAPID_PRIVATE_KEY` 비밀 값
3. 앱 재배포, `rm vapid.local`

## DB 구조 변경 · 함수 재배포

```bash
npx supabase migration new <이름>     # supabase/migrations/ 에 SQL 작성
npx supabase db push --remote
npx supabase functions deploy staff-login staff-accounts notify holidays --use-api --remote
```

## 점검

`scripts/verify-cloud.mjs` — 권한·PIN·업로드 롤백·실시간·알림 권한을 원격 프로젝트에 대해 확인한다(사용법은 스크립트 머리말).

## 엑셀 자동 업로드 (사무실 PC)

사무실 윈도우 PC가 공유 폴더 7개를 1분마다 살펴 새로 생기거나 다시 저장된 엑셀을 앱에 올린다. 그 PC에 로그인되어 있고 회사 네트워크와 인터넷이 연결돼 있을 때만 동작한다. 여러 PC에 설치하지 않는다.

| 할 일 | 명령(저장소 폴더에서) |
|---|---|
| 처음 설치 | `npm run agent:install` → 안내된 `folders.json`에 실제 경로 적기 → `npm run agent:login` → 다시 `npm run agent:install` |
| 올리지 않고 폴더 점검 | `npm run agent:check` |
| 관리자 다시 로그인 | `npm run agent:login` |
| 끄기 | `npm run agent:uninstall` |
| 코드가 바뀐 뒤 적용 | `git pull` → `npm ci` → `npm run agent:install` |

- 설정·기록·로그는 사용자 폴더의 `.bnl-warehouse-agent`에 있다. `folders.json`에는 회사 경로가 있으므로 저장소에 올리지 않는다.
- 처음 켤 때 이미 있던 파일은 올리지 않는다. 필요하면 앱의 **올리기** 탭으로 올린다.
- 파일 이름 규칙은 `agent/rules.ts`. 이름이 다르면 알림 없이 건너뛴다.

| 알림 | 할 일 |
|---|---|
| 다시 로그인해 주세요 | `npm run agent:login`. 밀린 파일은 저절로 올라간다 |
| 폴더에 30분 넘게 접근하지 못했어요 | 회사 네트워크 연결 확인. 폴더를 옮겼으면 `folders.json` 수정 |
| ❌ 파일 이름: … | 10분 동안 실패함. 파일을 고쳐 다시 저장하거나 올리기 탭 사용 |
| ⚠️ … | 올라갔지만 읽지 못한 부분이 있음. 엑셀의 그 줄 확인 |
| 파일 이름의 날짜가 너무 멀어 | 잘못 적었으면 파일 이름을 고친다. 미리 만든 파일이면 그대로 둔다(14일 안으로 가까워지면 올라감) |
| 기록 파일(state.json)을 읽지 못했어요 | `state.json`을 지우면 지금 있는 파일을 기준으로 다시 시작한다. 그사이 바뀐 파일은 올리기 탭으로 올린다 |

## 휴가 메일 자동 등록 (같은 PC)

자동 업로드가 매일 09:00와 14:00에 아웃룩의 휴가 폴더를 읽어 신청·취소·변경을 앱 달력에 반영한다. PC와 아웃룩(클래식)이 켜져 있어야 하고, 꺼져 있었으면 켜진 뒤 10분 안에 이어서 한다. 메일은 읽기만 한다. 분명하지 않은 메일은 넣지 않고 윈도우 알림으로 알린다. 앱 달력에 한 번도 없던 이름(새 직원)도 알림으로 가므로, 첫 휴가는 앱에서 직접 넣는다. 그다음부터 자동으로 읽는다.

켜는 순서:

1. `.bnl-warehouse-agent`에 `vacation.json` 만들기: `{"account": "아웃룩 왼쪽에 보이는 계정 이름", "folder": "휴가 폴더 이름"}`. 메일 주소가 있으므로 저장소에 올리지 않는다.
2. `npm run agent:install`
3. `npm run agent:vacation-check` — 아무것도 넣지 않고 번호 목록만 보여 준다(하루 동안 쓸 수 있음)
4. `npm run agent:vacation-start -- --except 2,5` — 뺄 번호를 적는다. 없으면 `--`부터 생략

끄기: `vacation.json`의 이름을 바꾼다. 이름을 되돌리면 이어서 한다(60일 넘게 껐으면 그 전 메일은 읽지 못한다).

| 알림 | 할 일 |
|---|---|
| 휴가 메일을 확인해 주세요 | 메일을 보고 앱 달력에서 직접 고친다. 같은 메일은 다시 알리지 않는다 |
| 휴가를 달력에서 지웠어요 · 종류를 바꿨어요 | 맞으면 그대로 둔다. 틀렸으면 앱 달력에서 되돌린다 |
| 다시 로그인해 주세요 | `npm run agent:login`. 밀린 메일은 저절로 처리된다 |
| 휴가 폴더를 찾지 못했어요 | 아웃룩에서 폴더 이름을 바꿨는지 보고 `vacation.json`을 고친다 |
| 한 시간째 처리하지 못했어요 | 아웃룩이 '응답 없음'인지, 인터넷이 되는지 확인한다 |
| 기록 파일(vacation-state.json)을 읽지 못했어요 | 파일을 지우고 켜는 순서 3번부터 다시 한다 |

추가·삭제·변경한 이름, 날짜, 종류는 `logs` 폴더에 30일 동안 남는다. 잘못 지운 휴가는 `휴가 삭제`로 찾는다.
