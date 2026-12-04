import { Capacitor } from '@capacitor/core';
import { SEAT_COLORS, type BillRoom } from '../types/bill.ts';
import type { LocalParsedReceipt } from './localReceiptOcr.ts';

const DEFAULT_NATIVE_SERVER_URL =
  'https://ais-pre-ubs4lrgc3diccirpj6mibu-993456998875.asia-southeast1.run.app';

const LOCAL_BILLS_STORAGE_KEY = 'splitt_local_bills_v1';

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getBackendOrigin(): string {
  const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_API_BASE_URL;
  if (envUrl && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  if (isNativeApp()) {
    return DEFAULT_NATIVE_SERVER_URL;
  }
  return '';
}

export function getApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const origin = getBackendOrigin();
  return origin ? `${origin}${normalized}` : normalized;
}

export function getWsUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const origin = getBackendOrigin();
  if (origin) {
    return `${origin.replace(/^http/, 'ws')}${normalized}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${normalized}`;
}

function readLocalBillMap(): Record<string, BillRoom> {
  try {
    const raw = localStorage.getItem(LOCAL_BILLS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, BillRoom>) : {};
  } catch {
    return {};
  }
}

function writeLocalBillMap(map: Record<string, BillRoom>) {
  try {
    localStorage.setItem(LOCAL_BILLS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

export function saveLocalBillRoom(bill: BillRoom): BillRoom {
  const map = readLocalBillMap();
  map[bill.id] = bill;

  // Keep only the 8 most recent bills, and keep receipt photos only on the 2 newest to minimize User Data
  const sorted = Object.values(map).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const pruned: Record<string, BillRoom> = {};
  sorted.slice(0, 8).forEach((entry, idx) => {
    if (idx >= 2 && entry.receiptImageDataUrl) {
      const { receiptImageDataUrl: _drop, ...rest } = entry;
      pruned[entry.id] = rest;
    } else {
      pruned[entry.id] = entry;
    }
  });

  writeLocalBillMap(pruned);
  return bill;
}

export function loadLocalBillRoom(billId: string): BillRoom | null {
  const map = readLocalBillMap();
  return map[billId] || null;
}

export function createOfflineBillRoom(options: {
  preset?: 'sample' | 'blank';
  parsedBill?: LocalParsedReceipt;
  scanNote?: string;
}): BillRoom {
  const now = Date.now();
  const id = `loc_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  if (options.parsedBill) {
    const bill: BillRoom = {
      id,
      merchantName: options.parsedBill.merchantName || 'Scanned Receipt',
      dateLabel: options.parsedBill.dateLabel || new Date().toLocaleDateString(),
      currency: options.parsedBill.currency || '$',
      items: options.parsedBill.items.map((it, idx) => ({
        id: `item_${idx + 1}`,
        name: it.name,
        quantity: Math.max(1, it.quantity || 1),
        totalCents: Math.max(0, it.totalCents || 0),
        claims: {},
      })),
      taxCents: Math.max(0, options.parsedBill.taxCents || 0),
      serviceChargeCents: Math.max(0, options.parsedBill.serviceChargeCents || 0),
      tipMode: options.parsedBill.customTipCents > 0 ? 'custom' : 'percent',
      tipPercent: options.parsedBill.customTipCents > 0 ? 0 : 18,
      customTipCents: Math.max(0, options.parsedBill.customTipCents || 0),
      participants: [
        { id: 'p_1', name: 'Me', color: SEAT_COLORS[0], settled: false },
        { id: 'p_2', name: 'Alex', color: SEAT_COLORS[1], settled: false },
      ],
      paymentInfo: { method: '', handle: '' },
      receiptImageDataUrl: options.parsedBill.receiptImageDataUrl,
      scanSource: 'local',
      scanNote: options.scanNote,
      createdAt: now,
      updatedAt: now,
    };
    return saveLocalBillRoom(bill);
  }

  if (options.preset === 'sample') {
    const bill: BillRoom = {
      id,
      merchantName: 'Osteria Verde',
      dateLabel: new Date().toLocaleDateString(),
      currency: '$',
      items: [
        { id: 'i_1', name: 'Burrata & Heirloom Tomato', quantity: 1, totalCents: 1900, claims: { p_1: 1, p_2: 1 } },
        { id: 'i_2', name: 'Truffle Tagliatelle', quantity: 1, totalCents: 2800, claims: { p_1: 1 } },
        { id: 'i_3', name: 'Wood-Fired Branzino', quantity: 1, totalCents: 3600, claims: { p_2: 1 } },
        { id: 'i_4', name: 'Cacio e Pepe', quantity: 1, totalCents: 2400, claims: { p_3: 1 } },
        { id: 'i_5', name: 'Prime Ribeye Tagliata', quantity: 1, totalCents: 5400, claims: { p_4: 1 } },
        { id: 'i_6', name: 'Bottle Vermentino', quantity: 1, totalCents: 6800, claims: { p_1: 1, p_2: 1, p_3: 1, p_4: 1 } },
      ],
      taxCents: 2033,
      serviceChargeCents: 0,
      tipMode: 'percent',
      tipPercent: 18,
      customTipCents: 0,
      participants: [
        { id: 'p_1', name: 'Alex', color: SEAT_COLORS[0], settled: false },
        { id: 'p_2', name: 'Maya', color: SEAT_COLORS[1], settled: false },
        { id: 'p_3', name: 'Sam', color: SEAT_COLORS[2], settled: false },
        { id: 'p_4', name: 'Jordan', color: SEAT_COLORS[3], settled: false },
      ],
      paymentInfo: { method: '', handle: '' },
      createdAt: now,
      updatedAt: now,
    };
    return saveLocalBillRoom(bill);
  }

  const bill: BillRoom = {
    id,
    merchantName: 'New Bill Split',
    dateLabel: new Date().toLocaleDateString(),
    currency: '$',
    items: [
      { id: 'i_1', name: 'Shared Item', quantity: 1, totalCents: 1500, claims: { p_1: 1, p_2: 1 } },
    ],
    taxCents: 0,
    serviceChargeCents: 0,
    tipMode: 'percent',
    tipPercent: 18,
    customTipCents: 0,
    participants: [
      { id: 'p_1', name: 'Me', color: SEAT_COLORS[0], settled: false },
      { id: 'p_2', name: 'Friend 2', color: SEAT_COLORS[1], settled: false },
    ],
    paymentInfo: { method: '', handle: '' },
    createdAt: now,
    updatedAt: now,
  };
  return saveLocalBillRoom(bill);
}
