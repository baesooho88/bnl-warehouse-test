import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 }) // git과 node를 여러 번 띄운다

// 이 파일도 검사를 받으므로 걸릴 값은 이어 붙여 만든다
const PHONE = ['010', '9876', '5432'].join('-')
const HOOK = path.resolve('.claude/hooks/check-private.mjs')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'private-'))
const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', ...a], { cwd: dir, stdio: 'pipe' })
const write = (f: string, text: string) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text) }
const run = (command = 'git add -A && git commit -m x') => spawnSync('node', [HOOK], { input: JSON.stringify({ cwd: dir, tool_input: { command } }), encoding: 'utf8' })

git('init', '-q')
write('a.txt', '처음\n')
write('.gitignore', 'source/\n')
git('add', '-A')
git('commit', '-qm', 'init')
beforeEach(() => { git('reset', '-q', '--hard'); git('clean', '-qfdx') })
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

test('가짜 값과 평범한 변경은 통과한다', () => {
  write('a.txt', '처음\n전화 010-0000-0000, 010-1234-5678, 메일 a@example.com\n')
  write('tests/fixtures/x.xlsx', 'x')
  write('source/원본.xlsx', PHONE) // git에서 제외된 파일은 올라가지 않는다
  expect(run().status).toBe(0)
})

test.each([
  ['전화번호', 'a.txt', PHONE],
  ['이메일', 'a.txt', ['someone', 'company.co.kr'].join('@')],
  ['비밀 키', 'a.txt', 'sb_' + 'secret_abcdefghijklmnop'],
  ['비밀 키', 'a.txt', `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"service_role"}').toString('base64url')}.sig`],
  ['전화번호', '새 파일.md', PHONE],
  ['올리면 안 되는 파일', '배차표.xlsx', 'x'],
  ['올리면 안 되는 파일', '.env', 'A=1'],
])('%s 막기: %s', (what, file, text) => {
  write(file, text)
  const r = run()
  expect(r.status).toBe(2)
  expect(r.stderr).toContain(what)
  expect(r.stderr).toContain(file)
  if (what !== '올리면 안 되는 파일') expect(r.stderr).not.toContain(text)
})

test('스테이지한 뒤 작업 폴더에서만 지운 값도 막는다', () => {
  write('a.txt', PHONE)
  git('add', '-A')
  write('a.txt', '처음\n')
  expect(run('git commit -m x').status).toBe(2)
})

test('강제 add와 커밋 메시지의 전화번호를 막고, 커밋이 아니면 검사하지 않는다', () => {
  expect(run('git add -f source/a.xlsx && git commit -m x').status).toBe(2)
  expect(run(`git commit -m "${PHONE}"`).status).toBe(2)
  write('a.txt', PHONE)
  expect(run('git status').status).toBe(0)
})

test('검사를 못 하면 막는다', () => {
  expect(spawnSync('node', [HOOK], { input: '깨진 입력' }).status).toBe(2)
})
