import type { BillItem, BillRoom, Participant } from '../types/bill.ts';

export interface PersonItemLine {
  itemId: string;
  name: string;
  fullPriceCents: number;
  shareCents: number;
  shareNumerator: number;
  shareDenominator: number;
}

export interface PersonBreakdown {
  participant: Participant;
  lines: PersonItemLine[];
  itemsCents: number;
  taxCents: number;
  serviceChargeCents: number;
  tipCents: number;
  totalCents: number;
}

export interface BillSummary {
  itemsSubtotalCents: number;
  claimedItemsCents: number;
  unclaimedItemsCents: number;
  unclaimedItemCount: number;
  taxCents: number;
  serviceChargeCents: number;
  tipCents: number;
  grandTotalCents: number;
  breakdowns: PersonBreakdown[];
  allClaimed: boolean;
}

export function formatMoney(cents: number, currency = '$'): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const sign = safeCents < 0 ? '-' : '';
  const abs = Math.abs(safeCents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}${currency}${dollars.toLocaleString('en-US')}.${rem.toString().padStart(2, '0')}`;
}

/**
 * Hamilton (largest-remainder) apportionment so integer cent shares sum exactly to targetCents.
 */
function apportionCents(targetCents: number, weights: number[]): number[] {
  const totalWeight = weights.reduce((acc, w) => acc + (w > 0 ? w : 0), 0);
  if (targetCents <= 0 || totalWeight <= 0) {
    return weights.map(() => 0);
  }

  const exactShares = weights.map((w) => (w > 0 ? (targetCents * w) / totalWeight : 0));
  const floored = exactShares.map((s) => Math.floor(s));
  let remainder = targetCents - floored.reduce((acc, v) => acc + v, 0);

  const ranked = exactShares
    .map((s, idx) => ({ idx, frac: s - floored[idx], weight: weights[idx] }))
    .filter((entry) => entry.weight > 0)
    .sort((a, b) => b.frac - a.frac || a.idx - b.idx);

  let cursor = 0;
  while (remainder > 0 && ranked.length > 0) {
    floored[ranked[cursor % ranked.length].idx] += 1;
    remainder -= 1;
    cursor += 1;
  }

  return floored;
}

export function getItemTotalShares(item: BillItem): number {
  return Object.values(item.claims).reduce((sum, w) => sum + (w > 0 ? w : 0), 0);
}

export function computeBillSummary(bill: BillRoom): BillSummary {
  const itemsSubtotalCents = bill.items.reduce((sum, item) => sum + Math.max(0, item.totalCents), 0);
  const taxCents = Math.max(0, bill.taxCents);
  const serviceChargeCents = Math.max(0, bill.serviceChargeCents);
  const tipCents =
    bill.tipMode === 'custom'
      ? Math.max(0, bill.customTipCents)
      : Math.round((itemsSubtotalCents * Math.max(0, bill.tipPercent)) / 100);

  const grandTotalCents = itemsSubtotalCents + taxCents + serviceChargeCents + tipCents;

  const participantIndexMap = new Map<string, number>();
  bill.participants.forEach((p, idx) => participantIndexMap.set(p.id, idx));

  const perPersonLines: PersonItemLine[][] = bill.participants.map(() => []);
  const perPersonItemsCents: number[] = bill.participants.map(() => 0);

  let claimedItemsCents = 0;
  let unclaimedItemCount = 0;

  for (const item of bill.items) {
    const activeEntries = Object.entries(item.claims).filter(
      ([pid, weight]) => weight > 0 && participantIndexMap.has(pid)
    );
    const totalWeight = activeEntries.reduce((sum, [, w]) => sum + w, 0);

    if (totalWeight <= 0) {
      unclaimedItemCount += 1;
      continue;
    }

    claimedItemsCents += Math.max(0, item.totalCents);
    const weights = activeEntries.map(([, w]) => w);
    const shares = apportionCents(Math.max(0, item.totalCents), weights);

    activeEntries.forEach(([pid, weight], idx) => {
      const pIdx = participantIndexMap.get(pid);
      if (pIdx === undefined) return;
      const shareCents = shares[idx];
      perPersonItemsCents[pIdx] += shareCents;
      perPersonLines[pIdx].push({
        itemId: item.id,
        name: item.name,
        fullPriceCents: item.totalCents,
        shareCents,
        shareNumerator: weight,
        shareDenominator: totalWeight,
      });
    });
  }

  const unclaimedItemsCents = Math.max(0, itemsSubtotalCents - claimedItemsCents);
  const allClaimed = unclaimedItemCount === 0 && itemsSubtotalCents > 0;

  // Proportional tax, service charge, and tip
  let perPersonTax: number[];
  let perPersonService: number[];
  let perPersonTip: number[];

  if (allClaimed && claimedItemsCents > 0) {
    // Exact penny-accurate apportionment across participants
    perPersonTax = apportionCents(taxCents, perPersonItemsCents);
    perPersonService = apportionCents(serviceChargeCents, perPersonItemsCents);
    perPersonTip = apportionCents(tipCents, perPersonItemsCents);
  } else if (itemsSubtotalCents > 0) {
    // Stable proportional preview while items are still being claimed
    perPersonTax = perPersonItemsCents.map((c) => Math.round((taxCents * c) / itemsSubtotalCents));
    perPersonService = perPersonItemsCents.map((c) =>
      Math.round((serviceChargeCents * c) / itemsSubtotalCents)
    );
    perPersonTip = perPersonItemsCents.map((c) => Math.round((tipCents * c) / itemsSubtotalCents));
  } else {
    perPersonTax = bill.participants.map(() => 0);
    perPersonService = bill.participants.map(() => 0);
    perPersonTip = bill.participants.map(() => 0);
  }

  const breakdowns: PersonBreakdown[] = bill.participants.map((participant, idx) => {
    const itemsCents = perPersonItemsCents[idx];
    const pTax = perPersonTax[idx];
    const pService = perPersonService[idx];
    const pTip = perPersonTip[idx];
    return {
      participant,
      lines: perPersonLines[idx],
      itemsCents,
      taxCents: pTax,
      serviceChargeCents: pService,
      tipCents: pTip,
      totalCents: itemsCents + pTax + pService + pTip,
    };
  });

  return {
    itemsSubtotalCents,
    claimedItemsCents,
    unclaimedItemsCents,
    unclaimedItemCount,
    taxCents,
    serviceChargeCents,
    tipCents,
    grandTotalCents,
    breakdowns,
    allClaimed,
  };
}

export function buildShareText(bill: BillRoom, summary: BillSummary, shareUrl: string): string {
  const lines: string[] = [
    `${bill.merchantName} — Split via Splitt`,
    `Total: ${formatMoney(summary.grandTotalCents, bill.currency)}`,
    '',
  ];

  for (const b of summary.breakdowns) {
    if (b.totalCents <= 0 && b.lines.length === 0) continue;
    lines.push(`${b.participant.name}: ${formatMoney(b.totalCents, bill.currency)}`);
  }

  if (bill.paymentInfo.handle.trim()) {
    const label = bill.paymentInfo.method ? bill.paymentInfo.method.toUpperCase() : 'Pay';
    lines.push('', `${label}: ${bill.paymentInfo.handle.trim()}`);
  }

  lines.push('', `Tap your items or view receipt: ${shareUrl}`);
  return lines.join('\n');
}
