import * as THREE from 'three'

export const CAMERA_FIT_PADDING = {
  paddingTop: 0.16,
  paddingBottom: 0.16,
  paddingLeft: 0.16,
  paddingRight: 0.16,
} as const

export interface CameraFitControls {
  stop: () => void
  setLookAt: (
    positionX: number,
    positionY: number,
    positionZ: number,
    targetX: number,
    targetY: number,
    targetZ: number,
    enableTransition: boolean,
  ) => Promise<unknown>
  fitToBox: (
    box: THREE.Box3,
    enableTransition: boolean,
    options: typeof CAMERA_FIT_PADDING,
  ) => Promise<unknown>
  update: (delta: number) => boolean
}

interface FrameScheduler {
  request: (callback: () => void) => number
  cancel: (handle: number) => void
}

interface PendingFit {
  generation: number
  interactionGeneration: number
  loadId: number
  frameHandle: number
}

export function validCameraBounds(bounds: THREE.Box3) {
  if (bounds.isEmpty()) return false
  const values = [
    bounds.min.x,
    bounds.min.y,
    bounds.min.z,
    bounds.max.x,
    bounds.max.y,
    bounds.max.z,
  ]
  if (!values.every(Number.isFinite)) return false
  const diagonal = bounds.getSize(new THREE.Vector3()).length()
  return Number.isFinite(diagonal) && diagonal > 0
}

export function fitCameraToBounds(
  controls: CameraFitControls,
  bounds: THREE.Box3,
  invalidate: () => void,
) {
  if (!validCameraBounds(bounds)) return false
  const center = bounds.getCenter(new THREE.Vector3())
  const diagonal = bounds.getSize(new THREE.Vector3()).length()
  const position = center.clone().add(new THREE.Vector3(
    -diagonal * 0.68,
    diagonal * 0.35,
    -diagonal * 1.15,
  ))

  controls.stop()
  void controls.setLookAt(
    position.x,
    position.y,
    position.z,
    center.x,
    center.y,
    center.z,
    false,
  )
  void controls.fitToBox(bounds, false, CAMERA_FIT_PADDING)
  controls.update(0)
  invalidate()
  return true
}

export class CameraLoadFitCoordinator {
  private readonly frames: FrameScheduler
  private completedLoadId: number | undefined
  private generation = 0
  private interactionGeneration = 0
  private pending: PendingFit | undefined

  constructor(frames: FrameScheduler) {
    this.frames = frames
  }

  schedule(loadId: number, bounds: THREE.Box3, fit: (validBounds: THREE.Box3) => void) {
    if (loadId === this.completedLoadId || loadId === this.pending?.loadId) return false
    this.cancelPending()
    if (!validCameraBounds(bounds)) return false

    const validBounds = bounds.clone()
    const generation = ++this.generation
    const interactionGeneration = this.interactionGeneration
    const frameHandle = this.frames.request(() => {
      if (
        this.pending?.generation !== generation
        || this.interactionGeneration !== interactionGeneration
      ) return
      this.pending = undefined
      this.completedLoadId = loadId
      fit(validBounds)
    })
    this.pending = { generation, interactionGeneration, loadId, frameHandle }
    return true
  }

  cancel(loadId: number) {
    if (this.pending?.loadId === loadId) this.cancelPending()
  }

  markUserInteraction() {
    this.interactionGeneration += 1
    if (this.pending) this.completedLoadId = this.pending.loadId
    this.cancelPending()
  }

  dispose() {
    this.cancelPending()
  }

  private cancelPending() {
    if (!this.pending) return
    this.frames.cancel(this.pending.frameHandle)
    this.pending = undefined
    this.generation += 1
  }
}
