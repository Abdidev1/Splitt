export interface PreparedReceiptImage {
  imageBase64: string;
  mimeType: string;
}

async function decodeImage(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall back to HTMLImageElement if createImageBitmap rejects on an unusual format
    }
  }

  const objectUrl = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error('Image decoding timed out. Try a JPG or PNG photo.')),
      8_000
    );
    const el = new Image();
    el.onload = () => {
      window.clearTimeout(timer);
      resolve(el);
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('This image format cannot be decoded by your browser. Please use JPG, PNG, or WebP.'));
    };
    el.src = objectUrl;
  });

  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    cleanup: () => URL.revokeObjectURL(objectUrl),
  };
}

export async function prepareReceiptImage(file: File): Promise<PreparedReceiptImage> {
  const decoded = await decodeImage(file);

  try {
    // Keep tall receipts crisp while capping normal landscape/portrait photos at <= 960px short edge
    const maxShort = 960;
    const maxLong = 1440;
    let targetW = decoded.width;
    let targetH = decoded.height;

    const shortEdge = Math.min(targetW, targetH);
    const longEdge = Math.max(targetW, targetH);
    const scale = Math.min(1, maxShort / shortEdge, maxLong / longEdge);
    if (scale < 1) {
      targetW = Math.max(1, Math.round(targetW * scale));
      targetH = Math.max(1, Math.round(targetH * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not process receipt image in this browser.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

    const ocrDataUrl = canvas.toDataURL('image/jpeg', 0.72);
    const imageBase64 = ocrDataUrl.split(',')[1] || '';

    return {
      imageBase64,
      mimeType: 'image/jpeg',
    };
  } finally {
    decoded.cleanup();
  }
}
