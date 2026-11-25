import { Vector3, type Box3 } from 'three'
import type { CameraFitControls } from './cameraInitialization'

export interface TeachingMotion { active: boolean }

export const TEACHING_AXIS: Readonly<Vector3> = new Vector3(0, 1, 0)

export const TEACHING_TURN_SECONDS = 30
export function orbitTeachingCamera(position:Vector3,target:Vector3,delta:number) {
  const angle=Math.min(Math.max(delta,0),0.1)*2*Math.PI/TEACHING_TURN_SECONDS
  position.sub(target).applyAxisAngle(TEACHING_AXIS,angle).add(target)
}

export const TEACHING_FIT_MARGIN = 0.05

const TEACHING_VIEW_DIRECTION: Readonly<Vector3> = new Vector3(0, 0, -1)

export interface TurntableProfile { center: Vector3; radii: Float32Array; heights: Float32Array }

export function turntableProfile(points: ArrayLike<number>, bounds: Box3): TurntableProfile {
  const center = bounds.getCenter(new Vector3()), count = Math.floor(points.length / 3)
  const radii = new Float32Array(count), heights = new Float32Array(count)
  for (let i = 0; i < count; i += 1) {
    radii[i] = Math.hypot(points[i * 3] - center.x, points[i * 3 + 2] - center.z)
    heights[i] = Math.abs(points[i * 3 + 1] - center.y)
  }
  return { center, radii, heights }
}

export function turntableFitDistance(profile: TurntableProfile, fovDegrees: number, aspect: number, margin = TEACHING_FIT_MARGIN) {
  const tanY = (1 - 2 * margin) * Math.tan(fovDegrees * Math.PI / 360), tanX = tanY * aspect
  const across = Math.sqrt(1 + 1 / (tanX * tanX))
  let distance = 0
  for (let i = 0; i < profile.radii.length; i += 1) {
    const r = profile.radii[i]
    distance = Math.max(distance, r * across, r + profile.heights[i] / tanY)
  }
  return distance
}

type TeachingControls = Pick<CameraFitControls, 'stop' | 'setLookAt' | 'update'> & {
  updateCameraUp: () => void
  setFocalOffset: (x: number, y: number, z: number, enableTransition: boolean) => Promise<unknown>
}
interface TeachingCamera { up: Vector3; aspect: number; getEffectiveFOV: () => number }

export function teachingDefaultView(
  controls: TeachingControls,
  camera: TeachingCamera,
  profile: TurntableProfile,
  invalidate: () => void,
) {
  const distance = turntableFitDistance(profile, camera.getEffectiveFOV(), camera.aspect)
  if (!Number.isFinite(distance) || distance <= 0 || !Number.isFinite(camera.aspect) || camera.aspect <= 0) return false
  const { center } = profile, position = center.clone().addScaledVector(TEACHING_VIEW_DIRECTION, distance)
  camera.up.copy(TEACHING_AXIS)
  controls.updateCameraUp()
  controls.stop()
  void controls.setLookAt(position.x, position.y, position.z, center.x, center.y, center.z, false)
  void controls.setFocalOffset(0, 0, 0, false)
  controls.update(0)
  invalidate()
  return true
}

export function faceRegionCameraPosition(target: { point?: readonly [number, number, number]; direction?: readonly [number, number, number] }, center: Vector3, distance: number): Vector3 | null {
  const direction = target.direction
    ? new Vector3(target.direction[0], target.direction[2], -target.direction[1])
    : target.point ? new Vector3(target.point[0], target.point[2], -target.point[1]).sub(center) : null
  if (!direction || direction.lengthSq() < 1e-6 || !Number.isFinite(distance) || distance <= 0) return null
  return center.clone().addScaledVector(direction.normalize(), distance)
}

