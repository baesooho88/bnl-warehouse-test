import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import type { State } from '../agent/plan'
import { loadState, saveState } from '../agent/state'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'agent-state-'))

test('없으면 빈 기록, 저장한 것은 그대로 읽는다', () => {
  const dir = tmp()
  expect(loadState(dir)).toEqual({ version: 1, folders: {}, down: {} })
  const s: State = { version: 1, folders: { RI: { files: { a: { mtime: 1.5, size: 2, status: 'settled' } }, applied: { date: '2026-12-21', mtime: 1.5 } } }, down: {} }
  saveState(dir, s)
  expect(loadState(dir)).toEqual(s)
  expect(fs.readdirSync(dir)).toEqual(['state.json'])
})

test.each(['{깨짐', '', 'null', '{"version":2,"folders":{},"down":{}}', '{"version":1}'])('깨진 기록(%s)은 첫 실행으로 보지 않는다', (text) => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'state.json'), text)
  expect(() => loadState(dir)).toThrow('기록 파일')
})
