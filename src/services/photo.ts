// Browsers cap localStorage at roughly 5 MB for the whole app, and a single
// phone photo can exceed that. Scaling down keeps label text readable at
// roughly 100-200 KB each.
const MAX_EDGE = 1280;
const JPEG_QUALITY = 0.7;

/** Fits the size within MAX_EDGE, keeping proportions. Never enlarges. */
export const fitWithin = (width: number, height: number, max = MAX_EDGE) => {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
};

/** Draws an image or video frame to a compact JPEG; returns base64 without the data: prefix. */
export const toCompactJpeg = (source: CanvasImageSource, width: number, height: number): string => {
  if (!width || !height) throw new Error('The image has no size yet.');
  const size = fitWithin(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable.');
  // JPEG has no transparency; without this, transparent PNGs turn black.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(source, 0, 0, size.width, size.height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY).split(',')[1];
};

/** Throws if the browser cannot decode the file. */
export const fileToCompactJpeg = async (file: File): Promise<string> => {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return toCompactJpeg(image, image.naturalWidth, image.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
};
