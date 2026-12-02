export interface LocalParsedReceipt {
  merchantName: string;
  dateLabel: string;
  currency: string;
  items: Array<{ name: string; quantity: number; totalCents: number }>;
  taxCents: number;
  serviceChargeCents: number;
  customTipCents: number;
  receiptImageDataUrl?: string;
}

async function decodeImageForOcr(file: File): Promise<{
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
      // Fall back to HTMLImageElement
    }
  }

  const objectUrl = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error('Image decoding timed out.')),
      8_000
    );
    const el = new Image();
    el.onload = () => {
      window.clearTimeout(timer);
      resolve(el);
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('Unable to decode image for offline OCR.'));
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

function buildOcrAndPreviewCanvases(decoded: {
  source: CanvasImageSource;
  width: number;
  height: number;
}): { ocrCanvas: HTMLCanvasElement; previewDataUrl?: string } {
  const maxShort = 1100;
  const maxLong = 1800;
  const shortEdge = Math.min(decoded.width, decoded.height);
  const longEdge = Math.max(decoded.width, decoded.height);
  const scale = Math.min(1, maxShort / shortEdge, maxLong / longEdge);

  const ocrW = Math.max(1, Math.round(decoded.width * scale));
  const ocrH = Math.max(1, Math.round(decoded.height * scale));

  const ocrCanvas = document.createElement('canvas');
  ocrCanvas.width = ocrW;
  ocrCanvas.height = ocrH;
  const ctx = ocrCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for offline OCR.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, ocrW, ocrH);
  ctx.drawImage(decoded.source, 0, 0, ocrW, ocrH);

  // Capture a compact color preview before applying high-contrast grayscale for Tesseract
  let previewDataUrl: string | undefined;
  try {
    const previewCanvas = document.createElement('canvas');
    const previewScale = Math.min(1, 720 / Math.max(ocrW, ocrH));
    previewCanvas.width = Math.max(1, Math.round(ocrW * previewScale));
    previewCanvas.height = Math.max(1, Math.round(ocrH * previewScale));
    const pCtx = previewCanvas.getContext('2d');
    if (pCtx) {
      pCtx.drawImage(ocrCanvas, 0, 0, previewCanvas.width, previewCanvas.height);
      const dataUrl = previewCanvas.toDataURL('image/jpeg', 0.68);
      if (dataUrl.length < 440_000) {
        previewDataUrl = dataUrl;
      }
    }
  } catch {
    // Preview is optional
  }

  // Convert to high-contrast grayscale for cleaner thermal-receipt recognition
  const imgData = ctx.getImageData(0, 0, ocrW, ocrH);
  const d = imgData.data;
  const contrast = 1.45;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const boosted = Math.max(0, Math.min(255, (lum - 128) * contrast + 128));
    d[i] = boosted;
    d[i + 1] = boosted;
    d[i + 2] = boosted;
  }
  ctx.putImageData(imgData, 0, 0);

  return { ocrCanvas, previewDataUrl };
}

function parsePriceToCents(rawPrice: string): number | null {
  let cleaned = rawPrice.replace(/[$€£¥₹\s]/g, '');
  // Handle European decimal comma like 12,50
  if (/^\d{1,4},\d{2}$/.test(cleaned)) {
    cleaned = cleaned.replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 50_000) return null;
  return Math.round(num * 100);
}

export function parseReceiptText(
  rawText: string,
  previewDataUrl?: string
): LocalParsedReceipt {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2);

  // Detect currency symbol
  const currencyMatch = rawText.match(/([$€£¥₹])/);
  const currency = currencyMatch ? currencyMatch[1] : '$';

  // Find merchant name from top few non-numeric lines
  let merchantName = 'Scanned Receipt';
  for (const line of lines.slice(0, 6)) {
    if (
      /[a-zA-Z]{3,}/.test(line) &&
      !/^(tel|phone|fax|date|time|table|server|check|order|receipt|gst|vat|tax)/i.test(line) &&
      !/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(line)
    ) {
      merchantName = line.replace(/[^a-zA-Z0-9\s&'.,-]/g, '').trim().slice(0, 64) || merchantName;
      break;
    }
  }

  // Optional date label
  let dateLabel = 'Offline Scan';
  for (const line of lines.slice(0, 10)) {
    const dateMatch = line.match(/\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+[A-Za-z]{3}\s+\d{2,4})\b/);
    if (dateMatch) {
      dateLabel = dateMatch[1].slice(0, 32);
      break;
    }
  }

  const items: Array<{ name: string; quantity: number; totalCents: number }> = [];
  let taxCents = 0;
  let serviceChargeCents = 0;
  let customTipCents = 0;

  const ignoreLineRe =
    /\b(sub[-\s]?total|net\s+total|total\s+due|grand\s+total|amount\s+due|balance\s+due|balance|total|change|cash|visa|mastercard|amex|discover|debit|credit|card|approved|auth|discount|savings|points|loyalty|member)\b/i;
  const taxRe = /\b(sales\s*tax|tax|gst|vat|hst|pst)\b/i;
  const serviceRe = /\b(service(\s+charge)?|auto[-\s]?grat(uity)?|gratuity|surcharge|fee)\b/i;
  const tipRe = /\b(tip|gratuity)\b/i;

  // Match a trailing monetary value like "$12.50", "12.50", "12.50 T", "1,234.50"
  const trailingPriceRe = /^(.*?)\s+[$€£¥₹]?\s*(\d{1,4}(?:,\d{3})*[.,]\d{2})(?:\s*[A-Za-z]{1,2})?$/;

  for (const line of lines) {
    const match = line.match(trailingPriceRe);
    if (!match) continue;

    let label = match[1].trim().replace(/[.\-_:]+$/, '').trim();
    const cents = parsePriceToCents(match[2]);
    if (!cents || label.length < 2) continue;

    if (taxRe.test(label) && !ignoreLineRe.test(label.replace(taxRe, ''))) {
      taxCents += cents;
      continue;
    }
    if (serviceRe.test(label)) {
      serviceChargeCents += cents;
      continue;
    }
    if (tipRe.test(label)) {
      customTipCents += cents;
      continue;
    }
    if (ignoreLineRe.test(label)) {
      continue;
    }

    // Parse leading or trailing quantity like "2x Burger" or "2 Burger"
    let quantity = 1;
    const leadQty = label.match(/^(\d{1,2})\s*[xX*]?\s+(.+)$/);
    if (leadQty) {
      const q = Number(leadQty[1]);
      if (q >= 1 && q <= 50) {
        quantity = q;
        label = leadQty[2].trim();
      }
    } else {
      const trailQty = label.match(/^(.+?)\s+[xX*](\d{1,2})$/);
      if (trailQty) {
        const q = Number(trailQty[2]);
        if (q >= 1 && q <= 50) {
          quantity = q;
          label = trailQty[1].trim();
        }
      }
    }

    if (label.length >= 2 && /[a-zA-Z]/.test(label)) {
      items.push({
        name: label.slice(0, 80),
        quantity,
        totalCents: cents,
      });
    }
  }

  return {
    merchantName,
    dateLabel,
    currency,
    items,
    taxCents,
    serviceChargeCents,
    customTipCents,
    receiptImageDataUrl: previewDataUrl,
  };
}

export async function runLocalReceiptOcr(
  file: File,
  onProgress?: (statusText: string) => void
): Promise<LocalParsedReceipt> {
  onProgress?.('Preparing receipt image for offline scan…');
  const decoded = await decodeImageForOcr(file);
  let ocrCanvas: HTMLCanvasElement;
  let previewDataUrl: string | undefined;

  try {
    const built = buildOcrAndPreviewCanvases(decoded);
    ocrCanvas = built.ocrCanvas;
    previewDataUrl = built.previewDataUrl;
  } finally {
    decoded.cleanup();
  }

  onProgress?.('Loading offline text reader…');
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        const pct = Math.round(m.progress * 100);
        onProgress?.(`Reading receipt locally (${pct}%)…`);
      }
    },
  });

  try {
    const {
      data: { text },
    } = await worker.recognize(ocrCanvas);
    const parsed = parseReceiptText(text || '', previewDataUrl);
    if (parsed.items.length === 0) {
      throw new Error(
        'Offline reader could not match clear item prices on that photo. Try a sharper photo or start a Blank split.'
      );
    }
    return parsed;
  } finally {
    await worker.terminate().catch(() => {});
  }
}
