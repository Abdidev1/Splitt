import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './apiBase.ts';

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

export interface OcrBoxLine {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  angle?: number;
}

interface ReceiptOcrNativePlugin {
  recognizeReceipt(options: { imageBase64: string }): Promise<{
    text: string;
    width: number;
    height: number;
    lines: OcrBoxLine[];
  }>;
}

const NativeReceiptOcr = registerPlugin<ReceiptOcrNativePlugin>('ReceiptOcr');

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
      reject(new Error('Unable to decode image for on-device OCR.'));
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

function buildPreparedCanvases(decoded: {
  source: CanvasImageSource;
  width: number;
  height: number;
}): {
  nativeJpegBase64: string;
  ocrCanvas: HTMLCanvasElement;
  previewDataUrl?: string;
} {
  // High-res natural canvas for ML Kit (preserves crisp small receipt digits)
  const mlMaxShort = 1500;
  const mlMaxLong = 2400;
  const shortEdge = Math.min(decoded.width, decoded.height);
  const longEdge = Math.max(decoded.width, decoded.height);
  const mlScale = Math.min(1, mlMaxShort / shortEdge, mlMaxLong / longEdge);

  const mlW = Math.max(1, Math.round(decoded.width * mlScale));
  const mlH = Math.max(1, Math.round(decoded.height * mlScale));

  const mlCanvas = document.createElement('canvas');
  mlCanvas.width = mlW;
  mlCanvas.height = mlH;
  const mlCtx = mlCanvas.getContext('2d');
  if (!mlCtx) {
    throw new Error('Could not initialize canvas for on-device OCR.');
  }
  mlCtx.fillStyle = '#FFFFFF';
  mlCtx.fillRect(0, 0, mlW, mlH);
  mlCtx.drawImage(decoded.source, 0, 0, mlW, mlH);

  const nativeDataUrl = mlCanvas.toDataURL('image/jpeg', 0.9);
  const nativeJpegBase64 = nativeDataUrl.split(',')[1] || '';

  // Compact color preview for BillWorkspace photo drawer (keep < 65 KB so User Data stays small)
  let previewDataUrl: string | undefined;
  try {
    const previewCanvas = document.createElement('canvas');
    const previewScale = Math.min(1, 480 / Math.max(mlW, mlH));
    previewCanvas.width = Math.max(1, Math.round(mlW * previewScale));
    previewCanvas.height = Math.max(1, Math.round(mlH * previewScale));
    const pCtx = previewCanvas.getContext('2d');
    if (pCtx) {
      pCtx.drawImage(mlCanvas, 0, 0, previewCanvas.width, previewCanvas.height);
      const dataUrl = previewCanvas.toDataURL('image/jpeg', 0.5);
      if (dataUrl.length < 68_000) {
        previewDataUrl = dataUrl;
      }
    }
  } catch {
    // Preview is optional
  }

  // Separate grayscale high-contrast canvas for Tesseract fallback
  const tessMaxShort = 1200;
  const tessMaxLong = 2000;
  const tessScale = Math.min(1, tessMaxShort / mlW, tessMaxLong / mlH);
  const tessW = Math.max(1, Math.round(mlW * tessScale));
  const tessH = Math.max(1, Math.round(mlH * tessScale));

  const ocrCanvas = document.createElement('canvas');
  ocrCanvas.width = tessW;
  ocrCanvas.height = tessH;
  const ctx = ocrCanvas.getContext('2d');
  if (!ctx) {
    return { nativeJpegBase64, ocrCanvas: mlCanvas, previewDataUrl };
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, tessW, tessH);
  ctx.drawImage(mlCanvas, 0, 0, tessW, tessH);

  const imgData = ctx.getImageData(0, 0, tessW, tessH);
  const d = imgData.data;
  const contrast = 1.4;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const boosted = Math.max(0, Math.min(255, (lum - 128) * contrast + 128));
    d[i] = boosted;
    d[i + 1] = boosted;
    d[i + 2] = boosted;
  }
  ctx.putImageData(imgData, 0, 0);

  return { nativeJpegBase64, ocrCanvas, previewDataUrl };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export interface ReconstructedRow {
  text: string;
  tokens: Array<{ text: string; left: number; right: number }>;
  minLeft: number;
  maxRight: number;
}

/**
 * Deskews OCR boxes by median text angle and merges same-row tokens horizontally
 * so left-column item names and right-column prices pair accurately even on tilted receipts.
 */
export function reconstructRowsFromBoxes(
  boxes: OcrBoxLine[],
  imgWidth = 1000,
  imgHeight = 1400
): ReconstructedRow[] {
  const valid = boxes
    .map((b) => ({
      ...b,
      text: (b.text || '').replace(/\s+/g, ' ').trim(),
    }))
    .filter((b) => b.text.length > 0 && b.right > b.left && b.bottom > b.top);

  if (valid.length === 0) return [];

  // Estimate tilt angle from longer horizontal text lines
  const candidateAngles = valid
    .filter((b) => b.text.length >= 4 && b.right - b.left > (b.bottom - b.top) * 1.8)
    .map((b) => b.angle ?? 0)
    .filter((a) => Number.isFinite(a) && Math.abs(a) <= 25);

  const tiltDeg = candidateAngles.length >= 4 ? median(candidateAngles) : 0;
  const shouldDeskew = Math.abs(tiltDeg) >= 1.2;
  const rad = (-tiltDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pivotX = imgWidth / 2;
  const pivotY = imgHeight / 2;

  const rotated = valid.map((b) => {
    const cx = (b.left + b.right) / 2;
    const cy = (b.top + b.bottom) / 2;
    const h = Math.max(8, b.bottom - b.top);
    const w = Math.max(4, b.right - b.left);
    if (!shouldDeskew) {
      return { text: b.text, cx, cy, top: b.top, bottom: b.bottom, left: b.left, right: b.right, h };
    }
    const dx = cx - pivotX;
    const dy = cy - pivotY;
    const rcx = pivotX + dx * cos - dy * sin;
    const rcy = pivotY + dx * sin + dy * cos;
    return {
      text: b.text,
      cx: rcx,
      cy: rcy,
      top: rcy - h / 2,
      bottom: rcy + h / 2,
      left: rcx - w / 2,
      right: rcx + w / 2,
      h,
    };
  });

  // Use 40th percentile height so large header store logos don't inflate line height
  const sortedHeights = rotated.map((r) => r.h).sort((a, b) => a - b);
  const bodyHeight = sortedHeights[Math.floor(sortedHeights.length * 0.4)] || 22;
  const medHeight = Math.max(10, Math.min(64, bodyHeight));
  const rowTolerance = Math.max(7, medHeight * 0.54);

  rotated.sort((a, b) => a.cy - b.cy || a.left - b.left);

  const clusters: Array<{
    anchorCy: number;
    anchorTop: number;
    anchorBottom: number;
    items: typeof rotated;
  }> = [];

  for (const box of rotated) {
    let bestCluster: (typeof clusters)[number] | null = null;
    let bestDist = Infinity;
    for (let i = clusters.length - 1; i >= Math.max(0, clusters.length - 6); i -= 1) {
      const c = clusters[i];
      const dist = Math.abs(box.cy - c.anchorCy);
      const overlap = Math.min(box.bottom, c.anchorBottom) - Math.max(box.top, c.anchorTop);
      const minH = Math.min(box.h, c.anchorBottom - c.anchorTop);
      const hasVerticalOverlap = minH > 0 && overlap >= minH * 0.32;
      if ((dist <= rowTolerance || hasVerticalOverlap) && dist < bestDist) {
        bestDist = dist;
        bestCluster = c;
      }
    }

    if (bestCluster) {
      bestCluster.items.push(box);
      bestCluster.anchorCy =
        bestCluster.items.reduce((sum, it) => sum + it.cy, 0) / bestCluster.items.length;
      bestCluster.anchorTop = Math.min(bestCluster.anchorTop, box.top);
      bestCluster.anchorBottom = Math.max(bestCluster.anchorBottom, box.bottom);
    } else {
      clusters.push({
        anchorCy: box.cy,
        anchorTop: box.top,
        anchorBottom: box.bottom,
        items: [box],
      });
    }
  }

  return clusters.map((cluster) => {
    const ordered = [...cluster.items].sort((a, b) => a.left - b.left);
    const text = ordered.map((t) => t.text).join(' ').replace(/\s+/g, ' ').trim();
    return {
      text,
      tokens: ordered.map((t) => ({ text: t.text, left: t.left, right: t.right })),
      minLeft: ordered[0].left,
      maxRight: Math.max(...ordered.map((t) => t.right)),
    };
  });
}

function normalizeOcrPriceToken(raw: string): string {
  let s = raw.trim();
  // Remove leading currency prefix/symbol
  s = s.replace(/^(?:USD|EUR|GBP|CAD|AUD|PKR|INR|AED|SAR|RS\.?|RM|[$€£¥₹])\s*/i, '');
  // Remove trailing tax/status flags like " T", " A", "*", "#"
  s = s.replace(/\s*(?:[*#]|(?:\s+[A-Za-z]{1,2}))$/, '').trim();
  // Fix common OCR O->0 typo inside decimals like 12.5O
  s = s.replace(/([.,])([\dO]{2})$/i, (_m, sep, dec) => `${sep}${dec.replace(/O/gi, '0')}`);
  // Fix spaces around decimal dot/comma like "12 . 50"
  s = s.replace(/(\d)\s*([.,])\s*(\d{2})$/, '$1$2$3');
  return s;
}

function parsePriceToCents(rawPrice: string, allowWholeNumber = false): number | null {
  let cleaned = normalizeOcrPriceToken(rawPrice).replace(/\s+/g, '');
  if (!cleaned) return null;

  // Reject negative/discount or percent values
  if (cleaned.startsWith('-') || cleaned.startsWith('(') || cleaned.endsWith('%')) {
    return null;
  }

  // European comma decimal: 12,50 or 1.234,50
  if (/^\d{1,4},\d{2}$/.test(cleaned)) {
    cleaned = cleaned.replace(',', '.');
  } else if (/^\d{1,3}(?:\.\d{3})+,\d{2}$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }

  if (allowWholeNumber) {
    if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(cleaned)) return null;
  } else {
    if (!/^\d{1,5}\.\d{2}$/.test(cleaned)) return null;
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 100_000) return null;
  return Math.round(num * 100);
}

const CURRENCY_SYMBOL_RE = /([$€£¥₹])/;
const DECIMAL_CURRENCY_MARKER_RE = /([$€£])|\b(USD|EUR|GBP|CAD|AUD)\b/i;
const CURRENCY_TEXT_RE = /\b(PKR|INR|Rs\.?|AED|SAR|JPY|KRW|IDR)\b/i;

const METADATA_LINE_RE =
  /\b(tel|phone|mobile|mob|fax|ph:|www\.|\.com|\.net|@|street|st\.|ave|road|rd\.|blvd|suite|ste|zip|postal|gstin|ntn|trn|ein|tin|invoice|inv|receipt|rcpt|order|ord|check|chk|table|tbl|guest|guests|covers|pax|room|token|ticket|folio|server|waiter|cashier|clerk|station|register|till|pos|terminal|term|batch|trace|store|branch|merchant\s*id|tran|trans|transaction|pump|gallon|gallons|gal|liter|litre|liters|base\s*price|unit\s*price|price\s*per|odometer|mileage|vehicle|plate|vin|details)\b|\b(gst|vat|reg)\s*(no\.?|#|id)/i;

const UNIT_RATE_RE = /\/\s*(gal|gallon|lb|lbs|kg|g|oz|l|liter|litre|ea|each|pc|pcs)\b/i;

const TAX_LINE_RE =
  /\b(sales\s*tax|state\s*tax|city\s*tax|local\s*tax|food\s*tax|tax|gst|cgst|sgst|igst|vat|hst|pst|sst|iva|mwst)\b/i;
const TAX_FALSE_POSITIVE_RE = /\b(taxable|non[-\s]?tax|tax\s*(id|no|inv|exempt|incl|#))/i;

const SERVICE_LINE_RE =
  /\b(service(\s*(charge|chg|fee))?|svc\s*chg|s\/c|auto[-\s]?grat(uity)?|surcharge|delivery(\s*fee)?|packaging(\s*fee)?|convenience(\s*fee)?|platform(\s*fee)?)\b/i;

const TIP_LINE_RE = /\b(tip|tips|gratuity)\b/i;
const TIP_SUGGESTION_RE =
  /\b(suggested|suggestion|guide|recommended|gratuity\s*options?)\b|\b(15|18|20|22|25)\s*%\s*[=:]/i;

const SUBTOTAL_LINE_RE =
  /\b(sub[\s.\-_]*t[o0]t[a-z0-9|]{0,4}|sub[\s.\-_]*tl|subttl|stotal|s\s*[./-]\s*tot(al)?|net\s*(total|amt|amount)|items?\s*total|food\s*total|drink\s*total|bar\s*total|gross\s*total|merch(andise)?\s*total|taxable(\s*(amt|amount))?)\b/i;

const GRAND_TOTAL_LINE_RE =
  /\b(grand\s*total|total\s*(due|amount|amt|bill|payable|incl|with)|amount\s*(due|paid|payable)|balance\s*due|net\s*payable|bill\s*total|invoice\s*total|^total$|\btotal)\b/i;

const PAYMENT_OR_IGNORE_RE =
  /\b(change(\s*due)?|cash(\s*tender(ed)?)?|tender(ed)?|paid|payment|visa|mastercard|master\s*card|amex|american\s*express|discover|debit|credit|eftpos|upi|gpay|apple\s*pay|card\b|approved|auth(orization)?|discount|disc\b|savings|you\s*saved|promo|coupon|voucher|points|loyalty|member|rewards|rounding|round\s*off|total\s*qty|total\s*items|item\s*count|no\.?\s*of\s*items|thank\s*you|thanks\s*for|balance)\b/i;

const DATE_OR_TIME_ONLY_RE =
  /\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}:\d{2}(\s*[ap]m)?)\b/i;

const DECIMAL_TRAILING_RE =
  /^(.*?)\s+((?:(?:USD|EUR|GBP|CAD|AUD|PKR|INR|Rs\.?|[$€£¥₹])\s*)?-?\(?\d{1,4}(?:[.,]\d{3})*\s*[.,]\s*[\dO]{2}\)?(?:\s*[*#A-Za-z]{1,2})?)$/;

const DECIMAL_LEADING_RE =
  /^((?:(?:USD|EUR|GBP|CAD|AUD|PKR|INR|Rs\.?|[$€£¥₹])\s*)?-?\(?\d{1,4}(?:[.,]\d{3})*\s*[.,]\s*[\dO]{2}\)?)\s+(?!(?:oz|fl\s*oz|ml|g|kg|lb|lbs|gal|gallon|gallons|liter|litre|liters|km|mi|hr|hrs|min|sec|pct)\b)([A-Za-z].+)$/i;

const WHOLE_TRAILING_RE =
  /^(.*?)\s+((?:(?:PKR|INR|Rs\.?|AED|SAR|[$€£¥₹])\s*)?-?\(?\d{2,6}(?:,\d{3})*\)?(?:\/-)?(?:\s*[*#A-Za-z]{1,2})?)$/;

function stripUnitPriceSuffix(label: string, quantity: number, totalCents: number): string {
  // Strip patterns like "Burger @ $9.50", "Burger x 9.50", or "Burger 9.50" (when qty*unit ≈ total)
  const atUnit = label.match(/^(.+?)\s*[@xX]\s*[$€£¥₹]?\s*\d{1,4}(?:[.,]\d{2})?$/);
  if (atUnit && atUnit[1].trim().length >= 2) {
    return atUnit[1].trim();
  }

  const trailingNum = label.match(/^(.+?)\s+[$€£¥₹]?\s*(\d{1,4}[.,]\d{2})$/);
  if (trailingNum && trailingNum[1].trim().length >= 2) {
    const unitCents = parsePriceToCents(trailingNum[2], false);
    if (
      unitCents &&
      (Math.abs(unitCents * quantity - totalCents) <= 5 || unitCents === totalCents)
    ) {
      return trailingNum[1].trim();
    }
  }
  return label;
}

function cleanParsedItemName(rawLabel: string, totalCents: number): { name: string; quantity: number } | null {
  let label = rawLabel
    .replace(/^[*\-•·]+\s*/, '')
    .replace(/[.\-_:;]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!label || label.length < 2) return null;

  let quantity = 1;
  // Leading quantity: "2x Burger", "2 Burger", "2 x Burger"
  const leadQty = label.match(/^(\d{1,2})\s*[xX*]?\s+(.+)$/);
  if (leadQty) {
    const q = Number(leadQty[1]);
    if (q >= 1 && q <= 50 && /[a-zA-Z]/.test(leadQty[2])) {
      quantity = q;
      label = leadQty[2].trim();
    }
  } else {
    // Trailing quantity: "Burger x2"
    const trailQty = label.match(/^(.+?)\s+[xX*](\d{1,2})$/);
    if (trailQty) {
      const q = Number(trailQty[2]);
      if (q >= 1 && q <= 50 && /[a-zA-Z]/.test(trailQty[1])) {
        quantity = q;
        label = trailQty[1].trim();
      }
    }
  }

  label = stripUnitPriceSuffix(label, quantity, totalCents);
  label = label.replace(/[.\-_:@]+$/, '').trim();

  // Require at least 2 alphabetic characters and reject measurement/code-only labels
  const letters = label.match(/[a-zA-Z]/g) || [];
  if (letters.length < 2) return null;
  if (/^\d+\s*(oz|ml|g|kg|lb|lbs|pcs?)$/i.test(label)) return null;
  if (METADATA_LINE_RE.test(label) || PAYMENT_OR_IGNORE_RE.test(label)) return null;
  if (DATE_OR_TIME_ONLY_RE.test(label) && letters.length < 4) return null;

  return { name: label.slice(0, 80), quantity };
}

function parseRowsToReceipt(
  rows: Array<{ text: string; rightColumnToken?: string }>,
  rawText: string,
  previewDataUrl?: string
): LocalParsedReceipt {
  const lines = rows.map((r) => r.text.replace(/\s+/g, ' ').trim()).filter((l) => l.length >= 2);

  // Detect currency symbol
  const symbolMatch = rawText.match(CURRENCY_SYMBOL_RE);
  const textCurrMatch = rawText.match(CURRENCY_TEXT_RE);
  let currency = '$';
  if (symbolMatch) {
    currency = symbolMatch[1];
  } else if (textCurrMatch) {
    const token = textCurrMatch[1].toUpperCase();
    currency = token.startsWith('RS') || token === 'PKR' || token === 'INR' ? 'Rs ' : `${token} `;
  }

  // Merchant name from top clean lines
  let merchantName = 'Scanned Receipt';
  for (const line of lines.slice(0, 7)) {
    const letters = (line.match(/[a-zA-Z]/g) || []).length;
    if (
      letters >= 3 &&
      !METADATA_LINE_RE.test(line) &&
      !DATE_OR_TIME_ONLY_RE.test(line) &&
      !DECIMAL_TRAILING_RE.test(line) &&
      !/^\d{3,}/.test(line) &&
      !/^(welcome|receipt|customer\s*copy|merchant\s*copy|duplicate)$/i.test(line)
    ) {
      merchantName = line.replace(/[^a-zA-Z0-9\s&'.,-]/g, '').trim().slice(0, 64) || merchantName;
      break;
    }
  }

  // Date label
  let dateLabel = 'On-Device Scan';
  for (const line of lines.slice(0, 12)) {
    const dateMatch = line.match(
      /\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}\s+[A-Za-z]{3}\s+\d{2,4})\b/
    );
    if (dateMatch) {
      dateLabel = dateMatch[1].slice(0, 32);
      break;
    }
  }

  // Only enable whole-number price parsing for whole-number currencies or receipts with zero decimal prices
  const decimalMatchesCount = lines.filter(
    (l) => DECIMAL_TRAILING_RE.test(l) || DECIMAL_LEADING_RE.test(l)
  ).length;
  const hasDecimalCurrencyMarker = DECIMAL_CURRENCY_MARKER_RE.test(rawText);
  const usesWholeCurrency =
    Boolean(textCurrMatch) ||
    currency === '¥' ||
    (!hasDecimalCurrencyMarker && decimalMatchesCount === 0);

  const items: Array<{ name: string; quantity: number; totalCents: number }> = [];
  let taxCents = 0;
  let serviceChargeCents = 0;
  let customTipCents = 0;
  let detectedSubtotalCents = 0;
  let detectedTotalCents = 0;
  let pastGrandTotal = false;
  let pendingOrphanLabel: string | null = null;

  const isFuzzySubtotal = (text: string): boolean => {
    const normalized = text
      .toLowerCase()
      .replace(/0/g, 'o')
      .replace(/1|\|/g, 'l')
      .replace(/5/g, 's');
    return SUBTOTAL_LINE_RE.test(text) || SUBTOTAL_LINE_RE.test(normalized);
  };

  for (const row of rows) {
    const line = row.text.replace(/\s+/g, ' ').trim();
    if (line.length < 2) continue;

    if (TIP_SUGGESTION_RE.test(line) || UNIT_RATE_RE.test(line)) {
      pendingOrphanLabel = null;
      continue;
    }

    let label = '';
    let rawPrice = '';
    let allowWhole = false;

    const trailDecMatch = line.match(DECIMAL_TRAILING_RE);
    if (trailDecMatch) {
      label = trailDecMatch[1].trim();
      rawPrice = trailDecMatch[2];
    } else {
      const leadDecMatch = line.match(DECIMAL_LEADING_RE);
      if (leadDecMatch) {
        rawPrice = leadDecMatch[1];
        label = leadDecMatch[2].trim();
      } else if (usesWholeCurrency) {
        const wholeMatch = line.match(WHOLE_TRAILING_RE);
        if (wholeMatch) {
          const numVal = Number(wholeMatch[2].replace(/[^\d]/g, ''));
          const looksLikeYear = numVal >= 1990 && numVal <= 2035 && !row.rightColumnToken;
          const looksLikePhoneOrCode = numVal > 50_000;
          if (!looksLikeYear && !looksLikePhoneOrCode) {
            label = wholeMatch[1].trim();
            rawPrice = wholeMatch[2];
            allowWhole = true;
          }
        }
      }
    }

    if (!rawPrice) {
      if (
        !pastGrandTotal &&
        items.length > 0 &&
        /[a-zA-Z]{3,}/.test(line) &&
        !METADATA_LINE_RE.test(line) &&
        !PAYMENT_OR_IGNORE_RE.test(line) &&
        !isFuzzySubtotal(line) &&
        !GRAND_TOTAL_LINE_RE.test(line) &&
        !DATE_OR_TIME_ONLY_RE.test(line) &&
        line.length <= 48
      ) {
        pendingOrphanLabel = line;
      } else {
        pendingOrphanLabel = null;
      }
      continue;
    }

    const cents = parsePriceToCents(rawPrice, allowWhole);

    if (
      cents &&
      pendingOrphanLabel &&
      (/^\d{1,2}\s*[xX*]\s*[\d.,]+$/.test(label) || label.length <= 1)
    ) {
      label = `${pendingOrphanLabel} ${label}`.trim();
    }
    pendingOrphanLabel = null;

    if (!cents) continue;
    if (label.length < 2) continue;
    // Reject negative / discount / refund lines (e.g., $-102.98 or (12.00))
    if (
      /-\s*\d|\(\s*\d/.test(rawPrice) ||
      /\b(discount|disc|off|saved|promo|coupon)\b/i.test(label)
    ) {
      if (PAYMENT_OR_IGNORE_RE.test(label) && items.length > 0) {
        pastGrandTotal = true;
      }
      continue;
    }

    // Check summary lines before rejecting by generic patterns
    if (isFuzzySubtotal(label)) {
      detectedSubtotalCents = Math.max(detectedSubtotalCents, cents);
      if (items.length > 0) {
        pastGrandTotal = false;
      }
      continue;
    }

    if (
      TAX_LINE_RE.test(label) &&
      !TAX_FALSE_POSITIVE_RE.test(label) &&
      !GRAND_TOTAL_LINE_RE.test(label)
    ) {
      taxCents += cents;
      continue;
    }

    if (SERVICE_LINE_RE.test(label)) {
      serviceChargeCents += cents;
      continue;
    }

    if (TIP_LINE_RE.test(label)) {
      customTipCents += cents;
      continue;
    }

    if (GRAND_TOTAL_LINE_RE.test(label)) {
      detectedTotalCents = Math.max(detectedTotalCents, cents);
      if (items.length > 0) {
        pastGrandTotal = true;
      }
      continue;
    }

    if (PAYMENT_OR_IGNORE_RE.test(label)) {
      if (items.length > 0) {
        pastGrandTotal = true;
      }
      continue;
    }

    if (pastGrandTotal) {
      continue;
    }

    if (METADATA_LINE_RE.test(label)) {
      continue;
    }

    if (/[/:]\s*$/.test(label)) {
      continue;
    }

    const cleaned = cleanParsedItemName(label, cents);
    if (!cleaned) continue;

    items.push({
      name: cleaned.name,
      quantity: cleaned.quantity,
      totalCents: cents,
    });
  }

  // Sanity guard: drop any subtotal/total line that slipped in as an item
  if (items.length >= 2) {
    const totalSum = items.reduce((s, it) => s + it.totalCents, 0);
    const filtered = items.filter((it, idx) => {
      const othersSum = totalSum - it.totalCents;
      const prefixSum = items.slice(0, idx).reduce((s, p) => s + p.totalCents, 0);
      const fuzzySummaryName = /\b(sub|tot|ttl|amt|net|sum|bal|due|check|bill)\b/i.test(
        it.name.replace(/0/g, 'o').replace(/1/g, 'l')
      );

      if (
        (detectedTotalCents > 0 && it.totalCents === detectedTotalCents && othersSum > 0) ||
        (detectedSubtotalCents > 0 && it.totalCents === detectedSubtotalCents && othersSum > 0) ||
        (fuzzySummaryName && idx >= 1 && Math.abs(prefixSum - it.totalCents) <= 2) ||
        (idx === items.length - 1 && items.length >= 3 && Math.abs(prefixSum - it.totalCents) <= 2)
      ) {
        return false;
      }
      return true;
    });
    if (filtered.length > 0) {
      items.splice(0, items.length, ...filtered);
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

export function parseReceiptBoxes(
  boxes: OcrBoxLine[],
  imgWidth: number,
  imgHeight: number,
  rawText: string,
  previewDataUrl?: string
): LocalParsedReceipt {
  const reconstructed = reconstructRowsFromBoxes(boxes, imgWidth, imgHeight);
  const priceColThreshold = Math.max(
    imgWidth * 0.48,
    ...reconstructed.map((r) => r.maxRight * 0.52)
  );
  const rows = reconstructed.map((r) => {
    const lastTok = r.tokens[r.tokens.length - 1];
    return {
      text: r.text,
      rightColumnToken:
        lastTok && lastTok.left >= priceColThreshold ? lastTok.text : undefined,
    };
  });
  const boxParsed = parseRowsToReceipt(rows, rawText || rows.map((r) => r.text).join('\n'), previewDataUrl);
  if (boxParsed.items.length > 0) {
    return boxParsed;
  }
  return parseReceiptText(rawText, previewDataUrl);
}

export function parseReceiptText(
  rawText: string,
  previewDataUrl?: string
): LocalParsedReceipt {
  const rows = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2)
    .map((text) => ({ text }));
  return parseRowsToReceipt(rows, rawText, previewDataUrl);
}

export async function runLocalReceiptOcr(
  file: File,
  onProgress?: (statusText: string) => void
): Promise<LocalParsedReceipt> {
  onProgress?.('Preparing receipt image…');
  const decoded = await decodeImageForOcr(file);
  let nativeJpegBase64: string;
  let ocrCanvas: HTMLCanvasElement;
  let previewDataUrl: string | undefined;

  try {
    const built = buildPreparedCanvases(decoded);
    nativeJpegBase64 = built.nativeJpegBase64;
    ocrCanvas = built.ocrCanvas;
    previewDataUrl = built.previewDataUrl;
  } finally {
    decoded.cleanup();
  }

  // 1. In Android APK, use bundled Google ML Kit Text Recognition (fast, 100% offline, bounding-box aware)
  if (isNativeApp() && nativeJpegBase64) {
    try {
      onProgress?.('Reading receipt with on-device ML Kit…');
      const nativeRes = await NativeReceiptOcr.recognizeReceipt({
        imageBase64: nativeJpegBase64,
      });
      const parsed = parseReceiptBoxes(
        nativeRes.lines || [],
        nativeRes.width || ocrCanvas.width,
        nativeRes.height || ocrCanvas.height,
        nativeRes.text || '',
        previewDataUrl
      );
      if (parsed.items.length > 0) {
        return parsed;
      }
    } catch (nativeErr) {
      console.warn('[localReceiptOcr] Native ML Kit fallback to Tesseract:', nativeErr);
    }
  }

  // 2. Web / PWA fallback (or if ML Kit threw): Tesseract.js with SINGLE_BLOCK + bounding-box row pairing
  onProgress?.('Loading offline text reader…');
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        const pct = Math.round(m.progress * 100);
        onProgress?.(`Reading receipt on device (${pct}%)…`);
      }
    },
  });

  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      preserve_interword_spaces: '1',
    });

    const { data } = await worker.recognize(
      ocrCanvas,
      { rotateAuto: true },
      { text: true, blocks: true }
    );

    const boxes: OcrBoxLine[] = [];
    if (Array.isArray(data.blocks)) {
      for (const block of data.blocks) {
        for (const para of block.paragraphs || []) {
          for (const line of para.lines || []) {
            if (!line.text?.trim() || !line.bbox) continue;
            boxes.push({
              text: line.text.trim(),
              left: line.bbox.x0,
              top: line.bbox.y0,
              right: line.bbox.x1,
              bottom: line.bbox.y1,
            });
          }
        }
      }
    }

    const parsed =
      boxes.length > 0
        ? parseReceiptBoxes(boxes, ocrCanvas.width, ocrCanvas.height, data.text || '', previewDataUrl)
        : parseReceiptText(data.text || '', previewDataUrl);

    if (parsed.items.length === 0) {
      throw new Error(
        'Could not match clear item prices on that photo. Ensure the full receipt is sharp and flat, or start a Blank split.'
      );
    }
    return parsed;
  } finally {
    await worker.terminate().catch(() => {});
  }
}
