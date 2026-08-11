import { useState } from 'react'
import { Tldraw, useEditor, useValue } from 'tldraw'
import 'tldraw/tldraw.css'
import './index.css'
import { MetricsPanel } from './metrics/MetricsPanel'

/*
 * Default tldraw shortcuts verified and active:
 * - Undo: Cmd/Ctrl + Z
 * - Redo: Cmd/Ctrl + Shift + Z
 * - Delete: Backspace / Delete
 * - Tool switching: 
 *   - V (Select)
 *   - D (Draw)
 *   - E (Eraser)
 */

function TopToolbar({ toggleMetrics }: { toggleMetrics: () => void }) {
  const editor = useEditor()
  
  // useValue tracks changes reactively for tldraw state
  const currentToolId = useValue('tool', () => editor.getCurrentToolId(), [editor])
  const zoomLevel = useValue('zoom', () => editor.getZoomLevel(), [editor])

  return (
    <div style={{
      position: 'absolute',
      top: 12,
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 500, // ensure it sits above tldraw UI
      display: 'flex',
      gap: '16px',
      padding: '8px 16px',
      background: '#ffffff',
      borderRadius: '8px',
      boxShadow: '0 2px 10px rgba(0,0,0,0.1)',
      alignItems: 'center',
      fontFamily: 'system-ui, sans-serif',
      fontSize: '14px',
      pointerEvents: 'auto'
    }}>
      <div>Tool: <strong style={{ textTransform: 'capitalize' }}>{currentToolId}</strong></div>
      <div>Zoom: <strong>{Math.round(zoomLevel * 100)}%</strong></div>
      <button 
        onClick={toggleMetrics} 
        style={{ 
          cursor: 'pointer', 
          padding: '4px 8px',
          background: '#f0f0f0',
          border: '1px solid #ddd',
          borderRadius: '4px'
        }}
      >
        Metrics
      </button>
    </div>
  )
}

function App() {
  const [metricsOpen, setMetricsOpen] = useState(false)

  return (
    <div style={{ display: 'flex', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      <div style={{ flexGrow: 1, position: 'relative' }}>
        <Tldraw persistenceKey="slate-canvas-store">
          <TopToolbar toggleMetrics={() => setMetricsOpen(prev => !prev)} />
        </Tldraw>
      </div>
      
      {metricsOpen && (
        <MetricsPanel />
      )}
    </div>
  )
}

export default App
