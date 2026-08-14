import type { Editor, TLShapeId } from 'tldraw';
import { Box } from 'tldraw';
import type { BoundingBox, RegionOutput } from './regionOfInterest';

export interface PrepareCropOptions {
  editor: Editor;
  region: RegionOutput;
  resolution: number;
}

export interface CropPayload {
  imageBase64: string;
  format: "webp";
  cropBounds: BoundingBox;
  cropPx: { w: number; h: number };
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

  const boundsToExport = new Box(paddedRegion.x, paddedRegion.y, exportW, exportH);

  // Rasterize that padded region to a (resolution)px-longest-edge image.
  // editor.toImage() internally calls bounds.clone(), so it needs a Box instance,
  // not a plain { x, y, w, h } object.
  const result = await editor.toImage(region.shapeIds as TLShapeId[], {
    format: 'webp',
    background: true,
    scale: scale,
    pixelRatio: 1, // Fixes token bloat by avoiding Tldraw's default 2x multiplier
    bounds: boundsToExport
  });

  // Measure actual exported blob dimensions
  let actualW = 0;
  let actualH = 0;
  
  const imageBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const resultData = reader.result as string;
      
      // Load into image to measure dimensions
      const img = new Image();
      img.onload = () => {
        actualW = img.width;
        actualH = img.height;
        resolve(resultData.split(',')[1]);
      };
      img.onerror = reject;
      img.src = resultData;
    };
    reader.onerror = reject;
    reader.readAsDataURL(result.blob);
  });

  return {
    imageBase64,
    format: 'webp',
    cropBounds: paddedRegion,
    cropPx: { w: actualW, h: actualH },
    zoom: editor.getZoomLevel(),
    strokeCount: region.shapeIds.length
  };
}
