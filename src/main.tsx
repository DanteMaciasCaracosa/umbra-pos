import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { vigilaPantalla } from './utils/pantalla'
import './index.css'

vigilaPantalla()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
