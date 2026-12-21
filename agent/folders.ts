import fs from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type { FileInfo, Listing } from './plan'
import { fileDate, FOLDERS, latestYearDirs, type FolderKey } from './rules'

export type Folders = Record<FolderKey, string>

export function readFolders(dir: string): Folders {
  const all = JSON.parse(fs.readFileSync(path.join(dir, 'folders.json'), 'utf8').replace(/^\ufeff/, '')) as Partial<Folders>
  const missing = FOLDERS.filter((k) => !all[k])
  if (missing.length) throw new Error(`folders.json에 경로가 없어요: ${missing.join(', ')}`)
  return all as Folders
}

async function listOne(key: FolderKey, folder: string, now: Date): Promise<FileInfo[]> {
  let dirs = [folder]
  if (key === 'LCL') { // 해마다 새 폴더를 만든다: '…(2026)'
    const years = latestYearDirs((await readdir(folder, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name))
    if (!years.length) throw new Error('연도 폴더가 없음')
    dirs = years.map((y) => path.join(folder, y))
  }
  const lists = await Promise.all(dirs.map(async (dir) => {
    const names = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile() && fileDate(key, e.name, now)).map((e) => e.name)
    return Promise.all(names.map(async (name) => {
      const p = path.join(dir, name)
      const s = await stat(p)
      return { name, path: p, mtime: s.mtimeMs, size: s.size }
    }))
  }))
  return lists.flat()
}

/** 하나라도 읽지 못한 폴더는 통째로 null: 일부만 보고 '지워졌다'고 여기지 않게 */
export async function listFolders(folders: Folders, now: Date): Promise<Listing> {
  const entries = await Promise.all(FOLDERS.map(async (k) => [k, await listOne(k, folders[k], now).catch(() => null)] as const))
  return Object.fromEntries(entries) as Listing
}

/** 목록을 만든 뒤나 읽는 사이에 바뀌었으면 null */
export async function readStable(f: FileInfo): Promise<ArrayBuffer | null> {
  const data = await readFile(f.path)
  const s = await stat(f.path)
  if (s.mtimeMs !== f.mtime || s.size !== f.size || data.length !== f.size) return null
  return new Uint8Array(data).buffer
}
