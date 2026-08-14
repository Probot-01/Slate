/**
 * AiRequestTrigger — side-effect component that mounts inside <Tldraw>.
 * Sets up the idle timer and Cmd/Ctrl+Enter keyboard shortcut.
 * All pipeline logic lives in aiPipeline.ts.
 *
 * This file exports ONLY a React component so React Fast Refresh works correctly.
 */
import { useEffect, useRef, useCallback } from 'react';
import { useEditor } from 'tldraw';
import { runAiPipeline, recentShapeIds } from './aiPipeline';

// Idle delay in ms — Decision Log entry 11
const IDLE_DELAY_MS = 1200;

// The idle timer has been disabled because it caused runaway loop requests.
// Using an explicit trigger (Ctrl+Enter) provides better control.
const ENABLE_IDLE_TIMER = false;

export function AiRequestTrigger() {
  const editor = useEditor();
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const trigger = useCallback(() => runAiPipeline(editor), [editor]);

  useEffect(() => {
    const clearTimer = () => {
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    const resetTimer = () => {
      clearTimer();
      if (ENABLE_IDLE_TIMER) {
        idleTimerRef.current = setTimeout(trigger, IDLE_DELAY_MS);
      }
    };

    // Keyboard shortcut: Cmd/Ctrl + Enter
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        clearTimer();
        trigger();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    // Store listener — reset idle timer whenever a non-draft shape changes
    const unsubscribe = editor.store.listen((history) => {
      let hasInkChange = false;

      // Track any new shapes created since the last trigger
      Object.values(history.changes.added).forEach(r => {
        if (r.typeName === 'shape' && (r as any).type !== 'draft') {
          hasInkChange = true;
          recentShapeIds.add(r.id);
        }
      });

      // Track any shapes modified since the last trigger
      Object.values(history.changes.updated).forEach(([, r]) => {
        if (r.typeName === 'shape' && (r as any).type !== 'draft') {
          hasInkChange = true;
          recentShapeIds.add(r.id);
        }
      });
      
      if (hasInkChange) resetTimer();
    });

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unsubscribe();
      clearTimer();
    };
  }, [editor, trigger]);

  return null;
}
