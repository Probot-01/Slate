import { describe, it, expect, vi } from 'vitest';
import { serializeStore } from './fileSystem';
import { Editor } from 'tldraw';

describe('fileSystem', () => {
  it('serializeStore excludes draft shapes', () => {
    // Mock the Tldraw editor and store
    const mockSnapshot = {
      store: {
        'shape:confirmed-123': {
          typeName: 'shape',
          type: 'text',
          id: 'shape:confirmed-123',
          x: 0, y: 0
        },
        'shape:draft-456': {
          typeName: 'shape',
          type: 'draft',
          id: 'shape:draft-456',
          status: 'streaming',
          x: 10, y: 10
        },
        'asset:asset-789': {
          typeName: 'asset',
          type: 'image',
          id: 'asset:asset-789'
        }
      }
    };

    const mockEditor = {
      store: {
        getSnapshot: vi.fn().mockReturnValue(mockSnapshot)
      }
    } as unknown as Editor;

    const serialized = serializeStore(mockEditor);
    const parsed = JSON.parse(serialized);

    // Should include confirmed shape
    expect(parsed.store['shape:confirmed-123']).toBeDefined();
    expect(parsed.store['shape:confirmed-123'].type).toBe('text');

    // Should include non-shape records like assets
    expect(parsed.store['asset:asset-789']).toBeDefined();

    // Should NOT include draft shape
    expect(parsed.store['shape:draft-456']).toBeUndefined();
  });
});
