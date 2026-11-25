import * as THREE from 'three'

export type Vec3 = THREE.Vector3
export type VoxelAxis = 0 | 1 | 2

export interface CutPlane {
  origin: Vec3
  n: Vec3
  u: Vec3
  v: Vec3
}

export interface PlanePoint {
  u: number
  v: number
}

const VECTOR_EPSILON = 1e-12
const FRAME_TOLERANCE = 1e-10
const AFFINE_TOLERANCE = 1e-12

const BASIS_AXES = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, 0, 1),
] as const

const DEFAULT_WORLD_TO_THREE = new THREE.Matrix4().set(
  1, 0, 0, 0,
  0, 0, 1, 0,
  0, -1, 0, 0,
  0, 0, 0, 1,
)

function assertFiniteVector(vector: Vec3, name: string) {
  if (![vector.x, vector.y, vector.z].every(Number.isFinite)) {
    throw new Error(`${name} must contain finite coordinates`)
  }
}

function assertCutPlane(plane: CutPlane) {
  assertFiniteVector(plane.origin, 'CutPlane.origin')
  assertFiniteVector(plane.n, 'CutPlane.n')
  assertFiniteVector(plane.u, 'CutPlane.u')
  assertFiniteVector(plane.v, 'CutPlane.v')

  const unitError = Math.max(
    Math.abs(plane.n.length() - 1),
    Math.abs(plane.u.length() - 1),
    Math.abs(plane.v.length() - 1),
  )
  const orthogonalityError = Math.max(
    Math.abs(plane.n.dot(plane.u)),
    Math.abs(plane.n.dot(plane.v)),
    Math.abs(plane.u.dot(plane.v)),
  )
  const handednessError = plane.u.clone().cross(plane.v).distanceTo(plane.n)

  if (Math.max(unitError, orthogonalityError, handednessError) > FRAME_TOLERANCE) {
    throw new Error('CutPlane basis must be orthonormal and right-handed (u x v = n)')
  }
}

function affineColumns(affine: THREE.Matrix4) {
  const elements = affine.elements
  return [
    new THREE.Vector3(elements[0], elements[1], elements[2]),
    new THREE.Vector3(elements[4], elements[5], elements[6]),
    new THREE.Vector3(elements[8], elements[9], elements[10]),
  ] as const
}

function assertVoxelAffine(affine: THREE.Matrix4) {
  const elements = affine.elements
  if (!elements.every(Number.isFinite)) {
    throw new Error('Voxel-to-W affine must contain only finite values')
  }
  if (
    Math.abs(elements[3]) > AFFINE_TOLERANCE
    || Math.abs(elements[7]) > AFFINE_TOLERANCE
    || Math.abs(elements[11]) > AFFINE_TOLERANCE
    || Math.abs(elements[15] - 1) > AFFINE_TOLERANCE
  ) {
    throw new Error('Voxel-to-W matrix must be affine with final row [0, 0, 0, 1]')
  }

  const columns = affineColumns(affine)
  const scaleProduct = columns[0].length() * columns[1].length() * columns[2].length()
  const determinant = columns[0].dot(columns[1].clone().cross(columns[2]))

  if (determinant < 0) {
    throw new Error('Voxel-to-W affine contains a reflection (linear determinant < 0)')
  }
  if (
    !Number.isFinite(scaleProduct)
    || scaleProduct <= VECTOR_EPSILON
    || determinant / scaleProduct <= AFFINE_TOLERANCE
  ) {
    throw new Error('Voxel-to-W affine linear part must be non-singular')
  }

  return columns
}

export function cutPlaneFromNormal(normal: Vec3, pointOnPlane: Vec3): CutPlane {
  assertFiniteVector(normal, 'normal')
  assertFiniteVector(pointOnPlane, 'pointOnPlane')
  if (normal.length() <= VECTOR_EPSILON) {
    throw new Error('Cut-plane normal must be non-zero')
  }

  const n = normal.clone().normalize()
  let reference = BASIS_AXES[0]
  let leastAlignment = Math.abs(n.dot(reference))
  for (let index = 1; index < BASIS_AXES.length; index += 1) {
    const alignment = Math.abs(n.dot(BASIS_AXES[index]))
    if (alignment < leastAlignment) {
      reference = BASIS_AXES[index]
      leastAlignment = alignment
    }
  }

  const u = reference.clone().addScaledVector(n, -reference.dot(n)).normalize()
  const v = n.clone().cross(u).normalize()
  const plane = { origin: pointOnPlane.clone(), n, u, v }
  assertCutPlane(plane)
  return plane
}

export function cutPlaneFromVoxelAffine(
  voxelToWorldAffine: THREE.Matrix4,
  sliceAxis: VoxelAxis,
  sliceIndex: number,
): CutPlane {
  if (!Number.isInteger(sliceAxis) || sliceAxis < 0 || sliceAxis > 2) {
    throw new Error('sliceAxis must be 0, 1, or 2')
  }
  if (!Number.isFinite(sliceIndex)) {
    throw new Error('sliceIndex must be finite')
  }

  const columns = assertVoxelAffine(voxelToWorldAffine)
  const uAxis = ((sliceAxis + 1) % 3) as VoxelAxis
  const vAxis = ((sliceAxis + 2) % 3) as VoxelAxis
  const u = columns[uAxis].clone().normalize()
  const v = columns[vAxis].clone().addScaledVector(u, -columns[vAxis].dot(u))
  if (v.length() <= VECTOR_EPSILON) {
    throw new Error('Voxel-to-W affine in-plane columns must be linearly independent')
  }
  v.normalize()
  const n = u.clone().cross(v).normalize()
  const voxelOrigin = new THREE.Vector3().setComponent(sliceAxis, sliceIndex)
  const origin = voxelOrigin.applyMatrix4(voxelToWorldAffine)
  const plane = { origin, n, u, v }
  assertCutPlane(plane)
  return plane
}

export function projectToPlane(plane: CutPlane, worldPoint: Vec3): PlanePoint {
  assertCutPlane(plane)
  assertFiniteVector(worldPoint, 'worldPoint')
  const offset = worldPoint.clone().sub(plane.origin)
  return { u: offset.dot(plane.u), v: offset.dot(plane.v) }
}

export function unprojectFromPlane(plane: CutPlane, point: PlanePoint): Vec3 {
  assertCutPlane(plane)
  if (!Number.isFinite(point.u) || !Number.isFinite(point.v)) {
    throw new Error('Plane coordinates must be finite')
  }
  return plane.origin.clone()
    .addScaledVector(plane.u, point.u)
    .addScaledVector(plane.v, point.v)
}

export function translateAlongNormal(plane: CutPlane, signedDeltaMm: number): CutPlane {
  assertCutPlane(plane)
  if (!Number.isFinite(signedDeltaMm)) {
    throw new Error('signedDeltaMm must be finite')
  }
  return {
    origin: plane.origin.clone().addScaledVector(plane.n, signedDeltaMm),
    n: plane.n.clone(),
    u: plane.u.clone(),
    v: plane.v.clone(),
  }
}

export function assertRotationOnly(matrix: THREE.Matrix4) {
  const elements = matrix.elements
  if (!elements.every(Number.isFinite)) {
    throw new Error('W-to-three transform must be rotation-only and finite')
  }

  const columns = affineColumns(matrix)
  const homogeneousError = Math.max(
    Math.abs(elements[3]),
    Math.abs(elements[7]),
    Math.abs(elements[11]),
    Math.abs(elements[12]),
    Math.abs(elements[13]),
    Math.abs(elements[14]),
    Math.abs(elements[15] - 1),
  )
  const orthonormalError = Math.max(
    Math.abs(columns[0].length() - 1),
    Math.abs(columns[1].length() - 1),
    Math.abs(columns[2].length() - 1),
    Math.abs(columns[0].dot(columns[1])),
    Math.abs(columns[0].dot(columns[2])),
    Math.abs(columns[1].dot(columns[2])),
  )
  const determinant = columns[0].dot(columns[1].clone().cross(columns[2]))

  if (
    homogeneousError > FRAME_TOLERANCE
    || orthonormalError > FRAME_TOLERANCE
    || Math.abs(determinant - 1) > FRAME_TOLERANCE
  ) {
    throw new Error('W-to-three transform must be rotation-only, orthonormal, and det ~= +1')
  }
}

export function planeToThree(
  plane: CutPlane,
  worldToThree: THREE.Matrix4 = DEFAULT_WORLD_TO_THREE,
): THREE.Plane {
  assertCutPlane(plane)
  assertRotationOnly(worldToThree)
  const origin = plane.origin.clone().applyMatrix4(worldToThree)
  const normal = plane.n.clone().transformDirection(worldToThree)
  return new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin)
}

export function voxelToWorld(voxelToWorldAffine: THREE.Matrix4, voxelIndex: Vec3): Vec3 {
  assertVoxelAffine(voxelToWorldAffine)
  assertFiniteVector(voxelIndex, 'voxelIndex')
  return voxelIndex.clone().applyMatrix4(voxelToWorldAffine)
}

export function worldToVoxel(voxelToWorldAffine: THREE.Matrix4, worldPoint: Vec3): Vec3 {
  assertVoxelAffine(voxelToWorldAffine)
  assertFiniteVector(worldPoint, 'worldPoint')
  return worldPoint.clone().applyMatrix4(voxelToWorldAffine.clone().invert())
}
