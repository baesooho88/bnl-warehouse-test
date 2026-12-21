// origin/main의 GitHub Pages 배포가 끝나기를 기다렸다가, 실제 주소의 파일이 새것인지 확인한다.
import { execFileSync } from 'node:child_process'

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim()
const fail = (m) => { console.log(`❌ ${m}`); process.exit(1) }

git('fetch', '-q', 'origin')
const sha = git('rev-parse', 'origin/main')
const [, owner, repo] = /github\.com[/:]([^/]+)\/(.+?)(\.git)?$/.exec(git('remote', 'get-url', 'origin'))
const ahead = git('rev-list', '--count', 'origin/main..main')
console.log(`origin/main ${git('log', '-1', '--format=%h %s', sha)}`)
if (ahead !== '0') console.log(`⚠️ 아직 push하지 않은 main 커밋 ${ahead}개`)

let run
for (const end = Date.now() + 50_000; ;) {
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/runs?head_sha=${sha}&per_page=20`)
  if (!res.ok) fail(`GitHub 조회 실패 ${res.status}`)
  run = (await res.json()).workflow_runs.find((r) => r.name === 'Deploy to GitHub Pages')
  if (run?.status === 'completed') break
  if (Date.now() > end) fail(run ? `아직 배포 중(${run.status}), 다시 실행하세요: ${run.html_url}` : '이 커밋의 배포 작업이 없음')
  await new Promise((r) => setTimeout(r, 10_000))
}
if (run.conclusion !== 'success') fail(`배포 작업 ${run.conclusion}: ${run.html_url}`)
console.log('✅ GitHub 배포 작업 성공')

// 원격 주소가 옛 저장소 이름이어도 GitHub가 알려 주는 지금 이름을 쓴다
const base = `https://${owner}.github.io/${run.repository.name}/`
const get = async (p) => {
  const res = await fetch(`${base}${p}${p.includes('?') ? '' : `?x=${Date.now()}`}`)
  if (!res.ok) fail(`${p || 'index.html'} 응답 ${res.status}`)
  return res
}
const page = await get('')
const built = new Date(page.headers.get('last-modified'))
const assets = [...new Set((await page.text()).match(/assets\/[^"]+\.(?:js|css)/g))]
if (!assets.length) fail('첫 화면에 앱 파일이 없음')
const sw = await (await get('sw.js')).text()
await Promise.all(assets.map(get))
const missing = assets.filter((a) => !sw.includes(a))
if (missing.length) fail(`설치된 앱용 파일(sw.js)이 첫 화면과 다름: ${missing}`)
// 예전 배포가 캐시에서 나오는지: 첫 화면은 이 배포 작업이 시작된 뒤에 만들어졌어야 한다
if (built < new Date(run.run_started_at)) fail(`실제 주소가 아직 예전 화면(${built.toLocaleString('ko-KR')}). 10분쯤 뒤 다시 확인`)
console.log(`✅ 실제 주소가 새 파일을 내보냄: ${base} (${assets.join(', ')})`)
