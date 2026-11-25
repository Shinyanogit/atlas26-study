import * as THREE from 'three'
import { projectToPlane, type CutPlane, type PlanePoint } from './plane'

export const CONTOUR_PLANE_EPSILON_MM = 1e-7
export const CONTOUR_WELD_EPSILON_MM = 1e-5

export interface ContourMesh {
  positions: number[]
  faces: number[]
}

export interface SectionPolyline {
  pointsW: THREE.Vector3[]
  pointsUV: PlanePoint[]
  closed: boolean
}

export interface SectionContours {
  polylines: SectionPolyline[]
}

interface Segment {
  a: number
  b: number
}

interface WeldedGraph {
  points: THREE.Vector3[]
  segments: Segment[]
  adjacency: number[][]
}

function classifyDistance(distance: number): -1 | 0 | 1 {
  if (distance > CONTOUR_PLANE_EPSILON_MM) return 1
  if (distance < -CONTOUR_PLANE_EPSILON_MM) return -1
  return 0
}

function validateMesh(mesh: ContourMesh) {
  if (mesh.positions.length % 3 !== 0) {
    throw new Error('Contour mesh positions must contain xyz triples')
  }
  if (mesh.faces.length % 3 !== 0) {
    throw new Error('Contour mesh faces must contain index triples')
  }
}

function spatialCell(point: THREE.Vector3) {
  return [
    Math.floor(point.x / CONTOUR_WELD_EPSILON_MM),
    Math.floor(point.y / CONTOUR_WELD_EPSILON_MM),
    Math.floor(point.z / CONTOUR_WELD_EPSILON_MM),
  ] as const
}

function cellKey(x: number, y: number, z: number) {
  return `${x},${y},${z}`
}

function buildWeldedGraph(rawSegments: Array<[THREE.Vector3, THREE.Vector3]>): WeldedGraph {
  const points: THREE.Vector3[] = []
  const buckets = new Map<string, number[]>()
  const weldToleranceSquared = CONTOUR_WELD_EPSILON_MM ** 2

  const weld = (point: THREE.Vector3) => {
    const [cx, cy, cz] = spatialCell(point)
    let match = -1
    let bestDistanceSquared = Infinity
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          const candidates = buckets.get(cellKey(cx + dx, cy + dy, cz + dz))
          if (!candidates) continue
          for (const candidate of candidates) {
            const distanceSquared = points[candidate].distanceToSquared(point)
            if (
              distanceSquared <= weldToleranceSquared
              && (distanceSquared < bestDistanceSquared || (
                distanceSquared === bestDistanceSquared && candidate < match
              ))
            ) {
              match = candidate
              bestDistanceSquared = distanceSquared
            }
          }
        }
      }
    }
    if (match >= 0) return match

    const index = points.length
    points.push(point.clone())
    const key = cellKey(cx, cy, cz)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(index)
    else buckets.set(key, [index])
    return index
  }

  const segments: Segment[] = []
  const segmentKeys = new Set<string>()
  for (const [start, end] of rawSegments) {
    const a = weld(start)
    const b = weld(end)
    if (a === b) continue
    const low = Math.min(a, b)
    const high = Math.max(a, b)
    const key = `${low}:${high}`
    if (segmentKeys.has(key)) continue
    segmentKeys.add(key)
    segments.push({ a, b })
  }

  const adjacency = Array.from({ length: points.length }, () => [] as number[])
  segments.forEach((segment, index) => {
    adjacency[segment.a].push(index)
    adjacency[segment.b].push(index)
  })
  return { points, segments, adjacency }
}

function stitchPolylines(graph: WeldedGraph, plane: CutPlane): SectionPolyline[] {
  const { points, segments, adjacency } = graph
  const visited = new Uint8Array(segments.length)
  const edgeCursor = new Uint32Array(adjacency.length)
  const polylines: SectionPolyline[] = []
  let visitedCount = 0

  const nextUnvisitedEdge = (node: number) => {
    const edges = adjacency[node]
    while (edgeCursor[node] < edges.length && visited[edges[edgeCursor[node]]] !== 0) {
      edgeCursor[node] += 1
    }
    return edgeCursor[node] < edges.length ? edges[edgeCursor[node]] : undefined
  }

  const consumePath = (start: number) => {
    const countBefore = visitedCount
    const nodePath = [start]
    let current = start
    let closed = false
    let iterations = 0
    const iterationCap = segments.length + 1
    while (iterations < iterationCap) {
      const edgeIndex = nextUnvisitedEdge(current)
      if (edgeIndex === undefined) break
      visited[edgeIndex] = 1
      visitedCount += 1
      const edge = segments[edgeIndex]
      current = edge.a === current ? edge.b : edge.a
      nodePath.push(current)
      iterations += 1
      if (current === start) {
        closed = adjacency[start].length === 2
        break
      }

      if (adjacency[current].length !== 2) break
    }
    if (iterations >= iterationCap) {
      throw new Error('Contour stitching exceeded its segment iteration cap')
    }
    if (visitedCount <= countBefore || nodePath.length < 2) {
      throw new Error('Contour stitching failed to consume a segment')
    }
    if (closed) nodePath.pop()

    const pointsW = nodePath.map((node) => points[node].clone())
    if (closed && pointsW.length < 3) return
    polylines.push({
      pointsW,
      pointsUV: pointsW.map((point) => projectToPlane(plane, point)),
      closed,
    })
  }

  for (let node = 0; node < adjacency.length; node += 1) {
    if (adjacency[node].length === 2) continue
    while (nextUnvisitedEdge(node) !== undefined) consumePath(node)
  }

  for (let edge = 0; edge < segments.length; edge += 1) {
    if (visited[edge] === 0) consumePath(segments[edge].a)
  }
  if (visitedCount !== segments.length) {
    throw new Error('Contour stitching lost progress before consuming all segments')
  }

  return polylines
}

export function sectionContours(mesh: ContourMesh, plane: CutPlane): SectionContours {
  validateMesh(mesh)

  projectToPlane(plane, plane.origin)

  const vertexCount = mesh.positions.length / 3
  const rawSegments: Array<[THREE.Vector3, THREE.Vector3]> = []
  const coordinate = (vertex: number, axis: number) => mesh.positions[vertex * 3 + axis]
  const worldPoint = (vertex: number) => new THREE.Vector3(
    coordinate(vertex, 0),
    coordinate(vertex, 1),
    coordinate(vertex, 2),
  )
  const signedDistance = (vertex: number) => (
    (coordinate(vertex, 0) - plane.origin.x) * plane.n.x
    + (coordinate(vertex, 1) - plane.origin.y) * plane.n.y
    + (coordinate(vertex, 2) - plane.origin.z) * plane.n.z
  )
  const onPlanePoint = (vertex: number, distance: number) => (
    worldPoint(vertex).addScaledVector(plane.n, -distance)
  )

  for (let face = 0; face < mesh.faces.length; face += 3) {
    const vertices = [mesh.faces[face], mesh.faces[face + 1], mesh.faces[face + 2]]
    for (const vertex of vertices) {
      if (!Number.isInteger(vertex) || vertex < 0 || vertex >= vertexCount) {
        throw new Error(`Contour mesh face contains invalid vertex index ${vertex}`)
      }
      if (![coordinate(vertex, 0), coordinate(vertex, 1), coordinate(vertex, 2)].every(Number.isFinite)) {
        throw new Error(`Contour mesh vertex ${vertex} must contain finite coordinates`)
      }
    }

    const distances = vertices.map(signedDistance)
    const sides = distances.map(classifyDistance)
    if (sides.every((side) => side === 0)) continue

    const intersections: THREE.Vector3[] = []
    const addIntersection = (point: THREE.Vector3) => {
      if (intersections.every((existing) => (
        existing.distanceToSquared(point) > CONTOUR_WELD_EPSILON_MM ** 2
      ))) intersections.push(point)
    }

    for (let index = 0; index < 3; index += 1) {
      if (sides[index] === 0) {
        addIntersection(onPlanePoint(vertices[index], distances[index]))
      }
    }
    const edges = [[0, 1], [1, 2], [2, 0]] as const
    for (const [a, b] of edges) {
      if (sides[a] * sides[b] !== -1) continue
      const t = distances[a] / (distances[a] - distances[b])
      addIntersection(worldPoint(vertices[a]).lerp(worldPoint(vertices[b]), t))
    }

    if (intersections.length === 2) rawSegments.push([intersections[0], intersections[1]])
  }

  return { polylines: stitchPolylines(buildWeldedGraph(rawSegments), plane) }
}
