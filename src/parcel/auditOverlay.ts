import * as THREE from 'three'

const auditColors = {
  straddle: new THREE.Color('#FACC15'),
  reassigned: new THREE.Color('#A78BFA'),
  both: new THREE.Color('#F8FAFC'),
} as const

export function buildAuditOverlayGeometry(
  parcelGeometry: THREE.BufferGeometry,
  audit: ArrayLike<number>,
  faceVisible: (faceIndex: number) => boolean,
): THREE.BufferGeometry {
  if (parcelGeometry.index !== null) throw new Error('Audit overlay requires the non-indexed parcel render geometry')
  const sourcePosition = parcelGeometry.getAttribute('position')
  const faceCount = sourcePosition.count / 3
  if (audit.length !== faceCount) throw new Error('Audit byte count does not match parcel face count')

  let visibleAuditFaces = 0
  for (let faceIndex = 0; faceIndex < faceCount; faceIndex += 1) {
    if ((audit[faceIndex] & 0x03) !== 0 && faceVisible(faceIndex)) visibleAuditFaces += 1
  }
  const positions = new Float32Array(visibleAuditFaces * 9)
  const colors = new Float32Array(visibleAuditFaces * 9)
  let outputFace = 0
  for (let faceIndex = 0; faceIndex < faceCount; faceIndex += 1) {
    const bits = audit[faceIndex] & 0x03
    if (bits === 0 || !faceVisible(faceIndex)) continue
    const color = bits === 0x03
      ? auditColors.both
      : bits === 0x01 ? auditColors.straddle : auditColors.reassigned
    for (let corner = 0; corner < 3; corner += 1) {
      const sourceVertex = faceIndex * 3 + corner
      const target = outputFace * 9 + corner * 3
      positions[target] = sourcePosition.getX(sourceVertex)
      positions[target + 1] = sourcePosition.getY(sourceVertex)
      positions[target + 2] = sourcePosition.getZ(sourceVertex)
      colors[target] = color.r
      colors[target + 1] = color.g
      colors[target + 2] = color.b
    }
    outputFace += 1
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}
