import * as THREE from 'three'
import type { PartitionRuntime } from '../geometry/sidecars'
import { layerIsEffectivelyVisible, type Isolation } from '../store'
import type { LayerId, LayerViewState, ShellGeometry, ShellKey, ViewerGeometry } from '../types'
import { regionEntryDisplayColor } from './wallDisplayColors'

export const ANNOTATION_VISIBLE_FRACTION_THRESHOLD = 0.5
export const ANNOTATION_VISIBILITY_SAMPLE_COUNT = 15

export interface WallSurfaceAnnotation {
  key: string
  kind: 'shell' | 'region' | 'pending-wall'
  layerId: LayerId
  label: string
  detail?: string
  color: string
  position: [number, number, number]
  sampleFaceIndices: number[]
  regionId?: number
}

function faceCentroidWorld(mesh: THREE.Mesh, faceIndex: number, target: THREE.Vector3): THREE.Vector3 | null {
  const geometry = mesh.geometry
  const position = geometry.getAttribute('position')
  const corner = faceIndex * 3
  if (!position || corner + 2 >= (geometry.index?.count ?? position.count)) return null
  const a = geometry.index?.getX(corner) ?? corner
  const b = geometry.index?.getX(corner + 1) ?? corner + 1
  const c = geometry.index?.getX(corner + 2) ?? corner + 2
  target.set(
    (position.getX(a) + position.getX(b) + position.getX(c)) / 3,
    (position.getY(a) + position.getY(b) + position.getY(c)) / 3,
    (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3,
  )
  return target.applyMatrix4(mesh.matrixWorld)
}

export function annotationVisibleFraction(
  annotation: WallSurfaceAnnotation,
  camera: THREE.Camera,
  occluders: THREE.Mesh[],
  raycaster = new THREE.Raycaster(),
): number {
  if (annotation.sampleFaceIndices.length === 0) return 0
  const targetMesh = occluders.find(
    (mesh) => mesh.userData.annotationLayerId === annotation.layerId,
  )
  if (!targetMesh) return 0

  raycaster.firstHitOnly = true
  const sampleWorld = new THREE.Vector3()
  const projected = new THREE.Vector3()
  const screenPoint = new THREE.Vector2()
  let visibleSamples = 0
  annotation.sampleFaceIndices.forEach((faceIndex) => {
    if (!faceCentroidWorld(targetMesh, faceIndex, sampleWorld)) return
    projected.copy(sampleWorld).project(camera)
    if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) return
    screenPoint.set(projected.x, projected.y)
    raycaster.setFromCamera(screenPoint, camera)
    const hit = raycaster.intersectObjects(occluders, false)[0]
    if (hit?.object === targetMesh && hit.point.distanceTo(sampleWorld) <= 0.25) {
      visibleSamples += 1
    }
  })
  return visibleSamples / annotation.sampleFaceIndices.length
}

export function isAnnotationSurfaceVisible(
  annotation: WallSurfaceAnnotation,
  camera: THREE.Camera,
  occluders: THREE.Mesh[],
  raycaster?: THREE.Raycaster,
): boolean {
  return annotationVisibleFraction(annotation, camera, occluders, raycaster)
    > ANNOTATION_VISIBLE_FRACTION_THRESHOLD
}

function relativeLuminance(rgb: readonly number[]) {
  const linear = rgb.map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}

export function annotationTextColor(color: string): string {
  if (!/^#[\dA-Fa-f]{6}$/.test(color)) return color
  const source = [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16))
  const backgroundLuminance = relativeLuminance([18, 21, 26])
  for (let lift = 0; lift <= 0.6; lift += 0.02) {
    const candidate = source.map((channel) => Math.round(channel + (255 - channel) * lift))
    const contrast = (relativeLuminance(candidate) + 0.05) / (backgroundLuminance + 0.05)
    if (contrast >= 4.5) {
      return `#${candidate.map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`
    }
  }
  return '#FFFFFF'
}

const shellOrder: ShellKey[] = ['ivs', 'lvfw', 'rvfw']

function surfaceCenter(surface: ShellGeometry): [number, number, number] {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (let index = 0; index < surface.positions.length; index += 3) {
    minX = Math.min(minX, surface.positions[index])
    minY = Math.min(minY, surface.positions[index + 1])
    minZ = Math.min(minZ, surface.positions[index + 2])
    maxX = Math.max(maxX, surface.positions[index])
    maxY = Math.max(maxY, surface.positions[index + 1])
    maxZ = Math.max(maxZ, surface.positions[index + 2])
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2]
}

interface RegionCentroidAccumulator {
  id: number
  shell: ShellKey
  weighted: [number, number, number]
  unweighted: [number, number, number]
  area: number
  faces: number
  firstFaceIndex: number
}

interface RegionGeometryStats {
  shell: ShellKey
  position: [number, number, number]
  sampleFaceIndices: number[]
  area: number
  faces: number
}

function triangleArea(surface: ShellGeometry, faceIndex: number): number {
  const offset = faceIndex * 3
  const a = surface.faces[offset]
  const b = surface.faces[offset + 1]
  const c = surface.faces[offset + 2]
  const e1x = surface.positions[b * 3] - surface.positions[a * 3]
  const e1y = surface.positions[b * 3 + 1] - surface.positions[a * 3 + 1]
  const e1z = surface.positions[b * 3 + 2] - surface.positions[a * 3 + 2]
  const e2x = surface.positions[c * 3] - surface.positions[a * 3]
  const e2y = surface.positions[c * 3 + 1] - surface.positions[a * 3 + 1]
  const e2z = surface.positions[c * 3 + 2] - surface.positions[a * 3 + 2]
  return Math.hypot(
    e1y * e2z - e1z * e2y,
    e1z * e2x - e1x * e2z,
    e1x * e2y - e1y * e2x,
  ) / 2
}

function areaStratifiedFaceSamples(surface: ShellGeometry): number[] {
  const faceCount = surface.faces.length / 3
  if (faceCount === 0) return []
  let totalArea = 0
  for (let faceIndex = 0; faceIndex < faceCount; faceIndex += 1) {
    totalArea += triangleArea(surface, faceIndex)
  }
  if (totalArea <= 0) return [0]
  const samples: number[] = []
  let cumulativeArea = 0
  let targetIndex = 0
  for (let faceIndex = 0; faceIndex < faceCount && targetIndex < ANNOTATION_VISIBILITY_SAMPLE_COUNT; faceIndex += 1) {
    cumulativeArea += triangleArea(surface, faceIndex)
    while (targetIndex < ANNOTATION_VISIBILITY_SAMPLE_COUNT
      && cumulativeArea >= totalArea * (targetIndex + 0.5) / ANNOTATION_VISIBILITY_SAMPLE_COUNT) {
      samples.push(faceIndex)
      targetIndex += 1
    }
  }
  return samples
}

function regionGeometryStats(
  geometry: ViewerGeometry,
  partition: PartitionRuntime,
): ReadonlyMap<number, RegionGeometryStats> {
  const carrierKey = (shell: ShellKey, id: number) => `${shell}:${id}`
  const accumulators = new Map<string, RegionCentroidAccumulator>()
  shellOrder.forEach((shell) => {
    if (!partition.compiledScope.includes(shell)) return
    const surface = geometry.shells[shell]
    const regionIds = partition.faceRegionId[shell]
    const faceCount = Math.min(regionIds.length, surface.faces.length / 3)
    for (let faceIndex = 0; faceIndex < faceCount; faceIndex += 1) {
      const id = regionIds[faceIndex]
      const entry = partition.dictionaryById.get(id)
      if (!entry) continue
      const offset = faceIndex * 3
      const a = surface.faces[offset]
      const b = surface.faces[offset + 1]
      const c = surface.faces[offset + 2]
      const ax = surface.positions[a * 3]
      const ay = surface.positions[a * 3 + 1]
      const az = surface.positions[a * 3 + 2]
      const bx = surface.positions[b * 3]
      const by = surface.positions[b * 3 + 1]
      const bz = surface.positions[b * 3 + 2]
      const cx = surface.positions[c * 3]
      const cy = surface.positions[c * 3 + 1]
      const cz = surface.positions[c * 3 + 2]
      const centroid: [number, number, number] = [
        (ax + bx + cx) / 3,
        (ay + by + cy) / 3,
        (az + bz + cz) / 3,
      ]
      const e1x = bx - ax
      const e1y = by - ay
      const e1z = bz - az
      const e2x = cx - ax
      const e2y = cy - ay
      const e2z = cz - az
      const nx = e1y * e2z - e1z * e2y
      const ny = e1z * e2x - e1x * e2z
      const nz = e1x * e2y - e1y * e2x
      const area = Math.hypot(nx, ny, nz) / 2
      const key = carrierKey(shell, id)
      const accumulator = accumulators.get(key) ?? {
        id,
        shell,
        weighted: [0, 0, 0],
        unweighted: [0, 0, 0],
        area: 0,
        faces: 0,
        firstFaceIndex: faceIndex,
      }
      for (let axis = 0; axis < 3; axis += 1) {
        accumulator.weighted[axis] += centroid[axis] * area
        accumulator.unweighted[axis] += centroid[axis]
      }
      accumulator.area += area
      accumulator.faces += 1
      accumulators.set(key, accumulator)
    }
  })

  const sampleStates = new Map([...accumulators].map(([key, accumulator]) => [key, {
    cumulativeArea: 0,
    targetIndex: 0,
    sampleFaceIndices: [] as number[],
    totalArea: accumulator.area,
  }]))
  shellOrder.forEach((shell) => {
    if (!partition.compiledScope.includes(shell)) return
    const surface = geometry.shells[shell]
    const regionIds = partition.faceRegionId[shell]
    const faceCount = Math.min(regionIds.length, surface.faces.length / 3)
    for (let faceIndex = 0; faceIndex < faceCount; faceIndex += 1) {
      const id = regionIds[faceIndex]
      const entry = partition.dictionaryById.get(id)
      const state = sampleStates.get(carrierKey(shell, id))
      if (!entry || !state || state.totalArea <= 0
        || state.targetIndex >= ANNOTATION_VISIBILITY_SAMPLE_COUNT) continue
      state.cumulativeArea += triangleArea(surface, faceIndex)
      while (state.targetIndex < ANNOTATION_VISIBILITY_SAMPLE_COUNT
        && state.cumulativeArea >= state.totalArea * (state.targetIndex + 0.5) / ANNOTATION_VISIBILITY_SAMPLE_COUNT) {
        state.sampleFaceIndices.push(faceIndex)
        state.targetIndex += 1
      }
    }
  })

  const selected = new Map<number, RegionGeometryStats>()
  accumulators.forEach((accumulator, key) => {
    const candidate: RegionGeometryStats = {
      shell: accumulator.shell,
      position: (
        accumulator.area > 0
          ? accumulator.weighted.map((value) => value / accumulator.area)
          : accumulator.unweighted.map((value) => value / accumulator.faces)
      ) as [number, number, number],
      sampleFaceIndices: sampleStates.get(key)?.sampleFaceIndices.length
        ? sampleStates.get(key)!.sampleFaceIndices
        : [accumulator.firstFaceIndex],
      area: accumulator.area,
      faces: accumulator.faces,
    }
    const current = selected.get(accumulator.id)
    if (!current || candidate.area > current.area
      || (candidate.area === current.area && candidate.faces > current.faces)) {
      selected.set(accumulator.id, candidate)
    }
  })
  return selected
}

export function buildWallSurfaceAnnotations(
  geometry: ViewerGeometry,
  partition: PartitionRuntime | null,
  layers: Record<LayerId, LayerViewState>,
): WallSurfaceAnnotation[] {
  if (!partition) {
    return shellOrder.map((shell) => {
      const layerId = `shell:${shell}` as LayerId
      const layer = layers[layerId]
      return {
        key: layerId,
        kind: 'shell',
        layerId,
        label: layer.name,
        detail: `${layer.shortName} · source surface`,
        color: layer.color,
        position: surfaceCenter(geometry.shells[shell]),
        sampleFaceIndices: areaStratifiedFaceSamples(geometry.shells[shell]),
      }
    })
  }

  const regionStats = regionGeometryStats(geometry, partition)
  const annotations = partition.dictionary.flatMap((entry): WallSurfaceAnnotation[] => {
    const stats = regionStats.get(entry.id)
    if (!stats) return []
    return [{
      key: `region:${entry.id}`,
      kind: 'region',
      layerId: `shell:${stats.shell}`,
      label: entry.name,
      color: regionEntryDisplayColor(entry),
      position: stats.position,
      sampleFaceIndices: stats.sampleFaceIndices,
      regionId: entry.id,
    }]
  })
  shellOrder.forEach((shell) => {
    if (partition.compiledScope.includes(shell)) return
    const layerId = `shell:${shell}` as LayerId
    const layer = layers[layerId]
    annotations.push({
      key: `pending:${shell}`,
      kind: 'pending-wall',
      layerId,
      label: shell === 'rvfw' ? 'RV' : layer.shortName,
      detail: 'pending',
      color: layer.color,
      position: surfaceCenter(geometry.shells[shell]),
      sampleFaceIndices: areaStratifiedFaceSamples(geometry.shells[shell]),
    })
  })
  return annotations
}

export function shownSurfaceAnnotations(
  annotations: WallSurfaceAnnotation[],
  layers: Record<LayerId, LayerViewState>,
  isolation: Isolation | null,
  hiddenRegionIds: ReadonlySet<number>,
  regionsOnly = false,
): WallSurfaceAnnotation[] {
  return annotations.filter((annotation) => {
    if (regionsOnly && annotation.kind !== 'region') return false
    const layer = layers[annotation.layerId]
    if (!layer?.visible || !layerIsEffectivelyVisible(annotation.layerId, isolation)) return false
    return annotation.regionId === undefined
      ? isolation?.kind !== 'region'
      : !hiddenRegionIds.has(annotation.regionId)
        && (isolation?.kind !== 'region' || isolation.ids.has(annotation.regionId))
  })
}
