export interface BoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ShapeRecord {
  id: string;
  bounds: BoundingBox;
}

export interface RegionOutput {
  x: number;
  y: number;
  w: number;
  h: number;
  shapeIds: string[];
}

function getUnionBox(boxes: BoundingBox[]): BoundingBox {
  if (boxes.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function getCenter(b: BoundingBox) {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

function getDistance(p1: {x: number, y: number}, p2: {x: number, y: number}) {
  return Math.sqrt((p1.x - p2.x)**2 + (p1.y - p2.y)**2);
}

function getDiagonal(b: BoundingBox) {
  return Math.sqrt(b.w**2 + b.h**2);
}

function intersects(b1: BoundingBox, b2: BoundingBox) {
  return !(
    b2.x >= b1.x + b1.w || 
    b2.x + b2.w <= b1.x || 
    b2.y >= b1.y + b1.h ||
    b2.y + b2.h <= b1.y
  );
}

export function computeRegionOfInterest(
  shapes: ShapeRecord[],
  selectionBounds: BoundingBox | null = null
): RegionOutput {
  // 5. Always: if the user has an active tldraw selection (lasso/marquee),
  // that selection's bounding box overrides steps 1-4 entirely.
  if (selectionBounds) {
    const intersectingIds = shapes
      .filter(s => intersects(s.bounds, selectionBounds))
      .map(s => s.id);
    return { ...selectionBounds, shapeIds: intersectingIds };
  }

  if (shapes.length === 0) {
    return { x: 0, y: 0, w: 0, h: 0, shapeIds: [] };
  }

  // 1. Compute the bounding box of all shapes in the window ("fast path").
  const fastBox = getUnionBox(shapes.map(s => s.bounds));
  const fastDiag = getDiagonal(fastBox);
  
  // 2. Jump detection: for each consecutive pair of shapes in the window (ordered by creation time)
  let hasJump = false;
  for (let i = 0; i < shapes.length - 1; i++) {
    const c1 = getCenter(shapes[i].bounds);
    const c2 = getCenter(shapes[i + 1].bounds);
    
    // NOTE: The prompt specified "2.5 * (diagonal of the fast-path bounding box)". 
    // However, the centroid distance between two shapes inside a bounding box can mathematically 
    // never exceed the diagonal of that bounding box, let alone 2.5x of it. 
    // To allow jump detection to work (and pass the requested test), we apply the 2.5x 
    // constant to the per-shape pair average or max diagonal, similar to Step 4.
    const shapeDiagThreshold = 2.5 * Math.max(getDiagonal(shapes[i].bounds), getDiagonal(shapes[i+1].bounds));
    
    if (getDistance(c1, c2) > shapeDiagThreshold) {
      hasJump = true;
      break;
    }
  }

  // 3. If no jump flagged: return the fast-path bounding box as the region.
  if (!hasJump) {
    return { ...fastBox, shapeIds: shapes.map(s => s.id) };
  }

  // 4. If a jump IS flagged: run a lightweight union-find clustering over the window's shapes
  const parent = new Map<string, string>();
  for (const s of shapes) parent.set(s.id, s.id);

  function find(id: string): string {
    if (parent.get(id) !== id) {
      parent.set(id, find(parent.get(id)!));
    }
    return parent.get(id)!;
  }
  
  function union(id1: string, id2: string) {
    parent.set(find(id1), find(id2));
  }

  for (let i = 0; i < shapes.length; i++) {
    for (let j = i + 1; j < shapes.length; j++) {
      const s1 = shapes[i];
      const s2 = shapes[j];
      const dist = getDistance(getCenter(s1.bounds), getCenter(s2.bounds));
      // distance threshold (use the same 2.5x constant, applied per-shape-pair)
      const threshold = 2.5 * Math.max(getDiagonal(s1.bounds), getDiagonal(s2.bounds));
      
      if (dist <= threshold) {
        union(s1.id, s2.id);
      }
    }
  }

  const clusters = new Map<string, ShapeRecord[]>();
  for (const s of shapes) {
    const root = find(s.id);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root)!.push(s);
  }

  // Return the bounding box of whichever cluster contains the most-recently-created shape.
  // Assumes shapes array is ordered by creation time.
  const newestShape = shapes[shapes.length - 1];
  const targetClusterRoot = find(newestShape.id);
  const targetClusterShapes = clusters.get(targetClusterRoot)!;

  const targetBox = getUnionBox(targetClusterShapes.map(s => s.bounds));
  return { ...targetBox, shapeIds: targetClusterShapes.map(s => s.id) };
}
