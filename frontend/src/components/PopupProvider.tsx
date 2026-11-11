import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import './popups.css'
import { PopupContext } from './popupContext'
import type { Popup } from './popupContext'

export function PopupProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Popup[]>([])
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const active = queue[0]
  const showPopup = useCallback((popup: Popup) => setQueue(previous => [...previous, popup]), [])
  const dismiss = () => setQueue(previous => previous.slice(1))

  useEffect(() => {
    const element = dialog.current
    if (active && element && !element.open) element.showModal()
    if (!active && element?.open) element.close()
  }, [active])

  const Icon = active?.tone === 'success' ? CheckCircle2
    : active?.tone === 'warning' ? AlertTriangle
    : active?.tone === 'error' ? AlertCircle : Info

  return <PopupContext.Provider value={showPopup}>
    {children}
    <dialog ref={dialog} className="mimo-popup" aria-labelledby={titleId}
      aria-describedby={descriptionId} onCancel={event => { event.preventDefault(); dismiss() }}>
      {active && <>
        <button type="button" className="mimo-popup-close" aria-label="Close notification" onClick={dismiss}><X size={18} /></button>
        <div className="mimo-popup-icon"><Icon size={25} aria-hidden="true" /></div>
        <p className="mimo-popup-eyebrow">mimo · {active.tone === 'warning' ? 'A quick heads-up' : active.tone === 'error' ? 'Something needs attention' : active.tone === 'success' ? 'All set' : 'Good to know'}</p>
        <h2 id={titleId}>{active.title}</h2>
        <p id={descriptionId} className="mimo-popup-message">{active.message}</p>
        <div className="mimo-popup-actions">
          <button type="button" className={active.action ? 'mimo-popup-secondary' : 'mimo-popup-primary'} autoFocus onClick={dismiss}>{active.action ? 'Close' : 'Got it'}</button>
          {active.action && <button type="button" className="mimo-popup-primary" onClick={() => { dismiss(); active.action?.onClick() }}>{active.action.label}</button>}
        </div>
      </>}
    </dialog>
  </PopupContext.Provider>
}
