import { useEffect, useRef } from 'react'
import { Scissors } from 'lucide-react'
import { useAtlasStore } from '../store'

function formatOffset(value: number) {
  const normalized = Math.abs(value) < 0.05 ? 0 : value
  return `${normalized >= 0 ? '+' : ''}${normalized.toFixed(1)} mm`
}

export function CuttingControl() {
  const cuttingMode = useAtlasStore((state) => state.cuttingMode)
  const cutOffsetMin = useAtlasStore((state) => state.cutOffsetMin)
  const cutOffsetMax = useAtlasStore((state) => state.cutOffsetMax)
  const inputRef = useRef<HTMLInputElement>(null)
  const valueRef = useRef<HTMLOutputElement>(null)

  useEffect(() => {
    if (!cuttingMode) return
    const sync = (offset: number) => {
      if (inputRef.current) inputRef.current.value = String(offset)
      if (valueRef.current) valueRef.current.textContent = formatOffset(offset)
    }
    sync(useAtlasStore.getState().cutOffset)
    return useAtlasStore.subscribe((state) => state.cutOffset, sync)
  }, [cutOffsetMin, cutOffsetMax, cuttingMode])

  if (!cuttingMode) return null

  const initialOffset = useAtlasStore.getState().cutOffset
  return (
    <div className="cutting-control" role="group" aria-label="Cut plane position">
      <div className="cutting-control__heading">
        <Scissors aria-hidden="true" />
        <strong>Axial cut</strong>
        <output ref={valueRef}>{formatOffset(initialOffset)}</output>
      </div>
      <div className="cutting-control__range" aria-hidden="true">
        <span>+{cutOffsetMax.toFixed(1)}</span>
        <span>+z</span>
        <span>{cutOffsetMin.toFixed(1)}</span>
      </div>
      <input
        ref={inputRef}
        type="range"
        min={cutOffsetMin}
        max={cutOffsetMax}
        step={0.1}
        defaultValue={initialOffset}
        aria-label="Signed cut offset in millimetres; maximum plus z at top"
        onInput={(event) => useAtlasStore.getState().setCutOffset(event.currentTarget.valueAsNumber)}
      />
      <small>mm</small>
    </div>
  )
}
