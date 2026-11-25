import * as THREE from 'three'
import { computeBoundsTree } from 'three-mesh-bvh'
import type { ShellGeometry } from '../types'

export const REGION_SLOT_ATTRIBUTE = 'regionSlot'

export interface WallPartitionCarrier {
  faceRegionIds?: ArrayLike<number>
  regionSlotById?: ReadonlyMap<number, number>
  faceRegionSlots?: ArrayLike<number>
}

export const SYNTHETIC_REGION_SLOT_BY_ID: ReadonlyMap<number, number> = new Map([
  [0, 0],
  [1, 1],
  [2, 2],
  [3, 3],
])

export function buildSyntheticFaceRegionIds(faceCount: number): Uint16Array {
  if (!Number.isSafeInteger(faceCount) || faceCount < 0) {
    throw new Error('Face count must be a non-negative safe integer')
  }
  return Uint16Array.from({ length: faceCount }, (_, faceIndex) => faceIndex % 4)
}

export function regionIdForFaceIndex(
  faceRegionIds: ArrayLike<number>,
  faceIndex: number | null | undefined,
): number | undefined {
  if (typeof faceIndex !== 'number' || !Number.isSafeInteger(faceIndex) || faceIndex < 0 || faceIndex >= faceRegionIds.length) {
    return undefined
  }
  return faceRegionIds[faceIndex]
}

export function smoothPositions(shell: ShellGeometry): Float32Array {
  const source = Float32Array.from(shell.positions)
  const current = Float32Array.from(source)
  const vertexCount = source.length / 3
  const adjacency = Array.from({ length: vertexCount }, () => new Set<number>())
  const vertexFaces = Array.from({ length: vertexCount }, () => [] as number[])
  const edgeCounts = new Map<number, number>()

  const addEdge = (a: number, b: number) => {
    adjacency[a].add(b)
    adjacency[b].add(a)
    const low = Math.min(a, b)
    const high = Math.max(a, b)
    const key = low * vertexCount + high
    edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1)
  }

  for (let index = 0; index < shell.faces.length; index += 3) {
    const a = shell.faces[index]
    const b = shell.faces[index + 1]
    const c = shell.faces[index + 2]
    addEdge(a, b)
    addEdge(b, c)
    addEdge(c, a)
    vertexFaces[a].push(index)
    vertexFaces[b].push(index)
    vertexFaces[c].push(index)
  }

  const boundary = new Set<number>()
  edgeCounts.forEach((count, key) => {
    if (count === 2) return
    const low = Math.floor(key / vertexCount)
    const high = key - low * vertexCount
    boundary.add(low)
    boundary.add(high)
  })

  const AREA_EPS = 1e-7
  const sourceNormals = new Float32Array(shell.faces.length)
  const sourceArea = new Float32Array(shell.faces.length / 3)
  const tmp: [number, number, number] = [0, 0, 0]
  const faceNormal = (pos: Float32Array, a: number, b: number, c: number) => {
    const e1x = pos[b * 3] - pos[a * 3]
    const e1y = pos[b * 3 + 1] - pos[a * 3 + 1]
    const e1z = pos[b * 3 + 2] - pos[a * 3 + 2]
    const e2x = pos[c * 3] - pos[a * 3]
    const e2y = pos[c * 3 + 1] - pos[a * 3 + 1]
    const e2z = pos[c * 3 + 2] - pos[a * 3 + 2]
    tmp[0] = e1y * e2z - e1z * e2y
    tmp[1] = e1z * e2x - e1x * e2z
    tmp[2] = e1x * e2y - e1y * e2x
  }
  for (let index = 0; index < shell.faces.length; index += 3) {
    faceNormal(source, shell.faces[index], shell.faces[index + 1], shell.faces[index + 2])
    sourceNormals[index] = tmp[0]
    sourceNormals[index + 1] = tmp[1]
    sourceNormals[index + 2] = tmp[2]
    sourceArea[index / 3] = Math.hypot(tmp[0], tmp[1], tmp[2]) / 2
  }

  const wouldInvert = (vertex: number, x: number, y: number, z: number): boolean => {
    const faces = vertexFaces[vertex]
    for (let f = 0; f < faces.length; f += 1) {
      const base = faces[f]
      if (sourceArea[base / 3] < AREA_EPS) continue
      const a = shell.faces[base]
      const b = shell.faces[base + 1]
      const c = shell.faces[base + 2]
      const ax = a === vertex ? x : current[a * 3]
      const ay = a === vertex ? y : current[a * 3 + 1]
      const az = a === vertex ? z : current[a * 3 + 2]
      const bx = b === vertex ? x : current[b * 3]
      const by = b === vertex ? y : current[b * 3 + 1]
      const bz = b === vertex ? z : current[b * 3 + 2]
      const cx = c === vertex ? x : current[c * 3]
      const cy = c === vertex ? y : current[c * 3 + 1]
      const cz = c === vertex ? z : current[c * 3 + 2]
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az
      const nx = e1y * e2z - e1z * e2y
      const ny = e1z * e2x - e1x * e2z
      const nz = e1x * e2y - e1y * e2x
      if (nx * sourceNormals[base] + ny * sourceNormals[base + 1] + nz * sourceNormals[base + 2] <= 0) return true
    }
    return false
  }

  const maxDisplacementMm = 2.5
  for (let iteration = 0; iteration < 5; iteration += 1) {
    const next = Float32Array.from(current)
    for (let vertex = 0; vertex < vertexCount; vertex += 1) {
      const neighbors = adjacency[vertex]
      if (boundary.has(vertex) || neighbors.size < 3) continue
      let ax = 0
      let ay = 0
      let az = 0
      neighbors.forEach((neighbor) => {
        ax += current[neighbor * 3]
        ay += current[neighbor * 3 + 1]
        az += current[neighbor * 3 + 2]
      })
      ax /= neighbors.size
      ay /= neighbors.size
      az /= neighbors.size
      const offset = vertex * 3
      let x = current[offset] + (ax - current[offset]) * 0.32
      let y = current[offset + 1] + (ay - current[offset + 1]) * 0.32
      let z = current[offset + 2] + (az - current[offset + 2]) * 0.32
      const dx = x - source[offset]
      const dy = y - source[offset + 1]
      const dz = z - source[offset + 2]
      const displacement = Math.hypot(dx, dy, dz)
      if (displacement > maxDisplacementMm) {
        const scale = maxDisplacementMm / displacement
        x = source[offset] + dx * scale
        y = source[offset + 1] + dy * scale
        z = source[offset + 2] + dz * scale
      }
      if (wouldInvert(vertex, x, y, z)) continue
      next[offset] = x
      next[offset + 1] = y
      next[offset + 2] = z
    }
    current.set(next)
  }

  for (let pass = 0; pass < 8; pass += 1) {
    let repaired = 0
    for (let index = 0; index < shell.faces.length; index += 3) {
      if (sourceArea[index / 3] < AREA_EPS) continue
      const a = shell.faces[index]
      const b = shell.faces[index + 1]
      const c = shell.faces[index + 2]
      faceNormal(current, a, b, c)
      if (tmp[0] * sourceNormals[index] + tmp[1] * sourceNormals[index + 1] + tmp[2] * sourceNormals[index + 2] <= 0) {
        for (const idx of [a, b, c]) {
          current[idx * 3] = source[idx * 3]
          current[idx * 3 + 1] = source[idx * 3 + 1]
          current[idx * 3 + 2] = source[idx * 3 + 2]
        }
        repaired += 1
      }
    }
    if (repaired === 0) break
  }

  return current
}

function buildIndexedWallGeometry(surface: ShellGeometry, smoothing: boolean): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  const positions = smoothing ? smoothPositions(surface) : surface.positions
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(surface.faces)
  geometry.computeVertexNormals()
  return geometry
}

function attachRaycastBoundsTree(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  computeBoundsTree.call(geometry, { indirect: true })
  return geometry
}

export function buildWallRenderGeometry(
  surface: ShellGeometry,
  smoothing: boolean,
  partition?: WallPartitionCarrier,
): THREE.BufferGeometry {
  const indexed = buildIndexedWallGeometry(surface, smoothing)

  if (!partition) {
    indexed.computeBoundingBox()
    indexed.computeBoundingSphere()
    return attachRaycastBoundsTree(indexed)
  }

  const faceCount = surface.faces.length / 3
  const carrierLength = partition.faceRegionSlots?.length ?? partition.faceRegionIds?.length
  if (carrierLength !== faceCount) {
    throw new Error(`face region carrier length ${carrierLength ?? 0} does not match face count ${faceCount}`)
  }

  const repeatedSlots = new Uint8Array(surface.faces.length)
  for (let faceIndex = 0; faceIndex < faceCount; faceIndex += 1) {
    const regionId = partition.faceRegionIds?.[faceIndex]
    const slot = partition.faceRegionSlots?.[faceIndex]
      ?? (regionId === undefined ? undefined : partition.regionSlotById?.get(regionId))
    if (regionId !== undefined && (!Number.isSafeInteger(regionId) || regionId < 0)) {
      throw new Error(`Invalid semantic region id ${regionId} at face ${faceIndex}`)
    }
    if (slot === undefined) throw new Error(`No compact palette slot for face ${faceIndex}${regionId === undefined ? '' : ` (semantic region id ${regionId})`}`)
    if (!Number.isSafeInteger(slot) || slot < 0 || slot > 255) {
      throw new Error(`Invalid Uint8 palette slot ${slot} for semantic region id ${regionId}`)
    }
    const corner = faceIndex * 3
    repeatedSlots[corner] = slot
    repeatedSlots[corner + 1] = slot
    repeatedSlots[corner + 2] = slot
  }

  const parcelGeometry = indexed.toNonIndexed()
  parcelGeometry.setAttribute(
    REGION_SLOT_ATTRIBUTE,
    new THREE.Uint8BufferAttribute(repeatedSlots, 1, false),
  )
  parcelGeometry.computeBoundingBox()
  parcelGeometry.computeBoundingSphere()
  return attachRaycastBoundsTree(parcelGeometry)
}
