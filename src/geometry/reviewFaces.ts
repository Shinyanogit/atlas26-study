import { computeShellBufferIdentity } from './hash'
import { SHELL_KEYS } from './validation'
import type { ShellKey, ViewerGeometry } from '../types'

export const REVIEW_FACES_ENTRY = 'viewer/review_faces.json'

export interface ReviewFacesLayerRuntime {
  id: string
  label: string
  shell: ShellKey
  color: string
  viewerBindingSha256: string
  faceIds: Uint32Array
}

export interface ReviewFacesRuntime {
  schema: 'a26.review_faces.v1'
  coordinateSystem: 'RAS_mm'
  sourceGeometryHash: string
  authority: string
  status: string
  policy: {
    displayOnly: true
    quantitativeUse: false
    externalRelease: false
  }
  disclosure: string
  layers: readonly ReviewFacesLayerRuntime[]
}

function objectValue(value: unknown, location: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${location} must be an object.`)
  }
  return value as Record<string, unknown>
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[], location: string) {
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    throw new Error(`${location} has an invalid member set.`)
  }
}

function boundedString(value: unknown, location: string, maxLength: number) {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    throw new Error(`${location} must be a non-empty string of at most ${maxLength} characters.`)
  }
  return value
}

function normalizedSha256(value: unknown, location: string) {
  const source = boundedString(value, location, 71)
  const normalized = source.startsWith('sha256:') ? source : `sha256:${source}`
  if (!/^sha256:[0-9a-f]{64}$/.test(normalized)) {
    throw new Error(`${location} must be a lowercase SHA-256 digest.`)
  }
  return normalized
}

export async function parseReviewFacesSidecar(
  value: unknown,
  geometry: ViewerGeometry,
): Promise<ReviewFacesRuntime> {
  const root = objectValue(value, REVIEW_FACES_ENTRY)
  exactKeys(root, [
    'schema',
    'coordinateSystem',
    'sourceGeometryHash',
    'authority',
    'status',
    'policy',
    'disclosure',
    'layers',
  ], REVIEW_FACES_ENTRY)
  if (root.schema !== 'a26.review_faces.v1') throw new Error('Unknown review-faces schema.')
  if (root.coordinateSystem !== 'RAS_mm') throw new Error('Review faces must use RAS_mm coordinates.')

  const geometrySourceHash = normalizedSha256(
    geometry.sourceGeometryHash,
    'geometry.sourceGeometryHash',
  )
  const sourceGeometryHash = normalizedSha256(
    root.sourceGeometryHash,
    'review_faces.sourceGeometryHash',
  )
  if (sourceGeometryHash !== geometrySourceHash) {
    throw new Error('review_faces.sourceGeometryHash does not match parsed geometry.')
  }

  const policy = objectValue(root.policy, 'review_faces.policy')
  exactKeys(policy, ['displayOnly', 'quantitativeUse', 'externalRelease'], 'review_faces.policy')
  if (policy.displayOnly !== true || policy.quantitativeUse !== false || policy.externalRelease !== false) {
    throw new Error('review_faces.policy must remain display-only, non-quantitative, and local-only.')
  }

  if (!Array.isArray(root.layers) || root.layers.length < 1 || root.layers.length > 8) {
    throw new Error('review_faces.layers must contain between 1 and 8 layers.')
  }
  const seenIds = new Set<string>()
  const identities = new Map<ShellKey, Awaited<ReturnType<typeof computeShellBufferIdentity>>>()
  const layers: ReviewFacesLayerRuntime[] = []
  for (let layerIndex = 0; layerIndex < root.layers.length; layerIndex += 1) {
    const location = `review_faces.layers[${layerIndex}]`
    const layer = objectValue(root.layers[layerIndex], location)
    exactKeys(layer, ['id', 'label', 'shell', 'color', 'viewerBindingSha256', 'faceIds'], location)
    const id = boundedString(layer.id, `${location}.id`, 64)
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) throw new Error(`${location}.id is invalid.`)
    if (seenIds.has(id)) throw new Error(`Duplicate review-faces layer id ${id}.`)
    seenIds.add(id)
    const label = boundedString(layer.label, `${location}.label`, 256)
    if (!SHELL_KEYS.includes(layer.shell as ShellKey)) throw new Error(`${location}.shell is invalid.`)
    const shell = layer.shell as ShellKey
    const color = boundedString(layer.color, `${location}.color`, 7)
    if (!/^#[0-9A-F]{6}$/.test(color)) throw new Error(`${location}.color must be uppercase #RRGGBB.`)
    const binding = normalizedSha256(layer.viewerBindingSha256, `${location}.viewerBindingSha256`)
    let identity = identities.get(shell)
    if (!identity) {
      identity = await computeShellBufferIdentity(shell, geometry.shells[shell])
      identities.set(shell, identity)
    }
    if (binding !== identity.viewerBindingSha256) {
      throw new Error(`${location}.viewerBindingSha256 does not match parsed geometry.`)
    }
    if (!Array.isArray(layer.faceIds) || layer.faceIds.length === 0) {
      throw new Error(`${location}.faceIds must be a non-empty array.`)
    }
    const faceCount = geometry.shells[shell].faces.length / 3
    const seenFaces = new Set<number>()
    const faceIds = new Uint32Array(layer.faceIds.length)
    layer.faceIds.forEach((candidate, faceIndex) => {
      if (!Number.isSafeInteger(candidate) || (candidate as number) < 0 || (candidate as number) >= faceCount) {
        throw new Error(`${location}.faceIds contains an out-of-range face index.`)
      }
      const faceId = candidate as number
      if (seenFaces.has(faceId)) throw new Error(`${location}.faceIds contains a duplicate face index.`)
      seenFaces.add(faceId)
      faceIds[faceIndex] = faceId
    })
    layers.push({ id, label, shell, color, viewerBindingSha256: binding, faceIds })
  }

  return {
    schema: 'a26.review_faces.v1',
    coordinateSystem: 'RAS_mm',
    sourceGeometryHash,
    authority: boundedString(root.authority, 'review_faces.authority', 128),
    status: boundedString(root.status, 'review_faces.status', 128),
    policy: { displayOnly: true, quantitativeUse: false, externalRelease: false },
    disclosure: boundedString(root.disclosure, 'review_faces.disclosure', 512),
    layers,
  }
}
