import { createContext, useContext, useEffect, useRef } from 'react'
import { explainApiError } from '../apiErrors'

export type Popup = {
  title: string
  message: string
  tone?: 'info' | 'warning' | 'error' | 'success'
  action?: { label: string; onClick: () => void }
}

export const PopupContext = createContext<((popup: Popup) => void) | null>(null)

export function usePopup() {
  const showPopup = useContext(PopupContext)
  if (!showPopup) throw new Error('usePopup requires PopupProvider')
  return showPopup
}

export function useErrorPopup(error: string, title: string) {
  const showPopup = usePopup()
  const previous = useRef('')
  useEffect(() => {
    if (error && previous.current !== error) showPopup(explainApiError(new Error(error), title))
    previous.current = error
  }, [error, title, showPopup])
}
