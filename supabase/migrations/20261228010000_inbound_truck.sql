-- LCL: 엑셀에서 차량 칸이 여러 줄로 병합돼 있으면 그 B/L들은 같은 차에 실린 것이다. 같은 차끼리 같은 값('12.28:9').
-- 차량 글씨만으로는 '1T 한 대에 두 건'과 '1T 두 대에 한 건씩'을 가릴 수 없다. replace_days는 새 열을 그대로 받는다.
alter table public.inbound add column truck text;
