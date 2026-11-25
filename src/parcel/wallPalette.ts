import * as THREE from 'three'
import { WALL_DISPLAY_COLORS } from './wallDisplayColors'

export const WALL_REGION_PALETTE_WIDTH = 64
export const WALL_REGION_DICTIONARY_SLOT_COUNT = 57
export const WALL_REGION_RESERVED_SLOTS = {
  orphan: 57,
  excluded: 58,
  pending: 59,
  noData: 60,
  unknown: 61,
  selected: 62,
  hover: 63,
} as const

export interface WallPaletteEntry {
  slot: number
  color: THREE.ColorRepresentation
  alpha?: number
}

const reservedPaletteEntries: WallPaletteEntry[] = [
  { slot: WALL_REGION_RESERVED_SLOTS.orphan, color: '#FF2D9A' },
  { slot: WALL_REGION_RESERVED_SLOTS.excluded, color: '#64748B' },
  { slot: WALL_REGION_RESERVED_SLOTS.pending, color: WALL_DISPLAY_COLORS.rvfw },
  { slot: WALL_REGION_RESERVED_SLOTS.noData, color: '#1F2937' },
  { slot: WALL_REGION_RESERVED_SLOTS.unknown, color: '#FF3B30' },
  { slot: WALL_REGION_RESERVED_SLOTS.selected, color: '#22D3EE' },
  { slot: WALL_REGION_RESERVED_SLOTS.hover, color: '#FFFFFF' },
]

export function createWallRegionPaletteTexture(entries: readonly WallPaletteEntry[]): THREE.DataTexture {
  const rgba = new Uint8Array(WALL_REGION_PALETTE_WIDTH * 4)
  const occupied = new Set<number>()

  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.slot) || entry.slot < 0 || entry.slot >= WALL_REGION_PALETTE_WIDTH) {
      throw new Error(`Palette slot ${entry.slot} is outside the 64-entry RGBA8 palette`)
    }
    if (occupied.has(entry.slot)) throw new Error(`Palette slot ${entry.slot} is assigned more than once`)
    const alpha = entry.alpha ?? 1
    if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
      throw new Error(`Palette alpha ${alpha} must be in [0, 1]`)
    }

    occupied.add(entry.slot)
    const hex = new THREE.Color(entry.color).getHex(THREE.SRGBColorSpace)
    const offset = entry.slot * 4
    rgba[offset] = (hex >> 16) & 0xff
    rgba[offset + 1] = (hex >> 8) & 0xff
    rgba[offset + 2] = hex & 0xff
    rgba[offset + 3] = Math.round(alpha * 255)
  }

  const texture = new THREE.DataTexture(
    rgba,
    WALL_REGION_PALETTE_WIDTH,
    1,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  )
  texture.name = 'wall-region-palette-rgba8'
  texture.internalFormat = 'RGBA8'

  texture.colorSpace = THREE.NoColorSpace
  texture.magFilter = THREE.NearestFilter
  texture.minFilter = THREE.NearestFilter
  texture.generateMipmaps = false
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return texture
}

export function createSyntheticWallRegionPaletteTexture(): THREE.DataTexture {
  return createWallRegionPaletteTexture([
    { slot: 0, color: '#F43F5E' },
    { slot: 1, color: '#22D3EE' },
    { slot: 2, color: '#A3E635' },
    { slot: 3, color: '#F59E0B' },
    ...reservedPaletteEntries,
  ])
}
