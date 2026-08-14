import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RequestManager } from './requestManager';

describe('RequestManager', () => {
  let reqManager: RequestManager;
  let statusUpdateSpy: any;

  beforeEach(() => {
    vi.restoreAllMocks();
    statusUpdateSpy = vi.fn();
    reqManager = new RequestManager(statusUpdateSpy);
    
    // Mock fetch to prevent actual network calls for the termination ping
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  it('detects overlap and supersedes the older request', () => {
    // Req 1: top left corner
    const c1 = reqManager.registerRequest('req_1', { x: 0, y: 0, w: 100, h: 100 }, 'shape_1');
    expect(c1.signal.aborted).toBe(false);

    // Req 2: far away, no overlap
    const c2 = reqManager.registerRequest('req_2', { x: 500, y: 500, w: 100, h: 100 }, 'shape_2');
    expect(c2.signal.aborted).toBe(false);
    expect(c1.signal.aborted).toBe(false);

    // Req 3: overlaps with Req 1
    const c3 = reqManager.registerRequest('req_3', { x: 50, y: 50, w: 100, h: 100 }, 'shape_3');
    
    // Req 1 should be aborted and superseded
    expect(c1.signal.aborted).toBe(true);
    expect(statusUpdateSpy).toHaveBeenCalledWith('shape_1', 'superseded');
    
    // Req 2 should be untouched
    expect(c2.signal.aborted).toBe(false);
    
    // Req 3 should be active
    expect(c3.signal.aborted).toBe(false);

    // Termination ping sent to server
    expect(global.fetch).toHaveBeenCalledWith('/request/req_1/metrics', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ outcome: 'superseded' })
    }));
  });

  it('cancels requests manually', () => {
    const c1 = reqManager.registerRequest('req_1', { x: 0, y: 0, w: 100, h: 100 }, 'shape_1');
    expect(c1.signal.aborted).toBe(false);

    reqManager.cancelRequest('req_1');
    
    expect(c1.signal.aborted).toBe(true);
    expect(statusUpdateSpy).toHaveBeenCalledWith('shape_1', 'cancelled');
    
    // Termination ping sent
    expect(global.fetch).toHaveBeenCalledWith('/request/req_1/metrics', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ outcome: 'cancelled' })
    }));
  });
});
