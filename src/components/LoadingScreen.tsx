import { BrandMark } from './BrandMark'

export function LoadingMark({ text }: { text: string }) {
  return <div className="study-model-loading" role="status" aria-live="polite" data-model-loading><BrandMark variant="veil" showTitle={false} animated /><span>{text}</span></div>
}

export function LoadingScreen({ label = 'Opening the model' }: { label?: string } = {}) {
  return (
    <div className="brand-veil brand-veil--blocking" role="status" aria-live="polite">
      <div className="brand-veil__mark"><BrandMark variant="veil" showTitle={false} animated /></div>
      <span className="visually-hidden">{label}</span>
    </div>
  )
}
