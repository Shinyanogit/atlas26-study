import type { RegionDictionaryEntry, ShellKey } from '../types'
import {
  ACTIVE_SEGMENT_DISPLAY_PALETTE,
  ACTIVE_RV_SEGMENT_DISPLAY_PALETTE,
  RV_SEGMENT_DICTIONARY,
  SEGMENT_DICTIONARY,
} from './segmentDictionary.generated'

export const WALL_DISPLAY_COLORS: Record<ShellKey, string> = {
  lvfw: '#EF4444',
  ivs: '#10B981',
  rvfw: '#A855F7',
}

type SegmentPalette = keyof (typeof SEGMENT_DICTIONARY)[number]['displayColors']

function regionPalette(wallGroup: 'lv' | 'septum', palette: SegmentPalette): Record<string, string> {
  return Object.fromEntries(
    SEGMENT_DICTIONARY
      .filter((entry) => entry.wallGroup === wallGroup)
      .map((entry) => [entry.name, entry.displayColors[palette]]),
  )
}

export const LV_REGION_DISPLAY_COLORS = regionPalette('lv', ACTIVE_SEGMENT_DISPLAY_PALETTE)

export const SEPTUM_PALETTE_CANDIDATES = {
  hueLightness: regionPalette('septum', 'hueLightness'),
  balancedGreen: regionPalette('septum', 'balancedGreen'),
  saturationLed: regionPalette('septum', 'saturationLed'),
}

export const ACTIVE_SEPTUM_PALETTE: keyof typeof SEPTUM_PALETTE_CANDIDATES = ACTIVE_SEGMENT_DISPLAY_PALETTE
export const SEPTUM_REGION_DISPLAY_COLORS = SEPTUM_PALETTE_CANDIDATES[ACTIVE_SEPTUM_PALETTE]

export const RV_REGION_DISPLAY_COLORS = Object.fromEntries(
  RV_SEGMENT_DICTIONARY.map((entry) => [
    entry.name,
    entry.displayColors[ACTIVE_RV_SEGMENT_DISPLAY_PALETTE],
  ]),
)

export const INTERIM_RV_REGION_DISPLAY_COLORS = {
  bR: '#E9C7FF',
  mR: '#B26BFF',
  aR: '#5B21B6',
  RVOT: '#F4A3E8',
} as const

export const REGION_DISPLAY_COLORS = {
  ...LV_REGION_DISPLAY_COLORS,
  ...SEPTUM_REGION_DISPLAY_COLORS,
  ...RV_REGION_DISPLAY_COLORS,
  ...INTERIM_RV_REGION_DISPLAY_COLORS,
} as const

export function regionDisplayColor(regionName: string): string {
  const color = (REGION_DISPLAY_COLORS as Record<string, string>)[regionName]
  if (!color) throw new Error(`No viewer display color is assigned to region ${regionName}`)
  return color
}

export function regionEntryDisplayColor(entry: RegionDictionaryEntry): string {
  const lv = SEGMENT_DICTIONARY.find((candidate) => candidate.id === entry.id
    && candidate.wallGroup === entry.wallGroup)
  if (lv) return lv.displayColors[ACTIVE_SEGMENT_DISPLAY_PALETTE]
  const rv = RV_SEGMENT_DICTIONARY.find((candidate) => candidate.id === entry.id
    && candidate.wallGroup === entry.wallGroup)
  if (rv) return rv.displayColors[ACTIVE_RV_SEGMENT_DISPLAY_PALETTE]
  return (REGION_DISPLAY_COLORS as Record<string, string>)[entry.name] ?? entry.color
}
