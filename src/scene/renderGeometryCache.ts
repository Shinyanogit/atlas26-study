import * as THREE from 'three'
import { disposeBoundsTree } from 'three-mesh-bvh'
import { buildWallRenderGeometry, type WallPartitionCarrier } from '../geometry/wallRenderGeometry'
import type { ShellGeometry, ViewerGeometry } from '../types'

const cache = new WeakMap<ShellGeometry, Map<string, THREE.BufferGeometry>>()
const retained = new WeakSet<ViewerGeometry>()

function hashBytes(values: ArrayLike<number>): string {
  let hash = 2166136261
  for (let index = 0; index < values.length; index += 1) {
    hash ^= values[index]
    hash = Math.imul(hash, 16777619)
  }
  return `${values.length}:${hash >>> 0}`
}

function carrierKey(partition?: WallPartitionCarrier): string {
  if (partition?.faceRegionSlots) return `slots:${hashBytes(partition.faceRegionSlots)}`
  if (partition?.faceRegionIds) return `ids:${hashBytes(partition.faceRegionIds)}`
  return 'plain'
}

export function acquireWallRenderGeometry(
  surface: ShellGeometry,
  smoothing: boolean,
  partition?: WallPartitionCarrier,
): THREE.BufferGeometry {
  const key = `${smoothing ? 'smooth' : 'flat'}|${carrierKey(partition)}`
  let variants = cache.get(surface)
  if (!variants) {
    variants = new Map()
    cache.set(surface, variants)
  }
  let geometry = variants.get(key)
  if (!geometry) {
    geometry = buildWallRenderGeometry(surface, smoothing, partition)
    variants.set(key, geometry)
  }
  return geometry
}

const isDocumentGeometry = (geometry: unknown): geometry is ViewerGeometry => typeof geometry === 'object' && geometry !== null

function surfacesOf(geometry: ViewerGeometry): ShellGeometry[] {
  return [
    ...Object.values(geometry.shells ?? {}),
    ...Object.values(geometry.context ?? {}),
    ...Object.values(geometry.diagnostics ?? {}),
  ].filter((surface): surface is ShellGeometry => typeof surface === 'object' && surface !== null)
}

export function retainRenderGeometries(geometry: ViewerGeometry | undefined) {
  if (isDocumentGeometry(geometry)) retained.add(geometry)
}

export function isRenderGeometryRetained(geometry: ViewerGeometry | undefined): boolean {
  return isDocumentGeometry(geometry) && retained.has(geometry)
}

export function disposeRenderGeometries(geometry: ViewerGeometry | undefined) {
  if (!isDocumentGeometry(geometry)) return
  retained.delete(geometry)
  for (const surface of surfacesOf(geometry)) {
    const variants = cache.get(surface)
    if (!variants) continue
    for (const built of variants.values()) {
      disposeBoundsTree.call(built)
      built.dispose()
    }
    cache.delete(surface)
  }
}
