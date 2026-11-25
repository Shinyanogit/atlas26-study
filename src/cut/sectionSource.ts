import { sectionContours, type SectionContours } from './contours'
import { projectToPlane, type CutPlane, type PlanePoint } from './plane'
import { contextMetadata } from '../geometry/contextRegistry.generated'
import { diagnosticKeyOrder, diagnosticMetadata } from '../geometry/diagnosticRegistry'
import type { DiagnosticKey, ShellKey, ViewerGeometry } from '../types'
import * as THREE from 'three'

export const sectionShellOrder: ShellKey[] = ['lvfw', 'ivs', 'rvfw']

export const sectionShellColors: Record<ShellKey, string> = {
  lvfw: '#EF4444',
  ivs: '#10B981',
  rvfw: '#A855F7',
}

export const sectionContextOrder = ['la', 'ra', 'aorta', 'pa'] as const
export type SectionContextKey = typeof sectionContextOrder[number]

export const sectionContextColors: Record<SectionContextKey, string> = {
  la: contextMetadata.la.color,
  ra: contextMetadata.ra.color,
  aorta: contextMetadata.aorta.color,
  pa: contextMetadata.pa.color,
}

export const sectionDiagnosticOrder = diagnosticKeyOrder
export const sectionDiagnosticColors: Record<DiagnosticKey, string> = Object.fromEntries(
  diagnosticKeyOrder.map((key) => [key, diagnosticMetadata[key].color]),
) as Record<DiagnosticKey, string>

export interface SectionSnapshot {
  revision: number
  plane: CutPlane
  contours: Record<ShellKey, SectionContours>
  contextContours: Partial<Record<SectionContextKey, SectionContours>>
  diagnosticContours: Partial<Record<DiagnosticKey, SectionContours>>
}

type SectionListener = (snapshot: SectionSnapshot) => void

function computeSections(
  geometry: ViewerGeometry,
  plane: CutPlane,
  includeContext: boolean,
): Pick<SectionSnapshot, 'contours' | 'contextContours' | 'diagnosticContours'> {
  const contours = {

    lvfw: sectionContours(geometry.shells.lvfw, plane),
    ivs: sectionContours(geometry.shells.ivs, plane),
    rvfw: sectionContours(geometry.shells.rvfw, plane),
  }
  const contextContours: Partial<Record<SectionContextKey, SectionContours>> = {}
  if (includeContext) {
    sectionContextOrder.forEach((key) => {
      const surface = geometry.context?.[key]
      if (surface) contextContours[key] = sectionContours(surface, plane)
    })
  }
  const diagnosticContours: Partial<Record<DiagnosticKey, SectionContours>> = {}
  diagnosticKeyOrder.forEach((key) => {
    const surface = geometry.diagnostics?.[key]
    if (surface) diagnosticContours[key] = sectionContours(surface, plane)
  })
  return { contours, contextContours, diagnosticContours }
}

function modelExtentPoints(geometry: ViewerGeometry, plane: CutPlane): PlanePoint[] {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  Object.values(geometry.shells).forEach(({ positions }) => {
    for (let index = 0; index < positions.length; index += 3) {
      minX = Math.min(minX, positions[index])
      minY = Math.min(minY, positions[index + 1])
      minZ = Math.min(minZ, positions[index + 2])
      maxX = Math.max(maxX, positions[index])
      maxY = Math.max(maxY, positions[index + 1])
      maxZ = Math.max(maxZ, positions[index + 2])
    }
  })
  const result: PlanePoint[] = []
  for (const x of [minX, maxX]) {
    for (const y of [minY, maxY]) {
      for (const z of [minZ, maxZ]) {
        result.push(projectToPlane(plane, new THREE.Vector3(x, y, z)))
      }
    }
  }
  return result
}

export class SharedSectionSource {
  private revision = 0
  private snapshot: SectionSnapshot
  private readonly listeners = new Set<SectionListener>()
  private readonly geometry: ViewerGeometry
  private includeContext: boolean
  readonly modelExtentPoints: readonly PlanePoint[]

  constructor(geometry: ViewerGeometry, plane: CutPlane, includeContext = false) {
    this.geometry = geometry
    this.includeContext = includeContext
    this.modelExtentPoints = modelExtentPoints(geometry, plane)
    this.snapshot = {
      revision: this.revision,
      plane,
      ...computeSections(geometry, plane, includeContext),
    }
  }

  get current() {
    return this.snapshot
  }

  update(plane: CutPlane, includeContext = this.includeContext) {
    this.revision += 1
    this.includeContext = includeContext
    this.snapshot = {
      revision: this.revision,
      plane,
      ...computeSections(this.geometry, plane, includeContext),
    }
    this.listeners.forEach((listener) => listener(this.snapshot))
  }

  subscribe(listener: SectionListener) {
    this.listeners.add(listener)
    listener(this.snapshot)
    return () => {
      this.listeners.delete(listener)
    }
  }
}
