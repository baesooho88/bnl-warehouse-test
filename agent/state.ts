import fs from 'node:fs'
import path from 'node:path'
import type { State } from './plan'

/** 임시 파일에 쓴 뒤 이름을 바꾼다: 쓰다가 꺼져도 앞 내용이 남는다 */
export function writeWhole(file: string, text: string) {
  fs.writeFileSync(`${file}.tmp`, text)
  fs.renameSync(`${file}.tmp`, file)
}

/** 없으면 첫 실행. 깨졌으면 던진다 — 첫 실행으로 보면 그사이 새 파일을 조용히 놓친다. */
export function loadState(dir: string): State {
  const file = path.join(dir, 'state.json')
  if (!fs.existsSync(file)) return { version: 1, folders: {}, down: {} }
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8')) as State
    if (s.version !== 1 || typeof s.folders !== 'object' || typeof s.down !== 'object') throw new Error('모양이 다름')
    return s
  } catch (e) {
    throw new Error('기록 파일(state.json)을 읽지 못했어요', { cause: e })
  }
}

export const saveState = (dir: string, s: State) => writeWhole(path.join(dir, 'state.json'), JSON.stringify(s))
