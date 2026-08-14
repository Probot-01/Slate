import { useState, useEffect } from 'react'
import { Tldraw, useEditor, useValue } from 'tldraw'
import 'tldraw/tldraw.css'
import './index.css'
import { MetricsPanel } from './metrics/MetricsPanel'
import { saveToFile, loadFromFile, exportCanvas } from './fileSystem'
import { attachEventLogger } from './timeLens/EventLogger'
import { TimeLensUI } from './timeLens/TimeLensUI'
import type { RegionBounds } from './timeLens/reducer'
import { SelectTool } from 'tldraw'
import { LassoBrushing } from './timeLens/LassoBrushing'
import { LassoBrushOverlay } from './timeLens/LassoBrushOverlay'
import { AiRequestTrigger } from './timeLens/AiRequestTrigger'
import { runAiPipeline } from './timeLens/aiPipeline'
import { DraftShapeUtil } from './shapes/DraftShape'
import { ConfirmedContentShapeUtil } from './shapes/ConfirmedContentShape'

// Patch Tldraw's SelectTool to use our freehand LassoBrushing state
const originalChildren = SelectTool.children;
SelectTool.children = function() {
  const children = originalChildren.call(this);
  const brushingIndex = children.findIndex(c => c.id === 'brushing');
  if (brushingIndex !== -1) {
    children[brushingIndex] = LassoBrushing;
  }
  return children;
}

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

function TopToolbar({ toggleMetrics, onTimeLens }: {
  toggleMetrics: () => void
  onTimeLens: () => void
}) {
  const editor = useEditor()
  
  // Attach the event logger once per editor instance
  useEffect(() => {
    return attachEventLogger(editor);
  }, [editor]);

  // useValue tracks changes reactively for tldraw state
  const currentToolId = useValue('tool', () => editor.getCurrentToolId(), [editor])
  const zoomLevel = useValue('zoom', () => editor.getZoomLevel(), [editor])

  const btnBase: React.CSSProperties = {
    cursor: 'pointer',
    padding: '5px 10px',
    background: 'var(--paper)',
    border: '1px solid rgba(107,107,117,0.3)',
    borderRadius: '4px',
    color: 'var(--ink)',
    fontFamily: 'var(--font-ui)',
    fontSize: '13px',
    fontWeight: 500,
    lineHeight: 1,
    transition: 'background 120ms, border-color 120ms',
  }

  const divider = <div style={{ width: '1px', height: '20px', background: 'rgba(107,107,117,0.2)', flexShrink: 0 }} />

  return (
    <div style={{
      position: 'absolute',
      top: 10,
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 500,
      display: 'flex',
      gap: '8px',
      padding: '6px 14px',
      background: 'rgba(250,250,248,0.88)',
      backdropFilter: 'blur(10px)',
      WebkitBackdropFilter: 'blur(10px)',
      borderRadius: '8px',
      border: '1px solid rgba(107,107,117,0.15)',
      boxShadow: '0 1px 6px rgba(0,0,0,0.06)',
      alignItems: 'center',
      fontFamily: 'var(--font-ui)',
      fontSize: '13px',
      color: 'var(--graphite)',
      pointerEvents: 'auto'
    }}>
      <div>Tool: <strong style={{ textTransform: 'capitalize', color: 'var(--ink)' }}>{currentToolId}</strong></div>
      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{Math.round(zoomLevel * 100)}%</div>
      
      {divider}
      
      <button className="tl-focus-ring" onClick={() => saveToFile(editor)} style={btnBase}>Save</button>
      <button className="tl-focus-ring" onClick={() => loadFromFile(editor)} style={btnBase}>Load</button>
      <button className="tl-focus-ring" onClick={() => exportCanvas(editor)} style={btnBase}>Export</button>
      
      {divider}
      <button
        id="ask-ai-btn"
        className="tl-focus-ring"
        title="Press Ctrl+Enter to trigger AI"
        onClick={() => runAiPipeline(editor)}
        style={{
          ...btnBase,
          background: 'var(--slate)',
          color: '#fff',
          border: '1px solid var(--slate)',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          gap: '5px',
        }}
      >
        ✦ Ask AI <span style={{ fontSize: '10px', opacity: 0.7, background: 'rgba(255,255,255,0.15)', padding: '1px 4px', borderRadius: '3px' }}>⌘↵</span>
      </button>

      {divider}
      <button
        className="tl-focus-ring"
        onClick={onTimeLens}
        style={{
          ...btnBase,
          color: 'var(--slate)',
          border: '1px solid var(--slate)',
          background: 'transparent',
        }}
      >
        ◷ Time-Lens
      </button>

      {divider}
      <button className="tl-focus-ring" onClick={toggleMetrics} style={btnBase}>
        Metrics
      </button>
    </div>
  )
}

function App() {
  const [metricsOpen, setMetricsOpen] = useState(false)
  const [timeLensRegion, setTimeLensRegion] = useState<RegionBounds | null>(null);
  const [editor, setEditor] = useState<any>(null);

  // Keyboard shortcut Ctrl+T
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 't') {
        e.preventDefault();
        if (editor) activateTimeLens(editor);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editor]);

  const activateTimeLens = (ed: any) => {
    const selection = ed.getSelectedShapeIds();
    if (selection.length > 0) {
      const bounds = ed.getSelectionPageBounds();
      if (bounds) {
        setTimeLensRegion({ x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h });
      }
    } else {
      alert("Please select a region with the lasso tool first to use Time-Lens.");
    }
  };

  const handleSetEditor = (ed: any) => {
    setEditor(ed);
    // Expose globally so DraftShape accept/discard buttons can reach editor APIs
    (window as any).__slateEditor = ed;
  };

  return (
    <div style={{ display: 'flex', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      <div style={{ flexGrow: 1, position: 'relative' }}>
        <Tldraw persistenceKey="slate-canvas-store" onMount={handleSetEditor} shapeUtils={[DraftShapeUtil, ConfirmedContentShapeUtil]} components={{ InFrontOfTheCanvas: LassoBrushOverlay, Brush: () => null }}>
          <AiRequestTrigger />
          <TopToolbar
            toggleMetrics={() => setMetricsOpen(prev => !prev)}
            onTimeLens={() => editor && activateTimeLens(editor)}
          />
          {timeLensRegion && (
            <TimeLensUI region={timeLensRegion} onExit={() => setTimeLensRegion(null)} />
          )}
        </Tldraw>
      </div>
      
      <MetricsPanel open={metricsOpen} />
    </div>
  )
}

export default App
