import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { listFolders, readFolders, readStable } from '../agent/folders'
import { FOLDERS, type FolderKey } from '../agent/rules'

const now = new Date(2026, 11, 21)
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-folders-'))
  const folders = Object.fromEntries(FOLDERS.map((k) => [k, path.join(root, k)])) as Record<FolderKey, string>
  for (const d of Object.values(folders)) fs.mkdirSync(d)
  return { root, folders }
}

test('받는 파일만, 하위 폴더는 빼고, 못 읽는 폴더는 null', async () => {
  const { folders } = setup()
  fs.writeFileSync(path.join(folders.재고, '12.18.xlsx'), 'abc')
  fs.writeFileSync(path.join(folders.재고, '12.18 Location.xlsx'), 'x')
  fs.mkdirSync(path.join(folders.재고, '12.17.xlsx'))
  fs.rmdirSync(folders.RI)
  const l = await listFolders(folders, now)
  expect(l.재고).toEqual([{ name: '12.18.xlsx', path: path.join(folders.재고, '12.18.xlsx'), size: 3, mtime: expect.any(Number) }])
  expect(l.RI).toBeNull()
  expect(l.북항).toEqual([])
})

test('LCL은 최근 두 해 폴더를 읽고(내년 폴더를 미리 만들어도 올해 파일을 놓치지 않게), 연도 폴더가 없으면 null', async () => {
  const { folders } = setup()
  expect((await listFolders(folders, now)).LCL).toBeNull()
  for (const y of [2025, 2026, 2027]) {
    fs.mkdirSync(path.join(folders.LCL, `자료(${y})`))
    fs.writeFileSync(path.join(folders.LCL, `자료(${y})`, `LCL 항공 보세운송현황(${y}.12.21).xlsx`), 'x')
  }
  expect((await listFolders(folders, now)).LCL?.map((f) => f.name)).toEqual(['LCL 항공 보세운송현황(2027.12.21).xlsx', 'LCL 항공 보세운송현황(2026.12.21).xlsx'])
})

test('목록을 만든 뒤 바뀐 파일은 읽지 않는다', async () => {
  const { folders } = setup()
  const p = path.join(folders.재고, '12.18.xlsx')
  fs.writeFileSync(p, 'abc')
  const [f] = (await listFolders(folders, now)).재고!
  expect(new Uint8Array((await readStable(f))!)).toEqual(new Uint8Array([97, 98, 99]))
  fs.writeFileSync(p, 'abcd')
  expect(await readStable(f)).toBeNull()
})

test('설정에 빠진 폴더가 있으면 이름을 알려 준다', () => {
  const { root, folders } = setup()
  const file = path.join(root, 'folders.json')
  fs.writeFileSync(file, '\ufeff' + JSON.stringify(folders)) // 메모장이 붙이는 BOM 허용
  expect(readFolders(root)).toEqual(folders)
  fs.writeFileSync(file, JSON.stringify({ ...folders, 배차: '' }))
  expect(() => readFolders(root)).toThrow('배차')
})
