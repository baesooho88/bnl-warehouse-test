import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../storage/cloud/supabase'
import { fetchProgress, onProgressChange } from './inspections'
import type { ProgressMap } from './progress'

/** B/L별 RI 진행. 서버에서 읽고 바뀌면 실시간으로 다시 읽는다. 오프라인·실패면 마지막에 읽은 것(처음이면 빈 표). */
export function useInspections() {
  const [progress, setProgress] = useState<ProgressMap>(new Map())
  const reload = useCallback(() => fetchProgress(supabase).then(setProgress).catch(() => {}), [])
  useEffect(() => { void reload() }, [reload])
  useEffect(() => onProgressChange(supabase, () => void reload()), [reload])
  return { progress, reload }
}
