const shortcuts = [
  ['O', 'Open local model'],
  ['B / Home', 'Return to home screen'],
  ['?', 'Show / hide this guide'],
  ['H', 'Hide selection'],
  ['I', 'Isolate selection'],
  ['D', 'Toggle layer dock'],
  ['0', 'Default view'],
  ['F', 'Fit model'],
  ['P', 'Perspective / orthographic'],
  ['A', 'Coordinate axes'],
  ['C', 'Cutting mode'],
  ['↑ / ↓', 'Move cut +z / −z (cutting mode)'],
  ['S', 'Smoothed / source surface'],
  ['X', 'X-ray selection / all if none selected'],
  ['L', 'Surface annotations'],
  ['M', 'Comments: open the selection’s thread, or the list'],
  ['1 / 2', 'Mark a point / draw a line or area'],
  ['Delete', 'Delete the selected comment thread'],
  ['⌘Z / ⌘⇧Z', 'Undo / redo comment edits'],
  ['⌘S / ⌘⇧S', 'Save comments into the .a26p / save as a copy'],
  ['Esc', 'Exit mode / clear selection'],
]

const learnViewerShortcuts = shortcuts.filter(([keys]) => keys !== 'O' && keys !== '⌘S / ⌘⇧S')
  .map(([keys, action]) => [keys, keys === 'B / Home' ? 'Back to Learn' : action] as const)

interface ShortcutGuideProps {
  onClose: () => void
  entries?: readonly (readonly [string, string])[]
  footer?: string
  fromLearn?: boolean
}

export function ShortcutGuide({ onClose, entries, footer, fromLearn = false }: ShortcutGuideProps) {
  return (
    <div className="shortcut-guide-backdrop" role="presentation" onPointerDown={onClose}>
      <div
        className="shortcut-guide"
        role="dialog"
        aria-label="Keyboard shortcuts"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="shortcut-guide__header">
          <strong>Keyboard shortcuts</strong>
          <span>press ? or click outside to close</span>
        </div>
        <div className="shortcut-guide__grid">
          {(entries ?? (fromLearn ? learnViewerShortcuts : shortcuts)).map(([keys, action]) => (
            <div key={keys}>
              <kbd>{keys}</kbd>
              <span>{action}</span>
            </div>
          ))}
        </div>
        <p>{footer ?? 'Selection: click to replace · Shift-click to add/remove · right-click for actions'}</p>
      </div>
    </div>
  )
}
