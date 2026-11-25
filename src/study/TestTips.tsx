import type { ReactNode } from 'react'

export function TestTip({id,children,onDismiss,step,of}:{id:string;children:ReactNode;onDismiss?:()=>void;step?:number;of?:number}) {
  return <div className="study-tip" role="note" data-tip={id} data-tip-step={step}><p>{children}</p>
    {onDismiss&&<div className="study-tip__row">{step!==undefined&&of!==undefined&&<small>{step} / {of}</small>}<button type="button" title="Enter" onClick={onDismiss}>Got it</button></div>}</div>
}

export function LeaveTestWarning({onStay,onLeave}:{onStay:()=>void;onLeave:()=>void}) {
  return <div className="shortcut-guide-backdrop" onClick={onStay}>
    <div className="shortcut-guide study-leave-warning" role="alertdialog" aria-modal="true" aria-labelledby="study-leave-title" onClick={e=>e.stopPropagation()}>
      <h2 id="study-leave-title">Leave the test?</h2>
      <p>Your answers are saved, and the Test tab brings you back to them. Please answer from what you have learned, and return to Learn during the test only if you must.</p>
      <div className="study-actions"><button type="button" className="study-primary" autoFocus onClick={onStay}>Stay in the test</button><button type="button" onClick={onLeave}>Go to Learn</button></div>
    </div>
  </div>
}

export function StartDialog({title,children,start,onStart,cancel,onCancel}:{title:string;children:ReactNode;start:string;onStart:()=>void;cancel?:string;onCancel?:()=>void}) {
  return <div className="shortcut-guide-backdrop" onClick={onCancel}>
    <div className="shortcut-guide study-leave-warning study-start-dialog" role="dialog" aria-modal="true" aria-labelledby="study-start-title" onClick={e=>e.stopPropagation()}>
      <h2 id="study-start-title">{title}</h2>
      {children}
      <div className="study-actions"><button type="button" className="study-primary" autoFocus onClick={onStart}>{start}</button>{cancel&&onCancel&&<button type="button" onClick={onCancel}>{cancel}</button>}</div>
    </div>
  </div>
}
