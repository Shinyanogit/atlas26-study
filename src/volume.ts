import * as THREE from 'three'
import { unprojectFromPlane, worldToVoxel, type CutPlane } from './cut/plane'
import { screenToSectionPoint, type SectionViewFit } from './cut/sectionView'

export interface VolumeWindow {
  level: number
  width: number
  low: number
  high: number
}

export interface VolumeModel {
  dimensions: readonly [number, number, number]
  spacingMm: readonly [number, number, number]
  voxelToRas: THREE.Matrix4
  voxels: Uint16Array | Int16Array | Int32Array
  suggestedWindow: VolumeWindow
}

interface VolumeMetadataV1 {
  schemaVersion: 1
  kind: 'grayscale-volume'
  dataEntry: 'viewer/volume.raw'
  dataType: 'uint16' | 'int16' | 'int32'
  byteOrder: 'little-endian'
  bytesPerVoxel: 2 | 4
  dimensions: [number, number, number]
  axisOrder: ['i', 'j', 'k']
  axisMeaning: ['row', 'column', 'slice']
  storageOrder: 'i-fastest_then-j_then-k'
  coordinateSystem: 'RAS_mm'
  voxelIndexConvention: 'zero-based_voxel-centers'
  spacingMm: [number, number, number]
  voxelToRasAffineRowMajor: [
    number, number, number, number,
    number, number, number, number,
    number, number, number, number,
    number, number, number, number,
  ]
  matrixElementOrder: 'row-major'
  placementAffineSource: string
  voxelArrayTransform: 'none'
  suggestedWindow: {
    level: number
    width: number
    low: number
    high: number
  }
}

function finiteNumber(value: unknown, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be finite.`)
  }
}

function exactArray(value: unknown, expected: readonly unknown[], label: string) {
  if (!Array.isArray(value) || value.length !== expected.length
    || value.some((item, index) => item !== expected[index])) {
    throw new Error(`${label} does not match the volume sidecar contract.`)
  }
}

function parseMetadata(value: unknown): VolumeMetadataV1 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('viewer/volume.json must contain an object.')
  }
  const candidate = value as Record<string, unknown>
  const exactFields = {
    schemaVersion: 1,
    kind: 'grayscale-volume',
    dataEntry: 'viewer/volume.raw',
    byteOrder: 'little-endian',
    storageOrder: 'i-fastest_then-j_then-k',
    coordinateSystem: 'RAS_mm',
    voxelIndexConvention: 'zero-based_voxel-centers',
    matrixElementOrder: 'row-major',
    voxelArrayTransform: 'none',
  } as const
  Object.entries(exactFields).forEach(([key, expected]) => {
    if (candidate[key] !== expected) {
      throw new Error(`viewer/volume.json ${key} is unsupported.`)
    }
  })
  const dataType = candidate.dataType
  const expectedBytes = dataType === 'int32' ? 4
    : dataType === 'uint16' || dataType === 'int16' ? 2
      : null
  if (expectedBytes === null) {
    throw new Error('viewer/volume.json dataType is unsupported.')
  }
  if (candidate.bytesPerVoxel !== expectedBytes) {
    throw new Error('viewer/volume.json bytesPerVoxel is unsupported.')
  }
  exactArray(candidate.axisOrder, ['i', 'j', 'k'], 'axisOrder')
  exactArray(candidate.axisMeaning, ['row', 'column', 'slice'], 'axisMeaning')

  const dimensions = candidate.dimensions
  if (!Array.isArray(dimensions) || dimensions.length !== 3
    || dimensions.some((item) => !Number.isSafeInteger(item) || (item as number) <= 0)) {
    throw new Error('Volume dimensions must be three positive safe integers.')
  }
  const spacingMm = candidate.spacingMm
  if (!Array.isArray(spacingMm) || spacingMm.length !== 3) {
    throw new Error('Volume spacingMm must contain three values.')
  }
  spacingMm.forEach((value, index) => {
    finiteNumber(value, `spacingMm[${index}]`)
    if (value <= 0) throw new Error(`spacingMm[${index}] must be positive.`)
  })
  const affine = candidate.voxelToRasAffineRowMajor
  if (!Array.isArray(affine) || affine.length !== 16) {
    throw new Error('voxelToRasAffineRowMajor must contain 16 values.')
  }
  affine.forEach((item, index) => finiteNumber(item, `voxelToRasAffineRowMajor[${index}]`))
  const suggestedWindow = candidate.suggestedWindow
  if (!suggestedWindow || typeof suggestedWindow !== 'object' || Array.isArray(suggestedWindow)) {
    throw new Error('suggestedWindow must be an object.')
  }
  const windowCandidate = suggestedWindow as Record<string, unknown>
  const level = windowCandidate.level
  const width = windowCandidate.width
  const low = windowCandidate.low
  const high = windowCandidate.high
  finiteNumber(level, 'suggestedWindow.level')
  finiteNumber(width, 'suggestedWindow.width')
  finiteNumber(low, 'suggestedWindow.low')
  finiteNumber(high, 'suggestedWindow.high')
  if (width <= 0 || high < low) {
    throw new Error('suggestedWindow width/bounds are invalid.')
  }
  if (typeof candidate.placementAffineSource !== 'string'
    || candidate.placementAffineSource.trim().length === 0) {
    throw new Error('placementAffineSource must be a non-empty string.')
  }

  return candidate as unknown as VolumeMetadataV1
}

export function parseVolumeSidecar(metadataValue: unknown, rawBytes: Uint8Array): VolumeModel {
  const metadata = parseMetadata(metadataValue)
  const [ni, nj, nk] = metadata.dimensions
  const voxelCount = ni * nj * nk
  if (!Number.isSafeInteger(voxelCount) || voxelCount > 0x7fffffff) {
    throw new Error('Volume dimensions exceed this reader\'s voxel budget.')
  }
  if (rawBytes.byteLength !== voxelCount * metadata.bytesPerVoxel) {
    throw new Error('viewer/volume.raw byte length does not match dimensions.')
  }

  const dataView = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength)
  let voxels: Uint16Array | Int16Array | Int32Array
  if (metadata.dataType === 'uint16') {
    voxels = new Uint16Array(voxelCount)
    for (let offset = 0; offset < voxelCount; offset += 1) {
      voxels[offset] = dataView.getUint16(offset * 2, true)
    }
  } else if (metadata.dataType === 'int16') {
    voxels = new Int16Array(voxelCount)
    for (let offset = 0; offset < voxelCount; offset += 1) {
      voxels[offset] = dataView.getInt16(offset * 2, true)
    }
  } else {
    voxels = new Int32Array(voxelCount)
    for (let offset = 0; offset < voxelCount; offset += 1) {
      voxels[offset] = dataView.getInt32(offset * 4, true)
    }
  }

  const a = metadata.voxelToRasAffineRowMajor

  const voxelToRas = new THREE.Matrix4().set(
    a[0], a[1], a[2], a[3],
    a[4], a[5], a[6], a[7],
    a[8], a[9], a[10], a[11],
    a[12], a[13], a[14], a[15],
  )

  worldToVoxel(voxelToRas, new THREE.Vector3())
  const elements = voxelToRas.elements
  const columnLengths = [
    Math.hypot(elements[0], elements[1], elements[2]),
    Math.hypot(elements[4], elements[5], elements[6]),
    Math.hypot(elements[8], elements[9], elements[10]),
  ]
  columnLengths.forEach((length, index) => {
    const expected = metadata.spacingMm[index]
    if (Math.abs(length - expected) > Math.max(1e-9, expected * 1e-9)) {
      throw new Error(`spacingMm[${index}] does not match affine column length.`)
    }
  })

  return {
    dimensions: metadata.dimensions,
    spacingMm: metadata.spacingMm,
    voxelToRas,
    voxels,
    suggestedWindow: {
      level: metadata.suggestedWindow.level,
      width: metadata.suggestedWindow.width,
      low: metadata.suggestedWindow.low,
      high: metadata.suggestedWindow.high,
    },
  }
}

export function voxelOffset(
  dimensions: readonly [number, number, number],
  i: number,
  j: number,
  k: number,
) {
  const [ni, nj] = dimensions
  return i + ni * (j + nj * k)
}

export function voxelCenterIndexToTextureAddress(index: number, size: number) {
  if (!Number.isFinite(index) || !Number.isSafeInteger(size) || size <= 0) {
    throw new Error('Texture address requires a finite index and positive integer size.')
  }
  return (index + 0.5) / size
}

export function worldToTextureAddress(volume: VolumeModel, worldPoint: THREE.Vector3) {
  const q = worldToVoxel(volume.voxelToRas, worldPoint)
  const [ni, nj, nk] = volume.dimensions
  return new THREE.Vector3(
    voxelCenterIndexToTextureAddress(q.x, ni),
    voxelCenterIndexToTextureAddress(q.y, nj),
    voxelCenterIndexToTextureAddress(q.z, nk),
  )
}

function clampVoxelIndex(value: number, size: number) {
  return Math.max(0, Math.min(size - 1, value))
}

function mix(a: number, b: number, fraction: number) {
  return a + (b - a) * fraction
}

function sampleTextureAddress(volume: VolumeModel, tx: number, ty: number, tz: number) {
  const [ni, nj, nk] = volume.dimensions
  const qi = tx * ni - 0.5
  const qj = ty * nj - 0.5
  const qk = tz * nk - 0.5
  if (qi < -0.5 || qi > ni - 0.5
    || qj < -0.5 || qj > nj - 0.5
    || qk < -0.5 || qk > nk - 0.5) return null

  const i0 = Math.floor(qi)
  const j0 = Math.floor(qj)
  const k0 = Math.floor(qk)
  const fi = qi - i0
  const fj = qj - j0
  const fk = qk - k0
  const ia = clampVoxelIndex(i0, ni)
  const ib = clampVoxelIndex(i0 + 1, ni)
  const ja = clampVoxelIndex(j0, nj)
  const jb = clampVoxelIndex(j0 + 1, nj)
  const ka = clampVoxelIndex(k0, nk)
  const kb = clampVoxelIndex(k0 + 1, nk)
  const offset000 = voxelOffset(volume.dimensions, ia, ja, ka)
  const offset100 = voxelOffset(volume.dimensions, ib, ja, ka)
  const offset010 = voxelOffset(volume.dimensions, ia, jb, ka)
  const offset110 = voxelOffset(volume.dimensions, ib, jb, ka)
  const offset001 = voxelOffset(volume.dimensions, ia, ja, kb)
  const offset101 = voxelOffset(volume.dimensions, ib, ja, kb)
  const offset011 = voxelOffset(volume.dimensions, ia, jb, kb)
  const offset111 = voxelOffset(volume.dimensions, ib, jb, kb)
  const c00 = mix(volume.voxels[offset000], volume.voxels[offset100], fi)
  const c10 = mix(volume.voxels[offset010], volume.voxels[offset110], fi)
  const c01 = mix(volume.voxels[offset001], volume.voxels[offset101], fi)
  const c11 = mix(volume.voxels[offset011], volume.voxels[offset111], fi)
  return mix(mix(c00, c10, fj), mix(c01, c11, fj), fk)
}

export function sampleVolumeAtWorld(volume: VolumeModel, worldPoint: THREE.Vector3) {
  const address = worldToTextureAddress(volume, worldPoint)
  return sampleTextureAddress(volume, address.x, address.y, address.z)
}

export function windowRawValue(value: number, window: Pick<VolumeWindow, 'level' | 'width'>) {
  finiteNumber(value, 'Volume sample')
  finiteNumber(window.level, 'Window level')
  finiteNumber(window.width, 'Window width')
  if (window.width <= 0) throw new Error('Window width must be positive.')
  return THREE.MathUtils.clamp(
    (value - (window.level - window.width / 2)) / window.width,
    0,
    1,
  )
}

export function rasterizeVolumeSection(
  volume: VolumeModel,
  plane: CutPlane,
  fit: SectionViewFit,
  outputWidth: number,
  outputHeight: number,
  window: Pick<VolumeWindow, 'level' | 'width'>,
) {
  if (!Number.isSafeInteger(outputWidth) || outputWidth <= 0
    || !Number.isSafeInteger(outputHeight) || outputHeight <= 0) {
    throw new Error('Raster dimensions must be positive integers.')
  }

  const sectionAt = (x: number, y: number) => screenToSectionPoint({
    x: (x + 0.5) * fit.width / outputWidth,
    y: (y + 0.5) * fit.height / outputHeight,
  }, fit)
  const voxelAt = (x: number, y: number) => worldToVoxel(
    volume.voxelToRas,
    unprojectFromPlane(plane, sectionAt(x, y)),
  )
  const q00 = voxelAt(0, 0)
  const dx = voxelAt(1, 0).sub(q00)
  const dy = voxelAt(0, 1).sub(q00)
  const [ni, nj, nk] = volume.dimensions
  const rgba = new Uint8ClampedArray(outputWidth * outputHeight * 4)

  for (let y = 0; y < outputHeight; y += 1) {
    let qi = q00.x + dy.x * y
    let qj = q00.y + dy.y * y
    let qk = q00.z + dy.z * y
    for (let x = 0; x < outputWidth; x += 1) {

      const value = sampleTextureAddress(
        volume,
        voxelCenterIndexToTextureAddress(qi, ni),
        voxelCenterIndexToTextureAddress(qj, nj),
        voxelCenterIndexToTextureAddress(qk, nk),
      )
      const offset = 4 * (x + outputWidth * y)
      if (value !== null) {
        const gray = Math.round(windowRawValue(value, window) * 255)
        rgba[offset] = gray
        rgba[offset + 1] = gray
        rgba[offset + 2] = gray
        rgba[offset + 3] = 255
      }
      qi += dx.x
      qj += dx.y
      qk += dx.z
    }
  }
  return rgba
}
