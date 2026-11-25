import * as THREE from 'three'

const SELECTED_COLOR = '#22D3EE'
const HOVERED_COLOR = '#F8FAFC'

export type ReviewFacesOverlayRegionState = {
  selectedRegionIds: ReadonlySet<number>
  hoveredRegionId: number | null
  isolation: ReadonlySet<number> | null
  hiddenRegionIds: ReadonlySet<number>
}

type ReviewFacesOverlayData = {
  sourcePositions: Float32Array
  sourceNormals: Float32Array
  regionIds: Int32Array
  defaultColor: string
}

function overlayData(geometry: THREE.BufferGeometry): ReviewFacesOverlayData {
  const data = geometry.userData.reviewFacesOverlay as ReviewFacesOverlayData | undefined
  if (!data) throw new Error('Review-faces overlay geometry has no update data')
  return data
}

export function updateReviewFacesOverlayGeometry(
  geometry: THREE.BufferGeometry,
  state: ReviewFacesOverlayRegionState,
): void {
  const data = overlayData(geometry)
  const positions = geometry.getAttribute('position') as THREE.BufferAttribute
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute
  const colors = geometry.getAttribute('color') as THREE.BufferAttribute
  const selectedColor = new THREE.Color(SELECTED_COLOR)
  const hoveredColor = new THREE.Color(HOVERED_COLOR)
  const defaultColor = new THREE.Color(data.defaultColor)
  let visibleFaceCount = 0
  for (let sourceFace = 0; sourceFace < data.regionIds.length; sourceFace += 1) {
    const regionId = data.regionIds[sourceFace]
    const visible = !state.hiddenRegionIds.has(regionId)
      && (state.isolation === null || state.isolation.has(regionId))
    if (!visible) continue
    const color = state.hoveredRegionId === regionId
      ? hoveredColor
      : state.selectedRegionIds.has(regionId)
        ? selectedColor
        : defaultColor
    const sourceOffset = sourceFace * 9
    const targetOffset = visibleFaceCount * 9
    for (let coordinate = 0; coordinate < 9; coordinate += 1) {
      positions.array[targetOffset + coordinate] = data.sourcePositions[sourceOffset + coordinate]
      normals.array[targetOffset + coordinate] = data.sourceNormals[sourceOffset + coordinate]
    }
    for (let corner = 0; corner < 3; corner += 1) {
      const target = targetOffset + corner * 3
      colors.array[target] = color.r
      colors.array[target + 1] = color.g
      colors.array[target + 2] = color.b
    }
    visibleFaceCount += 1
  }
  positions.needsUpdate = true
  normals.needsUpdate = true
  colors.needsUpdate = true
  geometry.setDrawRange(0, visibleFaceCount * 3)
}

export function buildReviewFacesOverlayGeometry(
  shellRenderGeometry: THREE.BufferGeometry,
  faceIds: ArrayLike<number>,
  faceRegionIds: ArrayLike<number>,
  colorValue: string,
): THREE.BufferGeometry {
  if (shellRenderGeometry.index !== null) {
    throw new Error('Review-faces overlay requires non-indexed shell render geometry')
  }
  const sourcePosition = shellRenderGeometry.getAttribute('position')
  const faceCount = sourcePosition.count / 3
  if (faceRegionIds.length !== faceCount) {
    throw new Error('Review-faces overlay region ids must match the shell face count')
  }
  const positions = new Float32Array(faceIds.length * 9)
  const colors = new Float32Array(faceIds.length * 9)
  const regionIds = new Int32Array(faceIds.length)
  const color = new THREE.Color(colorValue)
  for (let outputFace = 0; outputFace < faceIds.length; outputFace += 1) {
    const faceId = faceIds[outputFace]
    if (!Number.isSafeInteger(faceId) || faceId < 0 || faceId >= faceCount) {
      throw new Error('Review-faces overlay received an out-of-range face index')
    }
    regionIds[outputFace] = faceRegionIds[faceId]
    for (let corner = 0; corner < 3; corner += 1) {
      const sourceVertex = faceId * 3 + corner
      const target = outputFace * 9 + corner * 3
      positions[target] = sourcePosition.getX(sourceVertex)
      positions[target + 1] = sourcePosition.getY(sourceVertex)
      positions[target + 2] = sourcePosition.getZ(sourceVertex)
      colors[target] = color.r
      colors[target + 1] = color.g
      colors[target + 2] = color.b
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  geometry.userData.reviewFacesOverlay = {
    sourcePositions: positions.slice(),
    sourceNormals: (geometry.getAttribute('normal').array as Float32Array).slice(),
    regionIds,
    defaultColor: colorValue,
  } satisfies ReviewFacesOverlayData
  return geometry
}
