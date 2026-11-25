export const CUT_KEY_STEP_MM = 1
export const CUT_KEY_LARGE_STEP_MM = 5
export const CUT_KEY_REPEAT_MM_PER_SECOND = 30
export const CUT_KEY_LARGE_REPEAT_MM_PER_SECOND = 150

const MAX_KEYBOARD_FRAME_DELTA_MS = 50
const EDITABLE_SHORTCUT_TARGET = 'input, textarea, select, [contenteditable="true"]'

export interface CutKeyboardState {
  cuttingMode: boolean
  cutOffset: number
  setCutOffset: (offset: number) => void
}

export interface CutKeyboardEvent {
  key: string
  shiftKey: boolean
  repeat: boolean
}

export type CutKeyboardRoute = 'cut' | 'ignore-repeat' | 'other'

export function isCutMovementKey(key: string) {
  const normalized = key.toLowerCase()
  return normalized === 'arrowup'
    || normalized === 'arrowdown'
    || normalized === 'pageup'
    || normalized === 'pagedown'
}

export function isEditableShortcutTarget(target: EventTarget | null) {
  return target instanceof Element && target.closest(EDITABLE_SHORTCUT_TARGET) !== null
}

function cutKeyboardMotion(key: string, shiftKey = false) {
  const normalized = key.toLowerCase()
  const direction = normalized === 'arrowup' || normalized === 'pageup'
    ? 1
    : normalized === 'arrowdown' || normalized === 'pagedown'
      ? -1
      : 0
  const large = shiftKey || normalized === 'pageup' || normalized === 'pagedown'
  return { normalized, direction, large }
}

export function applyCutKeyboardStep(
  state: CutKeyboardState,
  key: string,
  shiftKey = false,
) {
  if (!state.cuttingMode) return false
  const { direction, large } = cutKeyboardMotion(key, shiftKey)
  if (direction === 0) return false
  state.setCutOffset(
    state.cutOffset + direction * (large ? CUT_KEY_LARGE_STEP_MM : CUT_KEY_STEP_MM),
  )
  return true
}

export function routeCutKeyboardEvent(
  state: CutKeyboardState,
  event: CutKeyboardEvent,
): CutKeyboardRoute {
  if (event.repeat && !isCutMovementKey(event.key)) return 'ignore-repeat'
  return state.cuttingMode && isCutMovementKey(event.key) ? 'cut' : 'other'
}

interface CutKeyboardFrameScheduler {
  request: (callback: FrameRequestCallback) => number
  cancel: (handle: number) => void
}

export function createCutKeyboardScrubber(
  getState: () => CutKeyboardState,
  scheduler: CutKeyboardFrameScheduler = {
    request: (callback) => window.requestAnimationFrame(callback),
    cancel: (handle) => window.cancelAnimationFrame(handle),
  },
) {
  let active: ReturnType<typeof cutKeyboardMotion> | null = null
  let frameHandle: number | null = null
  let previousTimestamp: number | null = null

  const stop = () => {
    active = null
    previousTimestamp = null
    if (frameHandle !== null) scheduler.cancel(frameHandle)
    frameHandle = null
  }

  const tick = (timestamp: number) => {
    frameHandle = null
    const motion = active
    const state = getState()
    if (!motion || !state.cuttingMode) {
      stop()
      return
    }

    if (previousTimestamp !== null) {
      const elapsedMs = Math.max(
        0,
        Math.min(MAX_KEYBOARD_FRAME_DELTA_MS, timestamp - previousTimestamp),
      )
      const speed = motion.large
        ? CUT_KEY_LARGE_REPEAT_MM_PER_SECOND
        : CUT_KEY_REPEAT_MM_PER_SECOND
      if (elapsedMs > 0) {
        state.setCutOffset(state.cutOffset + motion.direction * speed * elapsedMs / 1000)
      }
    }
    previousTimestamp = timestamp
    frameHandle = scheduler.request(tick)
  }

  const keyDown = (state: CutKeyboardState, event: CutKeyboardEvent): CutKeyboardRoute => {
    const route = routeCutKeyboardEvent(state, event)
    if (route !== 'cut') return route

    const motion = cutKeyboardMotion(event.key, event.shiftKey)
    const beginsScrub = active?.normalized !== motion.normalized
    active = motion
    if (beginsScrub) applyCutKeyboardStep(state, event.key, event.shiftKey)
    if (frameHandle === null) frameHandle = scheduler.request(tick)
    return 'cut'
  }

  const keyUp = (key: string) => {
    if (active?.normalized === key.toLowerCase()) stop()
  }

  return { keyDown, keyUp, cancel: stop }
}
