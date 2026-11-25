import * as THREE from 'three'
import type { PartitionRuntime } from '../geometry/sidecars'
import type {
  RegionDictionaryEntry,
  RegionLevel,
  RegionWallGroup,
  ShellGeometry,
  ShellKey,
  ViewerGeometry,
} from '../types'
import {
  WALL_REGION_DICTIONARY_SLOT_COUNT,
  WALL_REGION_RESERVED_SLOTS,
  createWallRegionPaletteTexture,
  type WallPaletteEntry,
} from './wallPalette'
import { regionEntryDisplayColor, WALL_DISPLAY_COLORS } from './wallDisplayColors'
import { isIndependentOutflow } from './regionTable'

export type RegionFaceClassification = 'pending' | 'excluded' | 'orphan' | 'normal' | 'corrupt/unknown'

export interface RegionMetric {
  id: number
  faceCount: number
  sourceAreaMm2: number
}

export interface RegionIssueCounts {
  orphan: number
  unknown: number
  excluded: number
  pending: number
}

export interface RegionPickResolution {
  shell: ShellKey
  faceIndex: number
  id: number
  classification: RegionFaceClassification
  entry?: RegionDictionaryEntry
}

export function classifyRegionFace(
  partition: Pick<PartitionRuntime, 'compiledScope' | 'dictionaryById'>,
  shell: ShellKey,
  id: number,
): RegionFaceClassification {
  if (!partition.compiledScope.includes(shell)) return 'pending'
  if (id === 65535) return 'excluded'
  if (id === 0) return 'orphan'
  if (partition.dictionaryById.has(id)) return 'normal'
  return 'corrupt/unknown'
}

export function assignDictionarySlots(dictionary: readonly RegionDictionaryEntry[]): ReadonlyMap<number, number> {
  if (dictionary.length > WALL_REGION_DICTIONARY_SLOT_COUNT) {
    throw new Error(`Dictionary has ${dictionary.length} entries but only ${WALL_REGION_DICTIONARY_SLOT_COUNT} palette slots are available`)
  }
  const slots = new Map<number, number>()
  dictionary.forEach((entry, slot) => {
    if (slots.has(entry.id)) throw new Error(`Dictionary id ${entry.id} is duplicated`)
    slots.set(entry.id, slot)
  })
  return slots
}

export function slotForRegionFace(
  partition: Pick<PartitionRuntime, 'compiledScope' | 'dictionaryById'>,
  dictionarySlots: ReadonlyMap<number, number>,
  shell: ShellKey,
  id: number,
): number {
  const classification = classifyRegionFace(partition, shell, id)
  if (classification === 'pending') return WALL_REGION_RESERVED_SLOTS.pending
  if (classification === 'excluded') return WALL_REGION_RESERVED_SLOTS.excluded
  if (classification === 'orphan') return WALL_REGION_RESERVED_SLOTS.orphan
  if (classification === 'corrupt/unknown') return WALL_REGION_RESERVED_SLOTS.unknown
  const slot = dictionarySlots.get(id)
  if (slot === undefined) throw new Error(`Normal region id ${id} has no dictionary palette slot`)
  return slot
}

export function buildFaceRegionSlots(
  partition: Pick<PartitionRuntime, 'compiledScope' | 'dictionaryById'>,
  shell: ShellKey,
  faceRegionIds: ArrayLike<number>,
  dictionarySlots: ReadonlyMap<number, number>,
): Uint8Array {
  return Uint8Array.from(
    { length: faceRegionIds.length },
    (_, faceIndex) => slotForRegionFace(partition, dictionarySlots, shell, faceRegionIds[faceIndex]),
  )
}

export function regionIdsForLevel(
  dictionary: readonly RegionDictionaryEntry[],
  level: RegionLevel,
): Set<number> {
  return new Set(dictionary.filter((entry) => entry.level === level && !isIndependentOutflow(entry)).map((entry) => entry.id))
}

export function regionIdsForWall(
  dictionary: readonly RegionDictionaryEntry[],
  wallGroup: RegionWallGroup,
): Set<number> {
  return new Set(dictionary.filter((entry) => entry.wallGroup === wallGroup).map((entry) => entry.id))
}

export function resolveRegionPick(
  partition: Pick<PartitionRuntime, 'faceRegionId' | 'compiledScope' | 'dictionaryById'>,
  shell: ShellKey,
  faceIndex: number | null | undefined,
): RegionPickResolution | undefined {
  const ids = partition.faceRegionId[shell]
  if (typeof faceIndex !== 'number' || !Number.isSafeInteger(faceIndex)
    || faceIndex < 0 || faceIndex >= ids.length) return undefined
  const id = ids[faceIndex]
  const classification = classifyRegionFace(partition, shell, id)
  return {
    shell,
    faceIndex,
    id,
    classification,
    entry: classification === 'normal' ? partition.dictionaryById.get(id) : undefined,
  }
}

export function isPickableRegionClassification(classification: RegionFaceClassification): boolean {
  return classification === 'normal' || classification === 'orphan'
}

export function isRegionEffectivelyVisible(
  resolution: RegionPickResolution,
  isolation: ReadonlySet<number> | null,
  hiddenRegionIds: ReadonlySet<number>,
): boolean {
  if (!isPickableRegionClassification(resolution.classification)) return false
  if (hiddenRegionIds.has(resolution.id)) return false
  return isolation === null || isolation.has(resolution.id)
}

export function isPartitionFaceEffectivelyVisible(
  resolution: RegionPickResolution,
  isolation: ReadonlySet<number> | null,
  hiddenRegionIds: ReadonlySet<number>,
): boolean {
  if (resolution.classification === 'pending') return isolation === null
  return isRegionEffectivelyVisible(resolution, isolation, hiddenRegionIds)
}

function triangleArea(positions: ArrayLike<number>, a: number, b: number, c: number) {
  const ax = positions[a * 3]
  const ay = positions[a * 3 + 1]
  const az = positions[a * 3 + 2]
  const e1x = positions[b * 3] - ax
  const e1y = positions[b * 3 + 1] - ay
  const e1z = positions[b * 3 + 2] - az
  const e2x = positions[c * 3] - ax
  const e2y = positions[c * 3 + 1] - ay
  const e2z = positions[c * 3 + 2] - az
  const nx = e1y * e2z - e1z * e2y
  const ny = e1z * e2x - e1x * e2z
  const nz = e1x * e2y - e1y * e2x
  return Math.hypot(nx, ny, nz) / 2
}

export function sourceFaceAreaMm2(surface: ShellGeometry, faceIndex: number): number {
  if (!Number.isSafeInteger(faceIndex) || faceIndex < 0 || faceIndex >= surface.faces.length / 3) {
    throw new Error(`Face index ${faceIndex} is outside the source indexed geometry`)
  }
  const offset = faceIndex * 3
  return triangleArea(
    surface.positions,
    surface.faces[offset],
    surface.faces[offset + 1],
    surface.faces[offset + 2],
  )
}

export function computeRegionMetrics(
  geometry: ViewerGeometry,
  partition: Pick<PartitionRuntime, 'dictionary' | 'faceRegionId' | 'compiledScope' | 'dictionaryById'>,
): ReadonlyMap<number, RegionMetric> {
  const metrics = new Map(partition.dictionary.map((entry) => [entry.id, {
    id: entry.id,
    faceCount: 0,
    sourceAreaMm2: 0,
  }]))
  ;(['lvfw', 'ivs', 'rvfw'] as const).forEach((shell) => {
    const surface = geometry.shells[shell]
    partition.faceRegionId[shell].forEach((id, faceIndex) => {
      if (classifyRegionFace(partition, shell, id) !== 'normal') return
      const metric = metrics.get(id)
      if (!metric) return
      metric.faceCount += 1
      metric.sourceAreaMm2 += sourceFaceAreaMm2(surface, faceIndex)
    })
  })
  return metrics
}

export function computeRegionIssueCounts(
  partition: Pick<PartitionRuntime, 'faceRegionId' | 'compiledScope' | 'dictionaryById'>,
): RegionIssueCounts {
  const counts: RegionIssueCounts = { orphan: 0, unknown: 0, excluded: 0, pending: 0 }
  ;(['lvfw', 'ivs', 'rvfw'] as const).forEach((shell) => {
    partition.faceRegionId[shell].forEach((id) => {
      const classification = classifyRegionFace(partition, shell, id)
      if (classification === 'orphan') counts.orphan += 1
      else if (classification === 'corrupt/unknown') counts.unknown += 1
      else if (classification === 'excluded') counts.excluded += 1
      else if (classification === 'pending') counts.pending += 1
    })
  })
  return counts
}

export function firstRegionIssueFace(
  partition: Pick<PartitionRuntime, 'faceRegionId' | 'compiledScope' | 'dictionaryById'>,
  kind: 'orphan' | 'unknown',
): Pick<RegionPickResolution, 'shell' | 'faceIndex' | 'id'> | null {
  for (const shell of ['lvfw', 'ivs', 'rvfw'] as const) {
    const ids = partition.faceRegionId[shell]
    for (let faceIndex = 0; faceIndex < ids.length; faceIndex += 1) {
      const classification = classifyRegionFace(partition, shell, ids[faceIndex])
      if ((kind === 'orphan' && classification === 'orphan')
        || (kind === 'unknown' && classification === 'corrupt/unknown')) {
        return { shell, faceIndex, id: ids[faceIndex] }
      }
    }
  }
  return null
}

function paletteEntriesForReservedSlots(): WallPaletteEntry[] {
  return [
    { slot: WALL_REGION_RESERVED_SLOTS.orphan, color: '#FF2D9A' },
    { slot: WALL_REGION_RESERVED_SLOTS.excluded, color: '#64748B' },
    { slot: WALL_REGION_RESERVED_SLOTS.pending, color: WALL_DISPLAY_COLORS.rvfw },
    { slot: WALL_REGION_RESERVED_SLOTS.noData, color: '#1F2937', alpha: 0 },
    { slot: WALL_REGION_RESERVED_SLOTS.unknown, color: '#FF3B30' },
    { slot: WALL_REGION_RESERVED_SLOTS.selected, color: '#22D3EE' },
    { slot: WALL_REGION_RESERVED_SLOTS.hover, color: '#F8FAFC' },
  ]
}

export function createPartitionPaletteTexture(
  partition: Pick<PartitionRuntime, 'dictionary'>,
  dictionarySlots: ReadonlyMap<number, number>,
  options: {
    selectedRegionIds: ReadonlySet<number>
    xrayRegionIds?: ReadonlySet<number>
    hoveredRegionId: number | null
    isolation: ReadonlySet<number> | null
    hiddenRegionIds: ReadonlySet<number>
  },
): THREE.DataTexture {
  const selectedColor = '#22D3EE'
  const hoverColor = '#F8FAFC'
  const entries = partition.dictionary.map((entry) => {
    const slot = dictionarySlots.get(entry.id)
    if (slot === undefined) throw new Error(`Dictionary id ${entry.id} has no compact slot`)
    const visible = !options.hiddenRegionIds.has(entry.id)
      && (options.isolation === null || options.isolation.has(entry.id))
      && !options.xrayRegionIds?.has(entry.id)
    const color = options.hoveredRegionId === entry.id
      ? hoverColor
      : options.selectedRegionIds.has(entry.id)
        ? selectedColor
        : regionEntryDisplayColor(entry)
    return { slot, color, alpha: visible ? 1 : 0 }
  })
  const statusVisible = options.isolation === null
  const statusSlots = new Set<number>([
    WALL_REGION_RESERVED_SLOTS.pending,
    WALL_REGION_RESERVED_SLOTS.excluded,
    WALL_REGION_RESERVED_SLOTS.orphan,
    WALL_REGION_RESERVED_SLOTS.unknown,
  ])
  return createWallRegionPaletteTexture([
    ...entries,
    ...paletteEntriesForReservedSlots().map((entry) => (
      statusSlots.has(entry.slot)
        ? { ...entry, alpha: statusVisible ? (entry.alpha ?? 1) : 0 }
        : entry
    )),
  ])
}

export function createSelectedSurfacePalettes(
  partition: Pick<PartitionRuntime, 'dictionary'>,
  dictionarySlots: ReadonlyMap<number, number>,
  options: Parameters<typeof createPartitionPaletteTexture>[2],
  opaqueIds: ReadonlySet<number>,
) {
  const isolation = new Set([...opaqueIds].filter(id=>options.isolation===null||options.isolation.has(id)))
  return {
    background:createPartitionPaletteTexture(partition,dictionarySlots,{...options,hiddenRegionIds:new Set([...options.hiddenRegionIds,...opaqueIds])}),
    selected:createPartitionPaletteTexture(partition,dictionarySlots,{...options,isolation}),
  }
}
