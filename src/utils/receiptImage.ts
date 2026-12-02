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

function drawSparkIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  const r = size / 2;
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + r * 0.18, cy - r * 0.18, cx + r, cy);
  ctx.quadraticCurveTo(cx + r * 0.18, cy + r * 0.18, cx, cy + r);
  ctx.quadraticCurveTo(cx - r * 0.18, cy + r * 0.18, cx - r, cy);
  ctx.quadraticCurveTo(cx - r * 0.18, cy - r * 0.18, cx, cy - r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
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

export interface GeneratedReceiptImage {
  dataUrl: string;
  blob: Blob;
}

export async function generateReceiptImage(
  bill: BillRoom,
  shareUrl: string,
  focusParticipantId?: string
): Promise<GeneratedReceiptImage> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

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

  // Pre-calculate total height accurately
  let h = 24; // top margin
  h += toothH;
  h += 92; // Merchant header + total summary
  h += 18; // divider

  for (const b of sections) {
    h += 40; // person header bar
    h += Math.max(1, b.lines.length) * 24; // item rows
    h += 12;
    if (b.taxCents > 0) h += 20;
    if (b.serviceChargeCents > 0) h += 20;
    if (b.tipCents > 0) h += 20;
    h += 24; // section bottom padding & divider
  }

  const hasPayment = bill.paymentInfo.handle.trim().length > 0;
  if (hasPayment) {
    h += 68;
  }

  h += 64; // SnapSplit footer tag + link
  h += toothH;
  h += 24; // bottom outer margin

  const canvas = document.createElement('canvas');
  canvas.width = outerW * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize receipt canvas.');
  }

  ctx.scale(scale, scale);

  // Soft canvas background
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(0, 0, outerW, h);

  // Subtle paper drop shadow
  const paperTop = 24 + toothH;
  const paperBottom = h - 24 - toothH;
  const paperBodyH = paperBottom - paperTop;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(paperX, paperTop, paperW, paperBodyH);
  ctx.restore();

  // Top & bottom serrated thermal receipt edges
  ctx.fillStyle = '#FFFFFF';
  drawZigzagEdge(ctx, paperX, 24, paperW, 14, toothH, true);
  drawZigzagEdge(ctx, paperX, paperBottom, paperW, 14, toothH, false);

  let y = paperTop + 22;

  // Brand micro-header
  drawSparkIcon(ctx, contentX + 8, y - 4, 15);
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Splitt', contentX + 22, y);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(bill.dateLabel || 'RECEIPT SPLIT', contentX + contentW, y);

  y += 28;

  // Merchant title
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 21px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(truncateText(ctx, bill.merchantName.toUpperCase(), contentW), contentX, y);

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

    // Owed badge / total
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

    y += 10;
    if (sIdx < sections.length - 1) {
      drawDashedLine(ctx, contentX, y, contentX + contentW, '#E2E8F0');
      y += 22;
    }
  }

  // Optional payment details strip
  if (hasPayment) {
    y += 4;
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
    ctx.fillText(truncateText(ctx, bill.paymentInfo.handle.trim(), contentW - 28), contentX + 14, y + 38);

    y += 64;
  }

  // Footer Splitt tag + link
  drawDashedLine(ctx, contentX, y, contentX + contentW);
  y += 20;

  drawSparkIcon(ctx, contentX + 7, y - 4, 13);
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 11.5px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Split in 10s with Splitt', contentX + 19, y);

  y += 17;
  const cleanUrl = shareUrl.replace(/^https?:\/\//, '');
  ctx.fillStyle = '#10B981';
  ctx.font = '500 10.5px "JetBrains Mono", monospace';
  ctx.fillText(truncateText(ctx, cleanUrl, contentW), contentX, y);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Could not export PNG receipt image.'));
    }, 'image/png');
  });

  return { dataUrl, blob };
}
