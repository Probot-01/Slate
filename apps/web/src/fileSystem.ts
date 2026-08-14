import { Editor } from 'tldraw';

/**
 * Serializes the editor store to JSON.
 * Filters out all shapes of type 'draft' from the serialized snapshot.
 */
export function serializeStore(editor: Editor): string {
  const snapshot = editor.store.serialize();
  const records = { ...snapshot };
  
  // Filter out any 'draft' shapes
  for (const [id, record] of Object.entries(records)) {
    if ((record as any).typeName === 'shape' && (record as any).type === 'draft') {
      delete records[id as keyof typeof records];
    }
  }
  
  return JSON.stringify(records, null, 2);
}

/**
 * Trigger a download of the provided string as a file using anchor fallback.
 */
function downloadBlob(content: string, filename: string) {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Saves the current Tldraw store to a file.
 * Prefers File System Access API if available, falls back to Blob download.
 */
export async function saveToFile(editor: Editor) {
  const jsonContent = serializeStore(editor);
  const defaultFilename = 'slate-document.json';

  if ('showSaveFilePicker' in window) {
    try {
      const handle = await (window as any).showSaveFilePicker({
        suggestedName: defaultFilename,
        types: [{
          description: 'Slate Document',
          accept: { 'application/json': ['.json'] },
        }],
      });
      const writable = await handle.createWritable();
      await writable.write(jsonContent);
      await writable.close();
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error('Save failed:', err);
      }
    }
  } else {
    downloadBlob(jsonContent, defaultFilename);
  }
}

/**
 * Loads a Tldraw store snapshot from a JSON file.
 * Prefers File System Access API if available, falls back to <input type="file">.
 */
export async function loadFromFile(editor: Editor) {
  if ('showOpenFilePicker' in window) {
    try {
      const [handle] = await (window as any).showOpenFilePicker({
        types: [{
          description: 'Slate Document',
          accept: { 'application/json': ['.json'] },
        }],
        multiple: false
      });
      const file = await handle.getFile();
      const content = await file.text();
      loadSnapshot(editor, content);
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error('Load failed:', err);
      }
    }
  } else {
    // Fallback
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = (re) => {
          const content = re.target?.result as string;
          loadSnapshot(editor, content);
        };
        reader.readAsText(file);
      }
    };
    input.click();
  }
}

function loadSnapshot(editor: Editor, content: string) {
  try {
    const parsed = JSON.parse(content);
    editor.loadSnapshot(parsed);
  } catch (err) {
    console.error('Failed to parse snapshot:', err);
  }
}

/**
 * Exports confirmed shapes to an image blob and triggers download.
 * Excludes all draft shapes.
 */
export async function exportCanvas(editor: Editor) {
  // Get all shapes
  const allShapes = editor.getCurrentPageShapes();
  
  // Filter for confirmed shapes only (non-draft)
  const allowlist = allShapes
    .filter(shape => (shape as any).type !== 'draft')
    .map(shape => shape.id);

  if (allowlist.length === 0) {
    alert('No confirmed content to export!');
    return;
  }

  try {
    // Tldraw's editor.toImage calculates bounds based on the shapes passed
    const result = await editor.toImage(allowlist, {
      format: 'png',
      background: true
    });

    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'slate-export.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error('Export failed:', err);
  }
}
