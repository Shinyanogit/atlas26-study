import type { LineGeometry, ShellGeometry, ViewerGeometry } from '../types'

type Vec3 = [number, number, number]

function makePatch(
  center: Vec3,
  radii: Vec3,
  thetaStart: number,
  thetaEnd: number,
  rows = 28,
  columns = 34,
): ShellGeometry {
  const positions: number[] = []
  const faces: number[] = []

  for (let row = 0; row <= rows; row += 1) {
    const v = row / rows
    const phi = 0.1 * Math.PI + v * 0.8 * Math.PI
    for (let column = 0; column <= columns; column += 1) {
      const u = column / columns
      const theta = thetaStart + u * (thetaEnd - thetaStart)
      const taper = 0.86 + 0.14 * Math.sin(phi)
      const x = center[0] + radii[0] * Math.sin(phi) * Math.cos(theta) * taper
      const y = center[1] + radii[1] * Math.sin(phi) * Math.sin(theta)
      const z = center[2] + radii[2] * Math.cos(phi)
      positions.push(x, y, z)
    }
  }

  const stride = columns + 1
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const a = row * stride + column
      const b = a + 1
      const c = a + stride
      const d = c + 1
      faces.push(a, c, b, b, c, d)
    }
  }

  return {
    positions,
    faces,
    vertexCount: positions.length / 3,
    faceCount: faces.length / 3,
  }
}

function ellipse(center: Vec3, radiusX: number, radiusY: number, tilt = 0): LineGeometry {
  const positions: number[] = []
  const count = 72
  for (let index = 0; index < count; index += 1) {
    const angle = (index / count) * Math.PI * 2
    const x = center[0] + radiusX * Math.cos(angle)
    const y = center[1] + radiusY * Math.sin(angle)
    const z = center[2] + Math.sin(angle) * tilt
    positions.push(x, y, z)
  }
  return { positions, closed: true }
}

function rail(side: -1 | 1): LineGeometry {
  const positions: number[] = []
  for (let index = 0; index < 38; index += 1) {
    const t = index / 37
    const z = 48 - t * 91
    const x = side * (10 + 9 * Math.sin(t * Math.PI)) - 1
    const y = -18 + 11 * Math.sin(t * Math.PI * 0.9) + side * 2
    positions.push(x, y, z)
  }
  return { positions }
}

export const mockGeometry: ViewerGeometry = {
  schemaVersion: 1,
  minReaderVersion: 1,
  coordinateSystem: 'RAS_mm',
  faceIndexBase: 0,
  bufferEncoding: 'json',
  sourceGeometryHash: 'demo:atlas26-concept',
  policy: { displayOnly: true, quantitativeUse: false, externalRelease: true },
  shells: {
    lvfw: makePatch([-13, 1, -2], [38, 32, 57], 0.34 * Math.PI, 1.67 * Math.PI),
    ivs: makePatch([0, -7, 0], [21, 13, 54], -0.44 * Math.PI, 0.44 * Math.PI, 28, 18),
    rvfw: makePatch([22, -2, 6], [38, 26, 48], -0.62 * Math.PI, 0.62 * Math.PI),
  },
  annuli: {
    MV: ellipse([-13, 2, 47], 22, 15, 4),
    AV: ellipse([3, -11, 42], 10, 8, 2),
    TV: ellipse([23, -2, 41], 20, 13, -3),
    PV: ellipse([29, -18, 48], 9, 7, 3),
  },
  rails: { line1: rail(-1), line2: rail(1) },
  landmarks: {
    lvApex: [-14, 0, -56],
    rvTermination: [24, 0, -42],
  },
  field: { available: false, u: null, v: null },
  regions: { available: false, spec: null, faceRegionId: null, compiledFrom: null },
}
