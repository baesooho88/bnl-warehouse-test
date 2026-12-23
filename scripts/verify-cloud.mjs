// 원격 Supabase 프로젝트의 권한·PIN·업로드·실시간·알림 권한을 실제로 확인한다.
// 사용: ADMIN_EMAIL=… ADMIN_PASSWORD=… STAFF_ID=… STAFF_PIN=… node --env-file=.env.local scripts/verify-cloud.mjs
// STAFF_ID는 권한을 하나도 켜지 않은 직원 계정. 비밀 값은 출력하지 않는다. 테스트 행은 2099-01-01(신항)에만 쓰고 끝에 지운다.
// 잠금(20회 실패)은 실제 직원을 15분 막으므로 여기서 하지 않는다(tests/pin.test.ts).
import { createClient } from '@supabase/supabase-js'

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key, ADMIN_EMAIL, ADMIN_PASSWORD, STAFF_ID, STAFF_PIN } = process.env
if (!url || !key || !ADMIN_EMAIL || !ADMIN_PASSWORD || !STAFF_ID || !STAFF_PIN) {
  console.error('필요: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY(.env.local), ADMIN_EMAIL, ADMIN_PASSWORD, STAFF_ID, STAFF_PIN')
  process.exit(2)
}

const TEST_DATE = '2099-01-01'
const KIND = '입고-신항'
const client = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
let failed = 0
const check = (ok, text) => { if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${text}`) }
const row = (n) => ({ id: `verify-${n}`, port: '신항', base_date: TEST_DATE, bl: `VERIFY${n}`, containers: [], raw: {} })
const countTest = async (c) => (await c.from('inbound').select('id', { count: 'exact', head: true }).eq('base_date', TEST_DATE)).count
const maxLog = async (c) => (await c.from('upload_log').select('id').order('id', { ascending: false }).limit(1)).data?.[0]?.id ?? 0
const callFn = (name, body, token) =>
  fetch(`${url}/functions/v1/${name}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? key}` }, body: JSON.stringify(body) })

// 1. 비로그인
const anon = client()
for (const t of ['inbound', 'outbound', 'upload_log', 'vacations', 'container_status', 'inspections', 'ri_items']) {
  const { data, error } = await anon.from(t).select('*').limit(1)
  check(!!error || data.length === 0, `비로그인 ${t} 읽기 차단`)
}

// 2. PIN
const wrong = String((Number(STAFF_PIN) + 1) % 1_000_000).padStart(6, '0')
check((await callFn('staff-login', { id: STAFF_ID, pin: wrong })).status === 401, '틀린 PIN → 401')
const res = await callFn('staff-login', { id: STAFF_ID, pin: STAFF_PIN })
const staff = client()
if (res.status === 200) await staff.auth.setSession(await res.json())
const staffSession = (await staff.auth.getSession()).data.session
check(staffSession?.user.app_metadata.role === 'staff', '맞는 PIN → 직원 세션(role=staff)')

// 3·4. 관리자 업로드, 직원 쓰기 차단
const admin = client()
const signin = await admin.auth.signInWithPassword({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
check(signin.data.user?.app_metadata.role === 'admin', '관리자 로그인(role=admin)')
const replace = (c, rows) => c.rpc('replace_days', { kind: KIND, base_dates: [TEST_DATE], rows, file_name: 'verify-cloud' })

// 5. 실시간: 직원이 구독한 뒤 관리자가 올린다
let gotEvent
const event = new Promise((r) => { gotEvent = r })
const channel = staff.channel('verify').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'upload_log' }, () => gotEvent(true))
await new Promise((r) => channel.subscribe((s) => { if (s === 'SUBSCRIBED' || s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') r() }))
let gotVacation
const vacationEvent = new Promise((r) => { gotVacation = r })
const vChannel = staff.channel('verify-vacations').on('postgres_changes', { event: '*', schema: 'public', table: 'vacations' }, () => gotVacation(true))
await new Promise((r) => vChannel.subscribe((s) => { if (s === 'SUBSCRIBED' || s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') r() }))
const vac = { date: TEST_DATE, name: '테스트A', type: '연차' }
const countVac = async () => (await admin.from('vacations').select('id', { count: 'exact', head: true }).eq('date', TEST_DATE)).count

try {
  const log0 = await maxLog(admin)
  const first = await replace(admin, [row(1), row(2)])
  check(!first.error && (await countTest(admin)) === 2 && (await maxLog(admin)) > log0, '관리자 replace_days 성공 + 업로드 기록 추가')
  check(await Promise.race([event, new Promise((r) => setTimeout(() => r(false), 10_000))]), '직원이 업로드 기록을 실시간으로 받음(10초 안)')
  await replace(admin, [row(1), row(2)])
  check((await countTest(admin)) === 2, '같은 날짜 다시 올리면 행 수 그대로(통째 교체)')
  const log1 = await maxLog(admin)
  const bad = await replace(admin, [row(3), row(3)])
  check(!!bad.error && (await countTest(admin)) === 2 && (await maxLog(admin)) === log1, '잘못된 행(id 중복) → 실패하고 기존 행·기록 유지(롤백)')

  check(((await staff.from('inbound').select('id').limit(1)).data ?? []).length > 0, '직원 읽기 가능')
  check(!!(await staff.from('inbound').insert(row(9))).error, '직원 inbound 쓰기 거부')
  await staff.from('inbound').delete().eq('base_date', TEST_DATE)
  check((await countTest(admin)) === 2, '직원 inbound 삭제 무효')
  check(!!(await replace(staff, [])).error, '직원 replace_days 거부')
  check(((await staff.from('staff_account_pins').select('*')).data ?? []).length === 0, '직원 PIN 해시 읽기 0행')
  check(((await staff.from('staff_accounts').select('user_id')).data ?? []).length === 1, '직원은 본인 계정 한 줄만 읽음')
  check(((await staff.from('staff_accounts').update({ perms: ['container'] }).eq('login_id', STAFF_ID).select()).data ?? []).length === 0, '직원이 스스로 권한을 켤 수 없음')

  // 6. 알림은 관리자만
  check((await callFn('notify', { date: TEST_DATE, inbound: 0, outbound: 0, sameDay: 0 }, staffSession?.access_token)).status === 403, '직원이 notify 호출 → 403')

  // 휴가 달력: 관리자만 쓰기, 같은 날 같은 이름 한 번, 실시간
  const vAdd = await admin.from('vacations').insert(vac)
  check(!vAdd.error, `관리자 휴가 추가${vAdd.error ? ` — ${vAdd.error.code} ${vAdd.error.message}` : ''}`)
  check((await admin.from('vacations').insert(vac)).error?.code === '23505', '같은 날 같은 이름 다시 추가 → 거부(23505)')
  check(await Promise.race([vacationEvent, new Promise((r) => setTimeout(() => r(false), 10_000))]), '직원이 휴가 변경을 실시간으로 받음(10초 안)')
  check(!!(await staff.from('vacations').insert({ ...vac, name: '테스트B' })).error, '직원 휴가 추가 거부')
  await staff.from('vacations').delete().eq('date', TEST_DATE)
  check((await countVac()) === 1, '직원 휴가 삭제 무효')

  // 컨테이너 상태: 관리자만 바꿈(테스트 B/L은 실제와 겹치지 않는 값)
  const cs = { bl: 'VERIFY-BL-2099', container_no: 'VERIFY0000001', status: '반입됨' }
  check(!(await admin.from('container_status').upsert(cs, { onConflict: 'bl,container_no' })).error, '관리자 컨테이너 상태 변경')
  check(!!(await staff.from('container_status').upsert({ ...cs, status: '입고예정' }, { onConflict: 'bl,container_no' })).error, '직원 컨테이너 상태 변경 거부')
  check((await staff.from('container_status').select('status').eq('bl', cs.bl)).data?.[0]?.status === '반입됨', '직원은 상태를 읽을 수 있음(바뀌지 않음)')

  // RI 검사 완료: 직원도 표시·되돌리기 가능. 알림은 실제 폰으로 가므로 여기서 보내지 않는다.
  check(!(await staff.from('inspections').upsert({ bl: 'VERIFY-BL-2099', total: 3, opened: 3, inspected: 1, done_at: null }, { onConflict: 'bl' })).error, '직원 RI 진행 저장')
  check(!!(await staff.from('inspections').update({ repacked: 2 }).eq('bl', 'VERIFY-BL-2099')).error, '검사보다 많은 재포장 수는 거부')
  check((await admin.from('inspections').select('bl').eq('bl', 'VERIFY-BL-2099')).data?.length === 1, '관리자도 RI 진행이 보임')
  const riWork = async () => (await staff.from('ri_work').select('opened, inspected').eq('bl', 'VERIFY-BL-2099')).data
  check(JSON.stringify(await riWork()) === '[{"opened":3,"inspected":1}]', '오늘 작업량이 기록됨')
  check(!!(await staff.from('ri_work').insert({ day: TEST_DATE, bl: 'VERIFY-BL-2099' })).error, '작업량 직접 쓰기 거부')
  check(!(await staff.from('inspections').delete().eq('bl', 'VERIFY-BL-2099')).error, '직원 RI 진행 되돌리기')
  check((await riWork())?.length === 0, '모두 되돌리면 오늘 작업량도 사라짐')
  check((await callFn('notify', { kind: 'inspection', date: TEST_DATE, bl: 'VERIFY-BL-2099' }, staffSession?.access_token)).status === 403, '직원은 알림을 보낼 수 없음 → 403')

  // RI 작업표: 관리자만 하루치 교체, 직원은 읽기만
  const ri = [{ base_date: TEST_DATE, idx: 0, bl: 'VERIFY-BL-2099', item: '테스트' }]
  check(!(await admin.rpc('replace_ri', { base_date: TEST_DATE, rows: ri })).error, '관리자 RI 작업표 올리기')
  check(!!(await staff.rpc('replace_ri', { base_date: TEST_DATE, rows: [] })).error, '직원 RI 작업표 올리기 거부')
  check((await staff.from('ri_items').select('bl').eq('base_date', TEST_DATE)).data?.length === 1, '직원은 RI 작업표를 읽을 수 있음')

  // 7. 직원 세션으로 계정 비밀번호를 바꿔도 PIN 로그인은 그대로(비밀번호를 쓰지 않음)
  const sabotage = await staff.auth.updateUser({ password: crypto.randomUUID() })
  check((await callFn('staff-login', { id: STAFF_ID, pin: STAFF_PIN })).status === 200, `직원이 계정 비밀번호를 바꿔도(${sabotage.error ? '변경 거부됨' : '변경됨'}) PIN 로그인 유지`)
} finally {
  const clean = await replace(admin, [])
  check(!clean.error && (await countTest(admin)) === 0, `테스트 날짜(${TEST_DATE}) 정리`)
  await admin.from('vacations').delete().eq('date', TEST_DATE)
  check((await countVac()) === 0, `테스트 휴가(${TEST_DATE}) 정리`)
  await admin.from('container_status').delete().eq('bl', 'VERIFY-BL-2099')
  await admin.from('inspections').delete().eq('bl', 'VERIFY-BL-2099')
  await admin.rpc('replace_ri', { base_date: TEST_DATE, rows: [] })
  await staff.removeChannel(channel)
  await staff.removeChannel(vChannel)
  await staff.auth.signOut({ scope: 'local' })
  await admin.auth.signOut({ scope: 'local' })
}

console.log(failed ? `\n❌ ${failed}개 실패` : '\n✅ 모두 통과')
process.exit(failed ? 1 : 0)
