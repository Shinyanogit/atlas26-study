export type UnsavedChoice = 'save' | 'discard' | 'cancel'

export interface PromptChoice<T extends string> {
  id: T
  label: string
  primary?: boolean
}

export function ChoicePrompt<T extends string>({ title, choices, cancel, onChoose }: {
  title: string
  choices: PromptChoice<T>[]
  cancel: T
  onChoose: (choice: T) => void
}) {
  return (
    <div className="unsaved-backdrop" role="presentation" onPointerDown={() => onChoose(cancel)}>
      <div className="unsaved-prompt" role="alertdialog" aria-label={title} onPointerDown={(event) => event.stopPropagation()}>
        <strong>{title}</strong>
        <div>
          {choices.map((choice) => (
            <button key={choice.id} type="button" className={choice.primary ? 'primary-small' : 'text-button'}
              autoFocus={choice.primary} onClick={() => onChoose(choice.id)}>{choice.label}</button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function UnsavedPrompt({ onChoose }: { onChoose: (choice: UnsavedChoice) => void }) {
  return (
    <ChoicePrompt title="Save comments?" cancel="cancel" onChoose={onChoose} choices={[
      { id: 'cancel', label: 'Cancel' },
      { id: 'discard', label: "Don't save" },
      { id: 'save', label: 'Save', primary: true },
    ]} />
  )
}
