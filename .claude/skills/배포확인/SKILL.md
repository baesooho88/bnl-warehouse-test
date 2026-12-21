---
description: push한 뒤 GitHub Pages 배포가 끝났는지, 실제 주소가 새 파일을 내보내는지 확인한다. 사용자가 "push 완료했어, 배포 확인해줘"처럼 말할 때 사용.
---

1. 저장소 폴더에서 `node .claude/skills/배포확인/check.mjs`를 실행한다. 한 번에 1분까지만 기다리므로, "아직 배포 중"이면 다시 실행한다(보통 2~3분).
2. `git diff --stat <이전 배포 커밋>..origin/main -- supabase agent src/parsers src/storage src/lib src/vacation`으로 이번 push에 서버나 사무실 PC가 쓰는 코드가 있는지 본다.
   - `supabase/migrations`가 바뀌었으면 `npx supabase migration list --remote`(읽기만 함)로 적용됐는지 확인한다.
   - `supabase/functions`가 바뀌었으면 함수 배포를 했는지 사용자에게 묻는다.
   - `agent/`나 그것이 함께 쓰는 `src/` 코드가 바뀌었으면 사무실 PC에서 할 일(README '컴퓨터별 역할')을 알린다.
3. 한국어로 짧게 알린다: 배포 결과, 휴대폰에서 봐 줄 화면(이번에 바뀐 것만), 확인하지 못한 것(로그인한 뒤의 화면).

push, `db push`, `functions deploy`는 사용자가 직접 한다. 실패했으면 원인을 찾아 알리고, 다시 배포하지 않는다.
