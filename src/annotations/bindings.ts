import { computeShellBufferIdentity, HashPreimage, sha256Hex } from '../geometry/hash'
import type { ShellKey, ViewerGeometry } from '../types'
import type { Annotation, AnnotationAnchor } from './schema'

const SHELL_ORDER: readonly ShellKey[] = ['lvfw', 'ivs', 'rvfw']

export interface AnnotationBindings {
  shells: Record<ShellKey, string>
  geometry: string
  volume: string | null
  partition: string | null

  regionIds: readonly number[] | null
}

export async function computeGeometryBinding(shells: Record<ShellKey, string>): Promise<string> {
  const preimage = new HashPreimage().token('A26P_ANNOTATION_GEOMETRY_BINDING_V1').u32(SHELL_ORDER.length)
  SHELL_ORDER.forEach((key) => preimage.token(key).digest(shells[key]))
  return `sha256:${await sha256Hex(preimage.bytes())}`
}

export async function computeVolumeBinding(metadataBytes: Uint8Array, rawBytes: Uint8Array): Promise<string> {
  const preimage = new HashPreimage()
    .token('A26P_ANNOTATION_VOLUME_BINDING_V1')
    .blob(metadataBytes)
    .blob(rawBytes)
  return `sha256:${await sha256Hex(preimage.bytes())}`
}

export async function computeAnnotationBindings(
  geometry: ViewerGeometry,
  volume: string | null,
  partition: string | null,
  regionIds: readonly number[] | null = null,
): Promise<AnnotationBindings> {
  const identities = await Promise.all(SHELL_ORDER.map((key) => computeShellBufferIdentity(key, geometry.shells[key])))
  const shells = Object.fromEntries(
    SHELL_ORDER.map((key, index) => [key, identities[index].viewerBindingSha256]),
  ) as Record<ShellKey, string>
  return { shells, geometry: await computeGeometryBinding(shells), volume, partition, regionIds: partition ? regionIds : null }
}

export type AnchorStatus =
  | { state: 'bound' }
  | { state: 'stale'; reason: string }

function faceInRange(geometry: ViewerGeometry, shell: ShellKey, faceIndex: number) {
  return faceIndex < geometry.shells[shell].faces.length / 3
}

export function anchorStatus(
  anchor: AnnotationAnchor,
  bindings: AnnotationBindings | null,
  geometry: ViewerGeometry,
): AnchorStatus {
  if (!bindings) return { state: 'stale', reason: 'Model identity is still being computed.' }
  switch (anchor.type) {
    case 'surfacePoint':
    case 'surfacePath': {
      const points = anchor.type === 'surfacePoint' ? [anchor.point] : anchor.points
      for (const point of points) {
        if (bindings.shells[point.shell] !== point.shellBinding) {
          return { state: 'stale', reason: `Made on a different ${point.shell.toUpperCase()} surface than the one open.` }
        }
        if (!faceInRange(geometry, point.shell, point.faceIndex)) {
          return { state: 'stale', reason: `Face ${point.faceIndex} is outside ${point.shell.toUpperCase()}.` }
        }
      }
      return { state: 'bound' }
    }
    case 'cutPlanePoint':
    case 'cutPlanePath':
      if (anchor.volumeBinding !== null) {
        return anchor.volumeBinding === bindings.volume
          ? { state: 'bound' }
          : { state: 'stale', reason: bindings.volume ? 'Made on a different source image.' : 'Needs the source image this section was drawn on.' }
      }
      return anchor.geometryBinding === bindings.geometry
        ? { state: 'bound' }
        : { state: 'stale', reason: 'Made on a different model section.' }
    case 'object':
      if (anchor.objectKind === 'region') {
        if (bindings.partition === null) return { state: 'stale', reason: 'This model has no parcellation.' }
        if (anchor.partitionBinding !== bindings.partition) return { state: 'stale', reason: 'Made on a different parcellation.' }
        return bindings.regionIds && !bindings.regionIds.includes(anchor.regionId)
          ? { state: 'stale', reason: `Region ${anchor.regionId} is not in this parcellation.` }
          : { state: 'bound' }
      }
      return anchor.shellBinding === bindings.shells[anchor.shell]
        ? { state: 'bound' }
        : { state: 'stale', reason: `Made on a different ${anchor.shell.toUpperCase()} surface.` }
  }
}

export function annotationIsBound(annotation: Annotation, bindings: AnnotationBindings | null, geometry: ViewerGeometry) {
  return anchorStatus(annotation.anchor, bindings, geometry).state === 'bound'
}
