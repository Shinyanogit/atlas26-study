import type { ShellKey } from '../types'

export const ANNOTATION_SCHEMA = 'a26.annotations.v1'
export const ANNOTATION_ENTRY = 'viewer/annotations.json'
export const SURFACE_PATH_RULE = 'straight-chord.v1'

export const ANNOTATION_LIMITS = {
  maxBytes: 4 * 1024 * 1024,
  maxAnnotations: 2000,
  maxCommentsPerAnnotation: 1000,
  maxPoints: 512,
  maxNameLength: 200,
  maxAuthorLength: 120,
  maxTextLength: 20000,
  maxIdLength: 80,
} as const

const SHELLS: readonly ShellKey[] = ['lvfw', 'ivs', 'rvfw']
const DIGEST = /^sha256:[0-9a-f]{64}$/
const ID = /^[A-Za-z0-9._:-]+$/
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/
const BARYCENTRIC_SUM_TOLERANCE = 1e-6
const FRAME_TOLERANCE = 1e-6

export type Vec3Tuple = [number, number, number]

export interface SurfaceLocation {
  shell: ShellKey
  faceIndex: number
  barycentric: Vec3Tuple

  ras: Vec3Tuple
  shellBinding: string
}

export interface PlaneFrame {
  origin: Vec3Tuple
  n: Vec3Tuple
  u: Vec3Tuple
  v: Vec3Tuple
}

export interface PlaneLocation {

  uv: [number, number]
  ras: Vec3Tuple
}

export type AnnotationAnchor =
  | { type: 'surfacePoint'; point: SurfaceLocation }
  | { type: 'surfacePath'; points: SurfaceLocation[]; closed: boolean; pathRule: typeof SURFACE_PATH_RULE }
  | { type: 'cutPlanePoint'; frame: PlaneFrame; point: PlaneLocation; volumeBinding: string | null; geometryBinding: string }
  | { type: 'cutPlanePath'; frame: PlaneFrame; points: PlaneLocation[]; closed: boolean; volumeBinding: string | null; geometryBinding: string }
  | { type: 'object'; objectKind: 'region'; regionId: number; partitionBinding: string }
  | { type: 'object'; objectKind: 'shell'; shell: ShellKey; shellBinding: string }

export type AnchorType = AnnotationAnchor['type']

export interface AnnotationComment {
  id: string
  parentId: string | null
  author: string
  text: string
  createdAt: string
}

export interface Annotation {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  anchor: AnnotationAnchor
  comments: AnnotationComment[]
}

export interface AnnotationDocument {
  schema: typeof ANNOTATION_SCHEMA
  annotations: Annotation[]
}

export class AnnotationValidationError extends Error {}

type Json = Record<string, unknown>

function fail(message: string): never {
  throw new AnnotationValidationError(message)
}

function object(value: unknown, label: string): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object.`)
  return value as Json
}

function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) fail(`${label} must be an array.`)
  return value
}

function string(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== 'string') fail(`${label} must be a string.`)
  if (value.length > maxLength) fail(`${label} is longer than ${maxLength} characters.`)
  return value
}

function id(value: unknown, label: string): string {
  const text = string(value, label, ANNOTATION_LIMITS.maxIdLength)
  if (!ID.test(text)) fail(`${label} must use letters, digits, '.', '_', ':' or '-'.`)
  return text
}

function timestamp(value: unknown, label: string): string {
  const text = string(value, label, 40)
  if (!TIMESTAMP.test(text) || !isCalendarTime(text)) {
    fail(`${label} must be an ISO 8601 UTC timestamp such as 2026-09-26T00:00:00Z.`)
  }
  return text
}

function isCalendarTime(text: string) {
  const [year, month, day, hour, minute, second] = [0, 5, 8, 11, 14, 17].map((start, index) => Number(text.slice(start, index === 0 ? 4 : start + 2)))
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    && date.getUTCHours() === hour && date.getUTCMinutes() === minute && date.getUTCSeconds() === second
}

function digest(value: unknown, label: string): string {
  if (typeof value !== 'string' || !DIGEST.test(value)) fail(`${label} must be sha256: followed by 64 lowercase hex characters.`)
  return value
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} must be a finite number.`)
  return value
}

function vec3(value: unknown, label: string): Vec3Tuple {
  const items = array(value, label)
  if (items.length !== 3) fail(`${label} must contain three numbers.`)
  return [finite(items[0], `${label}[0]`), finite(items[1], `${label}[1]`), finite(items[2], `${label}[2]`)]
}

function shell(value: unknown, label: string): ShellKey {
  if (!SHELLS.includes(value as ShellKey)) fail(`${label} must be one of ${SHELLS.join(', ')}.`)
  return value as ShellKey
}

function surfaceLocation(value: unknown, label: string): SurfaceLocation {
  const candidate = object(value, label)
  const faceIndex = candidate.faceIndex
  if (!Number.isSafeInteger(faceIndex) || (faceIndex as number) < 0) fail(`${label}.faceIndex must be a non-negative integer.`)
  const barycentric = vec3(candidate.barycentric, `${label}.barycentric`)
  if (barycentric.some((weight) => weight < -BARYCENTRIC_SUM_TOLERANCE || weight > 1 + BARYCENTRIC_SUM_TOLERANCE)
    || Math.abs(barycentric[0] + barycentric[1] + barycentric[2] - 1) > BARYCENTRIC_SUM_TOLERANCE) {
    fail(`${label}.barycentric must be non-negative weights that sum to 1.`)
  }
  return {
    ...candidate,
    shell: shell(candidate.shell, `${label}.shell`),
    faceIndex: faceIndex as number,
    barycentric,
    ras: vec3(candidate.ras, `${label}.ras`),
    shellBinding: digest(candidate.shellBinding, `${label}.shellBinding`),
  }
}

function dot(a: Vec3Tuple, b: Vec3Tuple) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function cross(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

function planeFrame(value: unknown, label: string): PlaneFrame {
  const candidate = object(value, label)
  const frame = {
    ...candidate,
    origin: vec3(candidate.origin, `${label}.origin`),
    n: vec3(candidate.n, `${label}.n`),
    u: vec3(candidate.u, `${label}.u`),
    v: vec3(candidate.v, `${label}.v`),
  }
  const uxv = cross(frame.u, frame.v)
  const error = Math.max(
    Math.abs(Math.sqrt(dot(frame.n, frame.n)) - 1),
    Math.abs(Math.sqrt(dot(frame.u, frame.u)) - 1),
    Math.abs(Math.sqrt(dot(frame.v, frame.v)) - 1),
    Math.abs(dot(frame.n, frame.u)),
    Math.abs(dot(frame.n, frame.v)),
    Math.abs(dot(frame.u, frame.v)),
    Math.hypot(uxv[0] - frame.n[0], uxv[1] - frame.n[1], uxv[2] - frame.n[2]),
  )
  if (error > FRAME_TOLERANCE) fail(`${label} must be orthonormal and right-handed (u x v = n).`)
  return frame
}

function planeLocation(value: unknown, label: string): PlaneLocation {
  const candidate = object(value, label)
  const uv = array(candidate.uv, `${label}.uv`)
  if (uv.length !== 2) fail(`${label}.uv must contain two numbers.`)
  return {
    ...candidate,
    uv: [finite(uv[0], `${label}.uv[0]`), finite(uv[1], `${label}.uv[1]`)],
    ras: vec3(candidate.ras, `${label}.ras`),
  }
}

function pointList<T>(value: unknown, label: string, closed: boolean, parse: (item: unknown, itemLabel: string) => T): T[] {
  const items = array(value, label)
  const minimum = closed ? 3 : 2
  if (items.length < minimum) fail(`${label} needs at least ${minimum} points${closed ? ' for a closed loop' : ''}.`)
  if (items.length > ANNOTATION_LIMITS.maxPoints) fail(`${label} has more than ${ANNOTATION_LIMITS.maxPoints} points.`)
  return items.map((item, index) => parse(item, `${label}[${index}]`))
}

function nullableDigest(value: unknown, label: string): string | null {
  return value === null ? null : digest(value, label)
}

function booleanValue(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') fail(`${label} must be true or false.`)
  return value
}

export function parseAnchor(value: unknown, label = 'anchor'): AnnotationAnchor {
  const candidate = object(value, label)
  switch (candidate.type) {
    case 'surfacePoint':
      return { ...candidate, type: 'surfacePoint', point: surfaceLocation(candidate.point, `${label}.point`) }
    case 'surfacePath': {
      const closed = booleanValue(candidate.closed, `${label}.closed`)
      if (candidate.pathRule !== SURFACE_PATH_RULE) fail(`${label}.pathRule must be ${SURFACE_PATH_RULE}.`)
      return {
        ...candidate,
        type: 'surfacePath',
        closed,
        pathRule: SURFACE_PATH_RULE,
        points: pointList(candidate.points, `${label}.points`, closed, surfaceLocation),
      }
    }
    case 'cutPlanePoint':
      return {
        ...candidate,
        type: 'cutPlanePoint',
        frame: planeFrame(candidate.frame, `${label}.frame`),
        point: planeLocation(candidate.point, `${label}.point`),
        volumeBinding: nullableDigest(candidate.volumeBinding, `${label}.volumeBinding`),
        geometryBinding: digest(candidate.geometryBinding, `${label}.geometryBinding`),
      }
    case 'cutPlanePath': {
      const closed = booleanValue(candidate.closed, `${label}.closed`)
      return {
        ...candidate,
        type: 'cutPlanePath',
        closed,
        frame: planeFrame(candidate.frame, `${label}.frame`),
        points: pointList(candidate.points, `${label}.points`, closed, planeLocation),
        volumeBinding: nullableDigest(candidate.volumeBinding, `${label}.volumeBinding`),
        geometryBinding: digest(candidate.geometryBinding, `${label}.geometryBinding`),
      }
    }
    case 'object':
      if (candidate.objectKind === 'region') {
        const regionId = candidate.regionId
        if (!Number.isSafeInteger(regionId) || (regionId as number) < 0 || (regionId as number) > 0xffff) {
          fail(`${label}.regionId must be an integer region id.`)
        }
        return {
          ...candidate,
          type: 'object',
          objectKind: 'region',
          regionId: regionId as number,
          partitionBinding: digest(candidate.partitionBinding, `${label}.partitionBinding`),
        }
      }
      if (candidate.objectKind === 'shell') {
        return {
          ...candidate,
          type: 'object',
          objectKind: 'shell',
          shell: shell(candidate.shell, `${label}.shell`),
          shellBinding: digest(candidate.shellBinding, `${label}.shellBinding`),
        }
      }
      return fail(`${label}.objectKind must be region or shell.`)
    default:
      return fail(`${label}.type must be surfacePoint, surfacePath, cutPlanePoint, cutPlanePath or object.`)
  }
}

function parseComments(value: unknown, label: string): AnnotationComment[] {
  const items = array(value, label)
  if (items.length > ANNOTATION_LIMITS.maxCommentsPerAnnotation) fail(`${label} has too many comments.`)
  const comments = items.map((item, index) => {
    const itemLabel = `${label}[${index}]`
    const candidate = object(item, itemLabel)
    const author = string(candidate.author, `${itemLabel}.author`, ANNOTATION_LIMITS.maxAuthorLength).trim()
    if (!author) fail(`${itemLabel}.author must not be empty.`)
    const text = string(candidate.text, `${itemLabel}.text`, ANNOTATION_LIMITS.maxTextLength)
    if (!text.trim()) fail(`${itemLabel}.text must not be empty.`)
    return {
      ...candidate,
      id: id(candidate.id, `${itemLabel}.id`),
      parentId: candidate.parentId === null ? null : id(candidate.parentId, `${itemLabel}.parentId`),
      author,
      text,
      createdAt: timestamp(candidate.createdAt, `${itemLabel}.createdAt`),
    }
  })
  const byId = new Map<string, AnnotationComment>()
  comments.forEach((comment) => {
    if (byId.has(comment.id)) fail(`${label} contains duplicate comment id ${comment.id}.`)
    byId.set(comment.id, comment)
  })
  comments.forEach((comment) => {
    if (comment.parentId !== null && !byId.has(comment.parentId)) {
      fail(`${label} comment ${comment.id} replies to missing parent ${comment.parentId}.`)
    }
  })
  comments.forEach((comment) => {
    const seen = new Set<string>([comment.id])
    let parentId = comment.parentId
    while (parentId !== null) {
      if (seen.has(parentId)) fail(`${label} contains a reply cycle through ${comment.id}.`)
      seen.add(parentId)
      parentId = byId.get(parentId)?.parentId ?? null
    }
  })
  return comments
}

export function parseAnnotationDocument(value: unknown): AnnotationDocument {
  const candidate = object(value, 'Annotation file')
  if (candidate.schema !== ANNOTATION_SCHEMA) {
    fail(`Annotation file schema must be ${ANNOTATION_SCHEMA}.`)
  }
  const items = array(candidate.annotations, 'annotations')
  if (items.length > ANNOTATION_LIMITS.maxAnnotations) fail('Annotation file has too many annotations.')
  const seen = new Set<string>()
  const annotations = items.map((item, index) => {
    const label = `annotations[${index}]`
    const annotation = object(item, label)
    const annotationId = id(annotation.id, `${label}.id`)
    if (seen.has(annotationId)) fail(`Annotation file contains duplicate annotation id ${annotationId}.`)
    seen.add(annotationId)
    return {
      ...annotation,
      id: annotationId,
      name: string(annotation.name, `${label}.name`, ANNOTATION_LIMITS.maxNameLength),
      createdAt: timestamp(annotation.createdAt, `${label}.createdAt`),
      updatedAt: timestamp(annotation.updatedAt, `${label}.updatedAt`),
      anchor: parseAnchor(annotation.anchor, `${label}.anchor`),
      comments: parseComments(annotation.comments, `${label}.comments`),
    }
  })
  return { ...candidate, schema: ANNOTATION_SCHEMA, annotations }
}

export function emptyAnnotationDocument(): AnnotationDocument {
  return { schema: ANNOTATION_SCHEMA, annotations: [] }
}

export function serializeAnnotationDocument(document: AnnotationDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`
}

export function anchorPointCount(anchor: AnnotationAnchor) {
  if (anchor.type === 'surfacePath' || anchor.type === 'cutPlanePath') return anchor.points.length
  if (anchor.type === 'object') return 0
  return 1
}

export function anchorLabel(anchor: AnnotationAnchor) {
  switch (anchor.type) {
    case 'surfacePoint': return 'Surface point'
    case 'surfacePath': return anchor.closed ? 'Surface loop' : 'Surface path'
    case 'cutPlanePoint': return 'Section point'
    case 'cutPlanePath': return anchor.closed ? 'Section region' : 'Section path'
    case 'object': return anchor.objectKind === 'region' ? 'Region' : 'Wall'
  }
}
