import { useMemo, useRef } from 'react'
import { useFrame, type ThreeElements, type ThreeEvent } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import { anchorStatus } from '../annotations/bindings'
import { anchorLabel, type Annotation, type SurfaceLocation, type Vec3Tuple } from '../annotations/schema'
import type { DragKind } from '../annotations/store'
import { useAnnotationStore, type MarkupDraft } from '../annotations/store'
import { faceNormal, planePoint, surfaceLocationPoint } from '../annotations/surface'
import { smoothPositions } from '../geometry/wallRenderGeometry'
import { useAtlasStore, wallSmoothingEnabled } from '../store'
import type { ShellKey, ViewerGeometry } from '../types'

const ANNOTATION_COLOR = '#FACC15'
const ANNOTATION_SELECTED_COLOR = '#22D3EE'
const SURFACE_LIFT_MM = 0.6

type DisplayPositions = Record<ShellKey, ArrayLike<number>> & { center: Vec3Tuple }

function useDisplayPositions(geometry: ViewerGeometry, smoothing: boolean): DisplayPositions {
  return useMemo(() => {
    const shells = geometry.shells
    const center: Vec3Tuple = [0, 0, 0]
    let count = 0
    ;(['lvfw', 'ivs', 'rvfw'] as const).forEach((key) => {
      const values = shells[key].positions
      for (let index = 0; index < values.length; index += 3) {
        center[0] += values[index]; center[1] += values[index + 1]; center[2] += values[index + 2]; count += 1
      }
    })
    if (count > 0) { center[0] /= count; center[1] /= count; center[2] /= count }
    return smoothing
      ? { lvfw: smoothPositions(shells.lvfw), ivs: smoothPositions(shells.ivs), rvfw: smoothPositions(shells.rvfw), center }
      : { lvfw: shells.lvfw.positions, ivs: shells.ivs.positions, rvfw: shells.rvfw.positions, center }
  }, [geometry, smoothing])
}

function surfaceDisplayPoint(geometry: ViewerGeometry, positions: DisplayPositions, location: SurfaceLocation): Vec3Tuple {
  const shell = geometry.shells[location.shell]
  const point = surfaceLocationPoint(positions[location.shell], shell.faces, location.faceIndex, location.barycentric)
  const normal = faceNormal(positions[location.shell], shell.faces, location.faceIndex)
  const { center } = positions
  if (normal[0] * (point[0] - center[0]) + normal[1] * (point[1] - center[1]) + normal[2] * (point[2] - center[2]) < 0) {
    normal[0] = -normal[0]; normal[1] = -normal[1]; normal[2] = -normal[2]
  }
  return [point[0] + normal[0] * SURFACE_LIFT_MM, point[1] + normal[1] * SURFACE_LIFT_MM, point[2] + normal[2] * SURFACE_LIFT_MM]
}

function annotationDisplayPoints(
  annotation: Pick<Annotation, 'anchor'>,
  geometry: ViewerGeometry,
  positions: DisplayPositions,
): { points: Vec3Tuple[]; closed: boolean } {
  const anchor = annotation.anchor
  switch (anchor.type) {
    case 'surfacePoint':
      return { points: [surfaceDisplayPoint(geometry, positions, anchor.point)], closed: false }
    case 'surfacePath':
      return { points: anchor.points.map((point) => surfaceDisplayPoint(geometry, positions, point)), closed: anchor.closed }
    case 'cutPlanePoint':
      return { points: [planePoint(anchor.frame, anchor.point.uv)], closed: false }
    case 'cutPlanePath':
      return { points: anchor.points.map((point) => planePoint(anchor.frame, point.uv)), closed: anchor.closed }
    case 'object':
      return { points: [], closed: false }
  }
}

function draftDisplayPoints(draft: MarkupDraft, geometry: ViewerGeometry, positions: DisplayPositions): Vec3Tuple[] {
  return draft.kind === 'surface'
    ? draft.points.map((point) => surfaceDisplayPoint(geometry, positions, point))
    : draft.points.map((point) => planePoint(draft.frame, point.uv))
}

function Marker({ point, color, radius, onOpen }: {
  point: Vec3Tuple
  color: string
  radius: number
  onOpen?: (x: number, y: number) => void
}) {
  return (
    <>
      <mesh position={point} renderOrder={40} raycast={onOpen ? undefined : () => null}
        onClick={onOpen ? (event) => { event.stopPropagation(); onOpen(event.nativeEvent.clientX, event.nativeEvent.clientY) } : undefined}>
        <sphereGeometry args={[radius, 14, 10]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={point} renderOrder={41} raycast={() => null}>
        <sphereGeometry args={[radius, 14, 10]} />
        <meshBasicMaterial color={color} depthTest={false} depthWrite={false} transparent opacity={0.28} />
      </mesh>
    </>
  )
}

type GrabHandlers = Pick<ThreeElements['mesh'], 'onPointerDown' | 'onPointerOver' | 'onPointerOut'>

function Handle({ point, radius, color, handlers }: {
  point: Vec3Tuple
  radius: number
  color: string
  handlers: GrabHandlers
}) {
  return (
    <mesh position={point} renderOrder={42} {...handlers}>
      <sphereGeometry args={[radius, 16, 12]} />
      <meshBasicMaterial color={color} depthTest={false} />
    </mesh>
  )
}

function Polyline({ points, closed, color, dashed = false, grab }: {
  points: Vec3Tuple[]
  closed: boolean
  color: string
  dashed?: boolean

  grab?: GrabHandlers
}) {
  if (points.length < 2) return null
  const path = (closed ? [...points, points[0]] : points).map((point) => new THREE.Vector3(...point))
  return (
    <>
      <Line points={path} color={color} lineWidth={grab ? 4 : 2.4} dashed={dashed} dashSize={1.6} gapSize={1.1}
        renderOrder={39} {...(grab ?? { raycast: () => null })} />
      <Line points={path} color={color} lineWidth={1.6} dashed={dashed} dashSize={1.6} gapSize={1.1}
        depthTest={false} depthWrite={false} transparent opacity={0.25} renderOrder={39} raycast={() => null} />
    </>
  )
}

export function AnnotationLayer({ geometry }: { geometry: ViewerGeometry }) {
  const smoothing = useAtlasStore(wallSmoothingEnabled)
  const annotations = useAnnotationStore((state) => state.document.annotations)
  const bindings = useAnnotationStore((state) => state.bindings)
  const selectedId = useAnnotationStore((state) => state.selectedId)
  const draft = useAnnotationStore((state) => state.draft)
  const openThread = useAnnotationStore((state) => state.openThread)
  const drag = useAnnotationStore((state) => state.drag)
  const dragPreview = useAnnotationStore((state) => state.dragPreview)
  const positions = useDisplayPositions(geometry, smoothing)

  const drawn = useMemo(() => annotations.flatMap((annotation, index) => {
    if (anchorStatus(annotation.anchor, bindings, geometry).state !== 'bound') return []
    const shown = drag?.id === annotation.id && dragPreview ? { ...annotation, anchor: dragPreview } : annotation
    const display = annotationDisplayPoints(shown, geometry, positions)
    return display.points.length > 0 ? [{ annotation: shown, number: index + 1, ...display }] : []
  }), [annotations, bindings, drag, dragPreview, geometry, positions])
  const draftPoints = useMemo(
    () => draft ? draftDisplayPoints(draft, geometry, positions) : [],
    [draft, geometry, positions],
  )
  const diagonal = useMemo(() => {
    const box = new THREE.Box3()
    ;(['lvfw', 'ivs', 'rvfw'] as const).forEach((key) => {
      const values = geometry.shells[key].positions
      for (let index = 0; index < values.length; index += 3) {
        box.expandByPoint(new THREE.Vector3(values[index], values[index + 1], values[index + 2]))
      }
    })
    return box.getSize(new THREE.Vector3()).length()
  }, [geometry])
  const radius = Math.max(0.5, diagonal * 0.0045)

  const groupRef = useRef<THREE.Group>(null)
  const labelElements = useRef(new Map<string, HTMLButtonElement>())
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const lastCheck = useRef(-Infinity)
  useFrame(({ camera, clock, scene }) => {
    const group = groupRef.current
    if (!group || clock.elapsedTime - lastCheck.current < 0.08) return
    lastCheck.current = clock.elapsedTime
    const occluders: THREE.Object3D[] = []
    scene.traverse((object) => { if (object instanceof THREE.Mesh && object.userData.annotationOccluder === true) occluders.push(object) })
    const origin = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)
    drawn.forEach(({ annotation, points }) => {
      const element = labelElements.current.get(annotation.id)
      if (!element) return
      if (annotation.id === selectedId) { element.style.visibility = 'visible'; return }
      const target = group.localToWorld(new THREE.Vector3(...points[0]))
      const distance = origin.distanceTo(target)
      raycaster.set(origin, target.clone().sub(origin).normalize())
      raycaster.far = distance
      const blocked = raycaster.intersectObjects(occluders, false).some((hit) => hit.distance < distance - 0.3)
      element.style.visibility = blocked ? 'hidden' : 'visible'
    })
  })

  const grabHandlers = (annotation: Annotation, kind: DragKind): GrabHandlers => ({
    onPointerDown: (event: ThreeEvent<PointerEvent>) => {
      if (event.button !== 0 || !groupRef.current) return
      event.stopPropagation()
      const grab = groupRef.current.worldToLocal(event.point.clone())
      const store = useAnnotationStore.getState()
      store.beginDrag({ id: annotation.id, kind, grab: [grab.x, grab.y, grab.z], original: annotation.anchor })
      const release = () => {
        window.removeEventListener('pointerup', release)
        useAnnotationStore.getState().endDrag()
        document.body.style.cursor = ''
      }
      window.addEventListener('pointerup', release)
      document.body.style.cursor = 'grabbing'
    },
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation()
      useAnnotationStore.getState().setHandleHover(true)
      if (!useAnnotationStore.getState().drag) document.body.style.cursor = kind === 'move' ? 'grab' : 'ew-resize'
    },
    onPointerOut: () => {
      useAnnotationStore.getState().setHandleHover(false)
      if (!useAnnotationStore.getState().drag) document.body.style.cursor = ''
    },
  })

  return (
    <group ref={groupRef}>
      {drawn.map(({ annotation, points, closed }) => {
        const selected = annotation.id === selectedId
        const color = selected ? ANNOTATION_SELECTED_COLOR : ANNOTATION_COLOR
        const open = (x: number, y: number) => openThread(annotation.id, { x, y })
        const anchor = annotation.anchor
        const editable = selected && (anchor.type === 'surfacePoint' || anchor.type === 'surfacePath')
        const openLine = editable && anchor.type === 'surfacePath' && !anchor.closed
        return (
          <group key={annotation.id}>
            <Polyline points={points} closed={closed} color={color}
              grab={editable && anchor.type === 'surfacePath' ? grabHandlers(annotation, 'move') : undefined} />
            {editable && anchor.type === 'surfacePoint'
              ? <Handle point={points[0]} radius={radius * 1.3} color={color} handlers={grabHandlers(annotation, 'move')} />
              : <Marker point={points[0]} color={color} radius={radius} onOpen={open} />}
            {openLine && (
              <>
                <Handle point={points[0]} radius={radius * 1.2} color="#FFFFFF" handlers={grabHandlers(annotation, 'start')} />
                <Handle point={points[points.length - 1]} radius={radius * 1.2} color="#FFFFFF" handlers={grabHandlers(annotation, 'end')} />
              </>
            )}
            {}
            <Html position={points[0]} zIndexRange={[9, 5]} style={{ pointerEvents: 'auto' }}>
              {}
              <button type="button" className={`annotation-pin ${selected ? 'is-selected' : ''}`}
                ref={(element) => {
                  if (element) labelElements.current.set(annotation.id, element)
                  else labelElements.current.delete(annotation.id)
                }}
                onPointerDown={(event) => event.stopPropagation()}
                onPointerUp={(event) => event.stopPropagation()}
                onClick={(event) => { event.stopPropagation(); open(event.clientX, event.clientY) }}>
                {annotation.name || anchorLabel(annotation.anchor)}
                {annotation.comments.length > 0 && <small>{annotation.comments.length}</small>}
              </button>
            </Html>
          </group>
        )
      })}
      {draftPoints.length > 0 && (
        <Polyline points={draftPoints} closed={false} color={ANNOTATION_SELECTED_COLOR} />
      )}
    </group>
  )
}
