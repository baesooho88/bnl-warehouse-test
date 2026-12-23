# BNL 입출고 앱 작업 규칙

구조, 명령, 컴퓨터별 역할은 `README.md`, 서버 운영은 `docs/operations.md`에 있다. 여기에는 매번 지킬 것만 적는다.

## 말하기
- 항상 한국어로, 짧고 쉽게 답한다. 앱 화면 글과 커밋 메시지도 한국어로 쓴다.

## 공개 저장소
- `source/`와 받은 엑셀의 이름, 전화번호, 메모, 업체 값을 코드, 테스트, 문서, 커밋 메시지에 옮기지 않는다. `테스트A`, `010-0000-0000` 같은 가짜 값을 쓴다.
- 비밀번호, PIN, service role 키, VAPID 비밀 키, 실제 이메일은 저장소, 채팅, 로그 어디에도 쓰지 않는다. 사용자가 터미널에 직접 입력한다.
- 커밋 전에 `.claude/hooks/check-private.mjs`가 검사한다. 막히면 값을 고치고, 검사를 피해 가지 않는다. 사람 이름은 찾지 못하므로 직접 확인한다.

## 작업 순서
1. 새 브랜치에서 고치고 `npm test`, `npm run build`를 통과시킨 뒤 커밋하고 알린다.
2. 사용자가 "main에 합쳐줘"라고 하면 fast-forward로 합치고 다시 테스트한다.
3. `git push`, `npx supabase db push --remote`, `npx supabase functions deploy --remote`는 사용자가 한다. 필요한 명령만 알려 준다.
4. push했다고 하면 `/배포확인`을 쓴다.

- 운영 DB는 읽기만 한다(`npx supabase db query --remote --read-only`). 값을 바꿔야 하면 먼저 묻는다.
- `agent:install`, `agent:login`, `agent:vacation-start`는 사무실 윈도우 PC에서만 실행한다. Mac에서는 실행하지 않는다.
- 화면 확인에 가짜 서버나 가짜 로그인을 썼으면 끝난 뒤 그 창과 서버를 바로 닫는다.

## 화면 규칙
- 관리자 메뉴에서 '올리기' 탭은 항상 맨 끝이다. 새 탭은 그 앞에 넣는다.
- 화면을 고치면 휴대폰(375px), PC(1024px 이상), 어두운 화면을 모두 확인한다.
- 자재명은 굵게 쓰지 않는다. 노란색(`--signal`)은 지금 꼭 봐야 하는 것에만 쓴다.
