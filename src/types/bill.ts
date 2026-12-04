export interface BillItem {
  id: string;
  name: string;
  quantity: number;
  totalCents: number;
  claims: Record<string, number>; // participantId -> share weight
}

export interface Participant {
  id: string;
  name: string;
  color: string;
  settled: boolean;
}

export type PaymentMethod = 'venmo' | 'cashapp' | 'zelle' | 'paypal' | 'upi' | 'custom' | '';

export interface PaymentInfo {
  method: PaymentMethod;
  handle: string;
}

export interface BillRoom {
  id: string;
  merchantName: string;
  dateLabel: string;
  currency: string;
  items: BillItem[];
  taxCents: number;
  serviceChargeCents: number;
  tipMode: 'percent' | 'custom';
  tipPercent: number;
  customTipCents: number;
  participants: Participant[];
  paymentInfo: PaymentInfo;
  receiptImageDataUrl?: string;
  scanSource?: 'ai' | 'local';
  scanNote?: string;
  createdAt: number;
  updatedAt: number;
}

export type BillAction =
  | { type: 'toggleClaim'; itemId: string; participantId: string }
  | { type: 'setClaimWeight'; itemId: string; participantId: string; weight: number }
  | { type: 'splitItemAmongAll'; itemId: string }
  | { type: 'clearItemClaims'; itemId: string }
  | { type: 'splitQuantity'; itemId: string }
  | { type: 'updateItemPrice'; itemId: string; totalCents: number }
  | { type: 'updateItemName'; itemId: string; name: string }
  | { type: 'addItem'; id: string; name: string; totalCents: number; quantity?: number }
  | { type: 'deleteItem'; itemId: string }
  | {
      type: 'updateExtras';
      taxCents?: number;
      serviceChargeCents?: number;
      tipMode?: 'percent' | 'custom';
      tipPercent?: number;
      customTipCents?: number;
    }
  | { type: 'addParticipant'; id: string; name: string; color?: string }
  | { type: 'renameParticipant'; participantId: string; name: string }
  | { type: 'removeParticipant'; participantId: string }
  | { type: 'toggleSettled'; participantId: string }
  | { type: 'updatePaymentInfo'; method: PaymentMethod; handle: string }
  | { type: 'updateMerchant'; merchantName: string; dateLabel?: string };

export const SEAT_COLORS = [
  '#10B981', // Emerald
  '#0F172A', // Deep Navy
  '#F59E0B', // Amber Gold
  '#3B82F6', // Crisp Blue
  '#8B5CF6', // Violet
  '#EC4899', // Rose
  '#14B8A6', // Teal
  '#F97316', // Coral Orange
];

export const QUICK_FRIEND_NAMES = [
  'Alex',
  'Maya',
  'Liam',
  'Sam',
  'Priya',
  'Jordan',
  'Noah',
  'Chloe',
  'Taylor',
  'Elena',
];
