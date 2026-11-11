import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthGate } from './auth/AuthGate'
import { PopupProvider } from './components/PopupProvider'

import './themes/themes.css'


createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PopupProvider><AuthGate><App /></AuthGate></PopupProvider>
  </StrictMode>,
)
