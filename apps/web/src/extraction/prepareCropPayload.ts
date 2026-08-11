import { Editor, exportToBlob, TLShapeId } from 'tldraw';
import { BoundingBox, RegionOutput } from './regionOfInterest';

export interface PrepareCropOptions {
  editor: Editor;
  region: RegionOutput;
  resolution: number;
}

export interface CropPayload {
  imageBase64: string;
  format: "webp";
  cropBounds: BoundingBox;
  zoom: number;
  strokeCount: number;
}

export async function prepareCropPayload({
  editor,
  region,
  resolution
}: PrepareCropOptions): Promise<CropPayload> {
  // Applies a margin of 12.5% of the region's larger dimension (split evenly on each side)
  const largerDim = Math.max(region.w, region.h);
  const totalMargin = largerDim * 0.125;
  const padding = totalMargin / 2;
  
  const paddedRegion: BoundingBox = {
    x: region.x - padding,
    y: region.y - padding,
    w: region.w + totalMargin,
    h: region.h + totalMargin
  };

  const exportW = Math.max(1, paddedRegion.w);
  const exportH = Math.max(1, paddedRegion.h);
  const longestEdge = Math.max(exportW, exportH);
  
  const scale = resolution / longestEdge;

  // Rasterize that padded region to a (resolution)px-longest-edge image
  const blob = await exportToBlob({
    editor,
    ids: region.shapeIds as TLShapeId[],
    format: 'webp',
    opts: {
      bounds: {
        x: paddedRegion.x,
        y: paddedRegion.y,
        w: exportW,
        h: exportH
      },
      scale: scale,
      background: true
    }
  });

  const arrayBuffer = await blob.arrayBuffer();
  // Using modern browser APIs to get base64 from Blob
  const imageBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

  return {
    imageBase64,
    format: 'webp',
    cropBounds: paddedRegion,
    zoom: editor.getZoomLevel(),
    strokeCount: region.shapeIds.length
  };
}
