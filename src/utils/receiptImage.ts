import nebulaBgUrl from '../assets/images/splitt-nebula-bg.jpg';
import wordmarkUrl from '../assets/images/splitt-wordmark.png';
import type { BillRoom } from '../types/bill.ts';
import { computeBillSummary, formatMoney, type PersonBreakdown } from './splitMath.ts';

function drawZigzagEdge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  toothWidth: number,
  toothHeight: number,
  pointingUp: boolean
) {
  ctx.beginPath();
  if (pointingUp) {
    ctx.moveTo(x, y + toothHeight);
    const count = Math.floor(width / toothWidth);
    const actualTooth = width / count;
    for (let i = 0; i < count; i++) {
      const startX = x + i * actualTooth;
      ctx.lineTo(startX + actualTooth / 2, y);
      ctx.lineTo(startX + actualTooth, y + toothHeight);
    }
    ctx.lineTo(x + width, y + toothHeight + 2);
    ctx.lineTo(x, y + toothHeight + 2);
  } else {
    ctx.moveTo(x, y);
    const count = Math.floor(width / toothWidth);
    const actualTooth = width / count;
    for (let i = 0; i < count; i++) {
      const startX = x + i * actualTooth;
      ctx.lineTo(startX + actualTooth / 2, y + toothHeight);
      ctx.lineTo(startX + actualTooth, y);
    }
    ctx.lineTo(x + width, y - 2);
    ctx.lineTo(x, y - 2);
  }
  ctx.closePath();
  ctx.fill();
}

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  color = '#CBD5E1'
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawNebulaFallback(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#0D2B2F');
  grad.addColorStop(0.28, '#4E2E8D');
  grad.addColorStop(0.55, '#8A2BE2');
  grad.addColorStop(0.8, '#458AC2');
  grad.addColorStop(1, '#12E29B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

export interface GeneratedReceiptImage {
  dataUrl: string;
  blob: Blob;
}

export async function generateReceiptImage(
  bill: BillRoom,
  focusParticipantId?: string
): Promise<GeneratedReceiptImage> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const [bgImg, logoImg] = await Promise.all([
    loadImageElement(nebulaBgUrl),
    loadImageElement(wordmarkUrl),
  ]);

  const summary = computeBillSummary(bill);
  const activeBreakdowns: PersonBreakdown[] = summary.breakdowns.filter((b) => {
    if (focusParticipantId) return b.participant.id === focusParticipantId;
    return b.lines.length > 0 || b.totalCents > 0;
  });

  const sections =
    activeBreakdowns.length > 0 ? activeBreakdowns : summary.breakdowns.slice(0, 1);

  const scale = 2;
  const outerW = 460;
  const padOuter = 20;
  const paperX = padOuter;
  const paperW = outerW - padOuter * 2;
  const innerPad = 24;
  const contentX = paperX + innerPad;
  const contentW = paperW - innerPad * 2;
  const toothH = 9;
  const topBrandSpace = 68;
  const bottomOuterMargin = 26;

  // Pre-calculate total height accurately
  let h = topBrandSpace;
  h += toothH;
  h += 72; // Merchant title + total summary
  h += 18; // divider

  for (let i = 0; i < sections.length; i++) {
    const b = sections[i];
    h += 40; // person header bar
    h += Math.max(1, b.lines.length) * 24; // item rows
    h += 6;
    if (b.taxCents > 0) h += 20;
    if (b.serviceChargeCents > 0) h += 20;
    if (b.tipCents > 0) h += 20;
    h += i < sections.length - 1 ? 30 : 12;
  }

  const hasPayment = bill.paymentInfo.handle.trim().length > 0;
  if (hasPayment) {
    h += 64;
  }

  h += 16; // clean bottom paper padding before teeth
  h += toothH;
  h += bottomOuterMargin;

  const canvas = document.createElement('canvas');
  canvas.width = outerW * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize receipt canvas.');
  }

  ctx.scale(scale, scale);

  // Lush pine -> purple -> mint nebula backdrop
  if (bgImg) {
    ctx.drawImage(bgImg, 0, 0, outerW, h);
  } else {
    drawNebulaFallback(ctx, outerW, h);
  }

  // Crisp top-left Splitt. wordmark (matching the attached nebula banner)
  if (logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) {
    const logoH = 34;
    const logoW = Math.round((logoImg.naturalWidth / logoImg.naturalHeight) * logoH);
    ctx.drawImage(logoImg, padOuter + 2, 18, logoW, logoH);
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    const text = 'Splitt';
    ctx.fillText(text, padOuter + 2, 44);
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = '#03FA21';
    ctx.beginPath();
    ctx.arc(padOuter + 2 + tw + 6, 40, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Receipt paper geometry & crisp elevation over gradient
  const paperTop = topBrandSpace + toothH;
  const paperBottom = h - bottomOuterMargin - toothH;
  const paperBodyH = paperBottom - paperTop;

  ctx.save();
  ctx.shadowColor = 'rgba(11, 15, 25, 0.28)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(paperX, paperTop, paperW, paperBodyH);
  ctx.restore();

  // Top & bottom serrated thermal receipt edges
  ctx.fillStyle = '#FFFFFF';
  drawZigzagEdge(ctx, paperX, topBrandSpace, paperW, 14, toothH, true);
  drawZigzagEdge(ctx, paperX, paperBottom, paperW, 14, toothH, false);

  let y = paperTop + 26;

  // Date right-aligned cleanly on merchant baseline
  const dateText = (bill.dateLabel || '').trim();
  let dateW = 0;
  if (dateText) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(dateText, contentX + contentW, y - 2);
    dateW = ctx.measureText(dateText).width + 12;
  }

  // Merchant title
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    truncateText(ctx, bill.merchantName.toUpperCase(), contentW - dateW),
    contentX,
    y
  );

  y += 22;
  ctx.fillStyle = '#475569';
  ctx.font = '500 12px "DM Sans", system-ui, sans-serif';
  const totalLabel = `Bill Total ${formatMoney(summary.grandTotalCents, bill.currency)}`;
  const tipLabel =
    summary.tipCents > 0
      ? bill.tipMode === 'percent'
        ? ` · ${bill.tipPercent}% tip`
        : ' · custom tip'
      : '';
  ctx.fillText(`${totalLabel}${tipLabel}`, contentX, y);

  y += 18;
  drawDashedLine(ctx, contentX, y, contentX + contentW);
  y += 22;

  // Each person's receipt breakdown
  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const b = sections[sIdx];

    // Person header bar
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.roundRect(contentX, y - 16, contentW, 32, 6);
    ctx.fill();

    // Person color dot
    ctx.fillStyle = b.participant.color || '#10B981';
    ctx.beginPath();
    ctx.arc(contentX + 12, y, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 14px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    const nameLabel = b.participant.settled
      ? `${b.participant.name} (PAID)`
      : b.participant.name;
    ctx.fillText(truncateText(ctx, nameLabel, contentW - 120), contentX + 24, y + 4.5);

    // Person total
    ctx.fillStyle = b.participant.settled ? '#10B981' : '#0F172A';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(formatMoney(b.totalCents, bill.currency), contentX + contentW - 10, y + 5);

    y += 32;

    if (b.lines.length === 0) {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '400 12px "DM Sans", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('No items assigned', contentX + 4, y);
      y += 24;
    } else {
      for (const line of b.lines) {
        const shareTag =
          line.shareDenominator > line.shareNumerator
            ? ` (${line.shareNumerator}/${line.shareDenominator})`
            : '';
        ctx.fillStyle = '#334155';
        ctx.font = '500 12.5px "DM Sans", system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(
          truncateText(ctx, `${line.name}${shareTag}`, contentW - 86),
          contentX + 4,
          y
        );

        ctx.fillStyle = '#0F172A';
        ctx.font = '500 12.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(formatMoney(line.shareCents, bill.currency), contentX + contentW - 4, y);
        y += 24;
      }
    }

    y += 2;

    const drawSubLine = (label: string, cents: number) => {
      ctx.fillStyle = '#64748B';
      ctx.font = '400 11.5px "DM Sans", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, contentX + 4, y);

      ctx.fillStyle = '#475569';
      ctx.font = '500 11.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(formatMoney(cents, bill.currency), contentX + contentW - 4, y);
      y += 20;
    };

    if (b.taxCents > 0) drawSubLine('Proportional tax', b.taxCents);
    if (b.serviceChargeCents > 0) drawSubLine('Service charge', b.serviceChargeCents);
    if (b.tipCents > 0) drawSubLine('Proportional tip', b.tipCents);

    if (sIdx < sections.length - 1) {
      y += 10;
      drawDashedLine(ctx, contentX, y, contentX + contentW, '#E2E8F0');
      y += 22;
    }
  }

  // Optional payment details strip
  if (hasPayment) {
    y += 12;
    ctx.fillStyle = '#ECFDF5';
    ctx.beginPath();
    ctx.roundRect(contentX, y, contentW, 50, 8);
    ctx.fill();

    ctx.strokeStyle = '#A7F3D0';
    ctx.lineWidth = 1;
    ctx.stroke();

    const methodText = bill.paymentInfo.method
      ? bill.paymentInfo.method.toUpperCase()
      : 'SETTLE UP';

    ctx.fillStyle = '#065F46';
    ctx.font = '700 10.5px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`PAY VIA ${methodText}`, contentX + 14, y + 19);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 13.5px "JetBrains Mono", monospace';
    ctx.fillText(
      truncateText(ctx, bill.paymentInfo.handle.trim(), contentW - 28),
      contentX + 14,
      y + 38
    );
  }

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Could not export PNG receipt image.'));
    }, 'image/png');
  });

  return { dataUrl, blob };
}
