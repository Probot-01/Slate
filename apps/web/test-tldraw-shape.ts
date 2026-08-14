import { Editor, createTLStore, defaultShapeUtils } from 'tldraw';

const store = createTLStore({ shapeUtils: defaultShapeUtils });
const editor = new Editor({ store });
editor.createShape({
  id: 'shape:test-draw' as any,
  type: 'draw',
  x: 0,
  y: 0,
  props: {
    segments: [
      {
        type: 'free',
        points: [{ x: 0, y: 0, z: 0.5 }, { x: 10, y: 10, z: 0.5 }]
      }
    ]
  }
} as any);

const shapes = editor.getCurrentPageShapes();
console.log(JSON.stringify(shapes[0].props.segments, null, 2));
