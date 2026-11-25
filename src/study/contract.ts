import { STUDY_NAMING_REGISTRY } from './namingRegistry.generated.ts'
export const SCHEMA_VERSION = 'atlas26.study.reader-set.v1' as const

export const NAMING_VERSION = 'axel.2026-09-16.scheme26.names.v1' as const
export type NamingVersion = keyof typeof STUDY_NAMING_REGISTRY
export const SUPPORTED_NAMING_VERSIONS = Object.keys(STUDY_NAMING_REGISTRY) as NamingVersion[]
export function isSupportedNamingVersion(value:unknown):value is NamingVersion {return typeof value==='string'&&Object.hasOwn(STUDY_NAMING_REGISTRY,value)}

export function registryName(version:NamingVersion,id:number):string|undefined {return (STUDY_NAMING_REGISTRY[version] as Readonly<Record<number,string>>)[id]}
export type Point = [number, number]
export interface ImageGeometry {
  frameId: string
  units: 'mm'
  coordinateSystem: 'RAS'
  pixelToPatient: number[]
  geometryStatus: 'verified' | 'nominal' | 'unavailable'
  note: string
}
export interface StudyImage {
  imageId: string
  viewKind: 'SAX' | '4CH' | '2CH' | '3CH'
  stackId: string
  stackOrder: number
  widthPx: number
  heightPx: number
  assetId: string
  sha256: string
  geometry: ImageGeometry | null
  geometryUnavailableReason?: string
}
export interface Target {
  targetId: string
  displayNumber: number
  carryingImageId: string
  pointPx: Point
  prompt: string
}
export interface StudyCase {
  caseId: string
  modality: 'CT' | 'CMR'
  displayTitle: string
  status: 'ready' | 'awaiting_data'
  phaseStatus: 'ED_LIKELY' | 'ED_UNKNOWN' | 'unknown'
  images: StudyImage[]
  targets: Target[]
}
export interface DisplayPolicy {
  crossReferenceDefault: true
  toggleAllowed: true
  initialFocus: 'first_target'
  generalNameTableAllowed: true

  crossReference?: 'mutual'

  targetProjection?: 'nearest-slice-v1'

  targetProjectionMaxMm?: number

  laxStepControl?: 'slider'
}
export interface ResultPolicy {
  purpose: 'internal_pilot' | 'formal'
  scoreEnabled: boolean
  scoreTiming: 'after_session_submit'
  referenceVersion: string | null
  perTargetDisclosure: 'none'|'after_session_submit'
}
export interface ReaderSet {
  schemaVersion: typeof SCHEMA_VERSION
  studyId: 'atlas26-reader-pilot'
  setId: string
  setVersion: string
  teachingVersion: string
  namingVersion: NamingVersion
  instructions: string
  segmentChoices: { id: number; name: string }[]
  cases: StudyCase[]
  displayPolicy: DisplayPolicy
  resultPolicy: ResultPolicy
}
export interface Response {
  targetId: string
  state: 'unanswered' | 'answered' | 'uncertain' | 'not_evaluable'
  selectedRegionId: number | null
  comment: string
}
export interface Attempt {
  participantId: string
  displayName: string
  priorParticipationSelfReport: boolean | null
  attemptId: string
  assignedCaseIds: string[]
  setId: string
  setVersion: string
  teachingVersion: string
  namingVersion: string
  appVersion: string
  startedAt: string
  submittedAt: string | null
  status: 'editing' | 'submitting' | 'submitted'
  crossReferenceDefault: boolean
  toggleUsage: { at: string; on: boolean }[]
  responses: Response[]
  authorReview?: boolean
}

export interface ScoreAggregate {
  matched: number
  scorable: number
  notEvaluable: number

  unreviewedReference: number
  referenceVersion: string

  basis: 'confirmed' | 'provisional'
  confirmed: { matched: number; scorable: number }
  provisional: { matched: number; scorable: number }

  excludedReference: number

  review?: boolean
  authorReview?: true
}
