import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { ShellGeometry, ShellKey, ViewerGeometry } from '../types'
import { ANNOTATION_LIMITS, type SurfaceLocation, type Vec3Tuple } from './schema'

export const STROKE_SPACING_MM = 1.5
const SMOOTHING_WINDOW = 5
const MIN_STROKE_MM = 2

type Vec = number[]

function distance(a: Vec, b: Vec) {
  let sum = 0
  for (let axis = 0; axis < a.length; axis += 1) sum += (a[axis] - b[axis]) ** 2
  return Math.sqrt(sum)
}

function smooth(points: Vec[], closed: boolean): Vec[] {
  const half = Math.floor(SMOOTHING_WINDOW / 2)
  const count = points.length
  return points.map((point, index) => {
    if (!closed && (index === 0 || index === count - 1)) return point
    const reach = closed ? half : Math.min(half, index, count - 1 - index)
    const sum = point.map(() => 0)
    let used = 0
    for (let offset = -reach; offset <= reach; offset += 1) {
      const neighbour = points[(index + offset + count) % count]
      neighbour.forEach((value, axis) => { sum[axis] += value })
      used += 1
    }
    return sum.map((value) => value / used)
  })
}

function resample(points: Vec[], closed: boolean): Vec[] {
  const path = closed ? [...points, points[0]] : points
  const lengths = [0]
  for (let index = 1; index < path.length; index += 1) lengths.push(lengths[index - 1] + distance(path[index - 1], path[index]))
  const total = lengths[lengths.length - 1]
  const maxPoints = ANNOTATION_LIMITS.maxPoints - 1
  const segments = Math.max(1, Math.min(maxPoints, Math.round(total / STROKE_SPACING_MM)))
  const samples: Vec[] = []
  let cursor = 0
  const last = closed ? segments - 1 : segments
  for (let step = 0; step <= last; step += 1) {
    const target = (total * step) / segments
    while (cursor < lengths.length - 2 && lengths[cursor + 1] < target) cursor += 1
    const span = lengths[cursor + 1] - lengths[cursor]
    const t = span > 0 ? (target - lengths[cursor]) / span : 0
    samples.push(path[cursor].map((value, axis) => value + (path[cursor + 1][axis] - value) * t))
  }
  return samples
}

export function strokeCloses(points: Vec[]) {
  if (points.length < 3) return false
  let length = 0
  for (let index = 1; index < points.length; index += 1) length += distance(points[index - 1], points[index])
  const gap = distance(points[0], points[points.length - 1])
  return gap <= Math.min(10, length * 0.25)
}

export function assistStroke(points: Vec[], closed: boolean): Vec[] | null {
  if (points.length < 2) return null
  let length = 0
  for (let index = 1; index < points.length; index += 1) length += distance(points[index - 1], points[index])
  if (length < MIN_STROKE_MM) return null
  const result = resample(smooth(points, closed), closed)
  return result.length >= (closed ? 3 : 2) ? result : null
}

const bvhCache = new WeakMap<ShellGeometry, { bvh: MeshBVH; geometry: THREE.BufferGeometry }>()

function sourceBvh(surface: ShellGeometry) {
  let entry = bvhCache.get(surface)
  if (!entry) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(surface.positions, 3))
    geometry.setIndex(surface.faces)

    entry = { bvh: new MeshBVH(geometry, { indirect: true }), geometry }
    bvhCache.set(surface, entry)
  }
  return entry
}

const scratchTriangle = new THREE.Triangle()
const scratchPoint = new THREE.Vector3()
const scratchBary = new THREE.Vector3()

function round(value: number, digits: number) {
  const scale = 10 ** digits
  return Math.round(value * scale) / scale
}

export function snapToSurface(
  geometry: ViewerGeometry,
  shells: readonly ShellKey[],
  shellBindings: Record<ShellKey, string>,
  point: Vec3Tuple,
): SurfaceLocation | null {
  let best: { shell: ShellKey; faceIndex: number; point: THREE.Vector3; distance: number } | null = null
  scratchPoint.set(point[0], point[1], point[2])
  shells.forEach((shell) => {
    const hit = sourceBvh(geometry.shells[shell]).bvh.closestPointToPoint(scratchPoint)
    if (hit && (!best || hit.distance < best.distance)) {
      best = { shell, faceIndex: hit.faceIndex, point: hit.point.clone(), distance: hit.distance }
    }
  })
  if (!best) return null
  const { shell, faceIndex, point: onSurface } = best as { shell: ShellKey; faceIndex: number; point: THREE.Vector3 }
  const surface = geometry.shells[shell]
  const corner = (index: number) => {
    const vertex = surface.faces[faceIndex * 3 + index]
    return new THREE.Vector3(surface.positions[vertex * 3], surface.positions[vertex * 3 + 1], surface.positions[vertex * 3 + 2])
  }
  scratchTriangle.set(corner(0), corner(1), corner(2))
  const weights = scratchTriangle.getBarycoord(onSurface, scratchBary) ?? scratchBary.set(1 / 3, 1 / 3, 1 / 3)
  const clamped = [Math.max(0, weights.x), Math.max(0, weights.y), Math.max(0, weights.z)]
  const sum = clamped[0] + clamped[1] + clamped[2] || 1
  const b0 = round(clamped[0] / sum, 6)
  const b1 = round(clamped[1] / sum, 6)
  return {
    shell,
    faceIndex,
    barycentric: [b0, b1, round(1 - b0 - b1, 6)],
    ras: [round(onSurface.x, 3), round(onSurface.y, 3), round(onSurface.z, 3)],
    shellBinding: shellBindings[shell],
  }
}
