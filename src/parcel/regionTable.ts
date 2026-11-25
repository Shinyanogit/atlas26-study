import type { RegionDictionaryEntry, RegionWallGroup } from '../types'
import { RV_SEGMENT_DICTIONARY, SEGMENT_DICTIONARY } from './segmentDictionary.generated'
import { STUDY_NAMING_REGISTRY } from '../study/namingRegistry.generated'

export interface RegionLevelRow {
  key: 'base' | 'mid' | 'apical' | 'true-apex' | 'outflow'
  label: string
  entries: RegionDictionaryEntry[]
}

const rowLabels: Record<RegionLevelRow['key'], string> = {
  base: 'Base',
  mid: 'Mid',
  apical: 'Apical',
  'true-apex': 'T',
  outflow: 'RVOT',
}

const rowKeys: RegionLevelRow['key'][] = ['base', 'mid', 'apical', 'true-apex', 'outflow']

const OUTFLOW_NAMES: ReadonlySet<string> = new Set(Object.values(STUDY_NAMING_REGISTRY).map((names) => names[214]))

const TRUE_APEX_NAMES: ReadonlySet<string> = new Set(Object.values(STUDY_NAMING_REGISTRY).map((names) => names[141]))

export function isIndependentOutflow(entry: RegionDictionaryEntry): boolean {
  return entry.id === 214 && entry.role === 'outflowEntry' && OUTFLOW_NAMES.has(entry.name)
}

export function regionLevelRows(
  dictionary: readonly RegionDictionaryEntry[],
  wallGroup: RegionWallGroup,
): RegionLevelRow[] {
  const entriesById = new Map(
    dictionary
      .filter((entry) => entry.wallGroup === wallGroup)
      .map((entry) => [entry.id, entry]),
  )
  const sourceDictionary = wallGroup === 'rv' ? RV_SEGMENT_DICTIONARY : SEGMENT_DICTIONARY
  const displayOrderById = new Map<number, number>(
    sourceDictionary.map((entry) => [entry.id, entry.displayOrder]),
  )
  return rowKeys
    .map((key) => {
      const entries = [...entriesById.values()]
        .filter((entry) => isIndependentOutflow(entry) ? key === 'outflow'
          : entry.role === 'trueApex' ? key === 'true-apex' : entry.level === key)
        .toSorted((left, right) => {
          const leftOrder = displayOrderById.get(left.id)
          const rightOrder = displayOrderById.get(right.id)
          if (leftOrder !== undefined && rightOrder !== undefined) return leftOrder - rightOrder
          if (leftOrder !== undefined) return -1
          if (rightOrder !== undefined) return 1
          return left.id - right.id
        })
      const named = entries.length === 1 && (key === 'outflow'
        || (key === 'true-apex' && TRUE_APEX_NAMES.has(entries[0].name)))
      return { key, label: named ? entries[0].name : rowLabels[key], entries }
    })
    .filter((row) => row.entries.length > 0)
}
