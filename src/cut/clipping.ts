import type * as THREE from 'three'
import { planeToThree, type CutPlane } from './plane'

const clippedWallLayers = new Set([
  'shell:lvfw',
  'shell:ivs',
  'shell:rvfw',
])

export function isClippedWallLayer(layerId: string): boolean {
  return clippedWallLayers.has(layerId) || layerId.startsWith('diagnostic:')
}

export function clipPlanesForLayer(
  layerId: string,
  cuttingMode: boolean,
  sharedPlane: THREE.Plane,
): THREE.Plane[] {
  return cuttingMode && isClippedWallLayer(layerId) ? [sharedPlane] : []
}

export function updateSharedClipPlane(sharedPlane: THREE.Plane, cutPlane: CutPlane) {
  const updatedPlane = planeToThree(cutPlane)
  sharedPlane.normal.copy(updatedPlane.normal)
  sharedPlane.constant = updatedPlane.constant
  return sharedPlane
}

export function isKeptByCut(point: THREE.Vector3, clipPlane: THREE.Plane | null) {
  return clipPlane === null || clipPlane.distanceToPoint(point) >= -1e-5
}
