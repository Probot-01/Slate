import { useEditor, useValue } from 'tldraw';
import { lassoPointsSignal } from './LassoBrushing';

export function LassoBrushOverlay() {
  const editor = useEditor();
  const points = useValue('lassoPoints', () => lassoPointsSignal.get(), [lassoPointsSignal]);
  
  if (!points || points.length < 2) return null;

  // Render SVG polygon using screen coordinates
  const pathData = `M ${points.map(p => {
    // Project page coordinates to screen coordinates so the SVG renders perfectly 
    // over the canvas, matching the camera's zoom and pan.
    const sp = editor.pageToScreen(p);
    return `${sp.x},${sp.y}`;
  }).join(' L ')} Z`;

  return (
    <svg 
      style={{ 
        position: 'absolute', 
        top: 0, 
        left: 0, 
        width: '100%', 
        height: '100%', 
        pointerEvents: 'none', 
        zIndex: 9999 
      }}
    >
      <path 
        d={pathData} 
        fill="rgba(50, 150, 255, 0.1)" 
        stroke="rgba(50, 150, 255, 0.8)" 
        strokeWidth={1.5} 
        strokeDasharray="4,4" 
      />
    </svg>
  );
}
