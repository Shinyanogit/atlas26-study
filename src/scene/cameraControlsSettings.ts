import { CameraControlsImpl } from '@react-three/drei'
import type { ProjectionMode } from '../types'

const ACTION = CameraControlsImpl.ACTION

export function viewerCameraControls(drawing: boolean, projection: ProjectionMode) {
  return {
    minDistance: 8,
    maxDistance: 900,
    smoothTime: 0.16,
    dollySpeed: 0.6,
    truckSpeed: 1.2,

    mouseButtons: {
      left: drawing ? ACTION.NONE : ACTION.ROTATE,
      middle: ACTION.DOLLY,
      right: drawing ? ACTION.ROTATE : ACTION.TRUCK,
      wheel: projection === 'perspective' ? ACTION.DOLLY : ACTION.ZOOM,
    },
    touches: {
      one: drawing ? ACTION.NONE : ACTION.TOUCH_ROTATE,
      two: ACTION.TOUCH_DOLLY_TRUCK,
      three: drawing ? ACTION.TOUCH_ROTATE : ACTION.TOUCH_TRUCK,
    },
  }
}
