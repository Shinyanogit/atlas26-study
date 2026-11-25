import * as THREE from 'three'
import type { ShellGeometry, ShellKey } from '../types'
import type { PlaneFrame, PlaneLocation, SurfaceLocation, Vec3Tuple } from './schema'

const scratchTriangle = new THREE.Triangle()
const scratchA = new THREE.Vector3()
const scratchB = new THREE.Vector3()
const scratchC = new THREE.Vector3()
const scratchBary = new THREE.Vector3()

function renderCorner(geometry: THREE.BufferGeometry, faceIndex: number, corner: number, target: THREE.Vector3) {
  const position = geometry.getAttribute('position')
  const vertex = geometry.index ? geometry.index.getX(faceIndex * 3 + corner) : faceIndex * 3 + corner
  return target.fromBufferAttribute(position, vertex)
}

function round(value: number, digits: number) {
  const scale = 10 ** digits
  return Math.round(value * scale) / scale
}

export function surfaceLocationFromPick(
  renderGeometry: THREE.BufferGeometry,
  source: ShellGeometry,
  shell: ShellKey,
  shellBinding: string,
  faceIndex: number,
  localPoint: THREE.Vector3,
): SurfaceLocation {
  if (!Number.isSafeInteger(faceIndex) || faceIndex < 0 || faceIndex >= source.faces.length / 3) {
    throw new Error(`Picked face ${faceIndex} is outside ${shell}.`)
  }
  scratchTriangle.set(
    renderCorner(renderGeometry, faceIndex, 0, scratchA),
    renderCorner(renderGeometry, faceIndex, 1, scratchB),
    renderCorner(renderGeometry, faceIndex, 2, scratchC),
  )
  const weights = scratchTriangle.getBarycoord(localPoint, scratchBary)
  let barycentric: Vec3Tuple = weights
    ? [Math.max(0, weights.x), Math.max(0, weights.y), Math.max(0, weights.z)]
    : [1 / 3, 1 / 3, 1 / 3]
  const sum = barycentric[0] + barycentric[1] + barycentric[2]
  barycentric = sum > 0
    ? [barycentric[0] / sum, barycentric[1] / sum, barycentric[2] / sum]
    : [1 / 3, 1 / 3, 1 / 3]

  const b0 = round(barycentric[0], 6)
  const b1 = round(barycentric[1], 6)
  barycentric = [b0, b1, round(1 - b0 - b1, 6)]
  return {
    shell,
    faceIndex,
    barycentric,
    ras: surfaceLocationPoint(source.positions, source.faces, faceIndex, barycentric, 3),
    shellBinding,
  }
}

export function surfaceLocationPoint(
  positions: ArrayLike<number>,
  faces: ArrayLike<number>,
  faceIndex: number,
  barycentric: Vec3Tuple,
  digits?: number,
): Vec3Tuple {
  const point: Vec3Tuple = [0, 0, 0]
  for (let corner = 0; corner < 3; corner += 1) {
    const vertex = faces[faceIndex * 3 + corner]
    for (let axis = 0; axis < 3; axis += 1) {
      point[axis] += barycentric[corner] * positions[vertex * 3 + axis]
    }
  }
  return digits === undefined ? point : [round(point[0], digits), round(point[1], digits), round(point[2], digits)]
}

export function faceNormal(positions: ArrayLike<number>, faces: ArrayLike<number>, faceIndex: number): Vec3Tuple {
  const corner = (index: number) => {
    const vertex = faces[faceIndex * 3 + index]
    return [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]]
  }
  const [a, b, c] = [corner(0), corner(1), corner(2)]
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const n: Vec3Tuple = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]]
  const length = Math.hypot(n[0], n[1], n[2])
  return length > 0 ? [n[0] / length, n[1] / length, n[2] / length] : [0, 0, 0]
}

export function planeLocationFromUv(frame: PlaneFrame, uv: [number, number]): PlaneLocation {
  const u = round(uv[0], 3)
  const v = round(uv[1], 3)
  return { uv: [u, v], ras: planePoint(frame, [u, v], 3) }
}

export function planePoint(frame: PlaneFrame, uv: readonly [number, number], digits?: number): Vec3Tuple {
  const point: Vec3Tuple = [0, 0, 0]
  for (let axis = 0; axis < 3; axis += 1) {
    point[axis] = frame.origin[axis] + frame.u[axis] * uv[0] + frame.v[axis] * uv[1]
  }
  return digits === undefined ? point : [round(point[0], digits), round(point[1], digits), round(point[2], digits)]
}

export function frameFromCutPlane(plane: { origin: THREE.Vector3; n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3 }): PlaneFrame {
  const tuple = (vector: THREE.Vector3): Vec3Tuple => [vector.x, vector.y, vector.z]
  return { origin: tuple(plane.origin), n: tuple(plane.n), u: tuple(plane.u), v: tuple(plane.v) }
}

const SAME_DIRECTION_TOLERANCE = 1e-6

export function offsetForFrame(
  frame: PlaneFrame,
  center: { origin: THREE.Vector3; n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3 },
): number | null {
  const same = (a: Vec3Tuple, b: THREE.Vector3) => Math.hypot(a[0] - b.x, a[1] - b.y, a[2] - b.z) <= SAME_DIRECTION_TOLERANCE
  if (!same(frame.n, center.n) || !same(frame.u, center.u) || !same(frame.v, center.v)) return null
  return (frame.origin[0] - center.origin.x) * center.n.x
    + (frame.origin[1] - center.origin.y) * center.n.y
    + (frame.origin[2] - center.origin.z) * center.n.z
}

export function uvShiftForFrame(frame: PlaneFrame, plane: { origin: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3 }): [number, number] {
  const d = [frame.origin[0] - plane.origin.x, frame.origin[1] - plane.origin.y, frame.origin[2] - plane.origin.z]
  return [
    d[0] * plane.u.x + d[1] * plane.u.y + d[2] * plane.u.z,
    d[0] * plane.v.x + d[1] * plane.v.y + d[2] * plane.v.z,
  ]
}
