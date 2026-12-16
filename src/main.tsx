import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// No StrictMode: its double mount tears down the mesh WebGPU canvas context while the second mount is still
// using it (the orb stayed blank on dev). Production never double-mounts; this keeps dev identical.
createRoot(document.getElementById('root')!).render(<App />)
