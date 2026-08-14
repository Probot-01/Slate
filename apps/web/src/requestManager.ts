export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface InFlightRequest {
  id: string;
  bounds: Bounds;
  controller: AbortController;
  draftShapeId?: string; // Tldraw shape ID
}

export class RequestManager {
  private inFlightRequests: Map<string, InFlightRequest> = new Map();
  // We'll optionally pass a callback to handle updating tldraw shape statuses
  private onStatusUpdate?: (draftShapeId: string, status: string) => void;

  constructor(onStatusUpdate?: (draftShapeId: string, status: string) => void) {
    this.onStatusUpdate = onStatusUpdate;
  }

  /**
   * Check if two bounds overlap at all (AABB intersection)
   */
  private checkOverlap(b1: Bounds, b2: Bounds): boolean {
    return (
      b1.x < b2.x + b2.w &&
      b1.x + b1.w > b2.x &&
      b1.y < b2.y + b2.h &&
      b1.y + b1.h > b2.y
    );
  }

  /**
   * Registers a new request. If it overlaps with any existing request,
   * the existing request is aborted and marked as "superseded".
   */
  public registerRequest(id: string, bounds: Bounds, draftShapeId?: string): AbortController {
    // Check overlaps
    for (const [existingId, req] of this.inFlightRequests.entries()) {
      if (this.checkOverlap(req.bounds, bounds)) {
        // Overlap found. Supersede the existing request.
        this.terminateRequest(existingId, 'superseded');
      }
    }

    const controller = new AbortController();
    this.inFlightRequests.set(id, { id, bounds, controller, draftShapeId });
    return controller;
  }

  /**
   * Manually cancels an in-flight request by user action.
   */
  public cancelRequest(id: string) {
    this.terminateRequest(id, 'cancelled');
  }

  /**
   * Terminates a request (superseded or cancelled)
   */
  private terminateRequest(id: string, outcome: 'superseded' | 'cancelled') {
    const req = this.inFlightRequests.get(id);
    if (!req) return;

    // Send termination ping to server to ensure accurate trace
    fetch(`/request/${id}/metrics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome })
    }).catch(() => {
      // Ignore network errors on cleanup pings
    });

    // Abort the underlying fetch stream
    req.controller.abort();

    // Update tldraw shape status if callback provided
    if (req.draftShapeId && this.onStatusUpdate) {
      this.onStatusUpdate(req.draftShapeId, outcome);
    }

    this.inFlightRequests.delete(id);
  }

  /**
   * Mark a request as successfully completed/removed
   */
  public completeRequest(id: string) {
    this.inFlightRequests.delete(id);
  }
}

// Global instance for simple usage across the app
export const globalRequestManager = new RequestManager();
