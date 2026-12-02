import type { BillAction, BillItem, BillRoom } from '../types/bill.ts';
import { SEAT_COLORS } from '../types/bill.ts';

export function applyBillAction(bill: BillRoom, action: BillAction): BillRoom {
  const now = Date.now();

  switch (action.type) {
    case 'toggleClaim': {
      const items = bill.items.map((item) => {
        if (item.id !== action.itemId) return item;
        const claims = { ...item.claims };
        if (claims[action.participantId] && claims[action.participantId] > 0) {
          delete claims[action.participantId];
        } else {
          claims[action.participantId] = 1;
        }
        return { ...item, claims };
      });
      return { ...bill, items, updatedAt: now };
    }

    case 'setClaimWeight': {
      const safeWeight = Math.max(0, Math.min(20, Math.round(action.weight)));
      const items = bill.items.map((item) => {
        if (item.id !== action.itemId) return item;
        const claims = { ...item.claims };
        if (safeWeight <= 0) {
          delete claims[action.participantId];
        } else {
          claims[action.participantId] = safeWeight;
        }
        return { ...item, claims };
      });
      return { ...bill, items, updatedAt: now };
    }

    case 'splitItemAmongAll': {
      if (bill.participants.length === 0) return bill;
      const items = bill.items.map((item) => {
        if (item.id !== action.itemId) return item;
        const allAlreadyClaimed = bill.participants.every(
          (p) => (item.claims[p.id] ?? 0) > 0
        );
        if (allAlreadyClaimed) {
          return { ...item, claims: {} };
        }
        const claims: Record<string, number> = {};
        for (const p of bill.participants) {
          claims[p.id] = 1;
        }
        return { ...item, claims };
      });
      return { ...bill, items, updatedAt: now };
    }

    case 'clearItemClaims': {
      const items = bill.items.map((item) =>
        item.id === action.itemId ? { ...item, claims: {} } : item
      );
      return { ...bill, items, updatedAt: now };
    }

    case 'splitQuantity': {
      const target = bill.items.find((i) => i.id === action.itemId);
      if (!target || target.quantity <= 1) return bill;
      const qty = Math.min(12, Math.max(2, Math.round(target.quantity)));
      const baseCents = Math.floor(target.totalCents / qty);
      const rem = target.totalCents - baseCents * qty;
      const newRows: BillItem[] = [];
      for (let i = 0; i < qty; i++) {
        newRows.push({
          id: `${target.id}_q${i + 1}`,
          name: `${target.name} (${i + 1}/${qty})`,
          quantity: 1,
          totalCents: baseCents + (i < rem ? 1 : 0),
          claims: {},
        });
      }
      const items = bill.items.flatMap((i) => (i.id === action.itemId ? newRows : [i]));
      return { ...bill, items, updatedAt: now };
    }

    case 'updateItemPrice': {
      const safeCents = Math.max(0, Math.min(10_000_000, Math.round(action.totalCents)));
      const items = bill.items.map((item) =>
        item.id === action.itemId ? { ...item, totalCents: safeCents } : item
      );
      return { ...bill, items, updatedAt: now };
    }

    case 'updateItemName': {
      const trimmed = action.name.trim().slice(0, 80);
      if (!trimmed) return bill;
      const items = bill.items.map((item) =>
        item.id === action.itemId ? { ...item, name: trimmed } : item
      );
      return { ...bill, items, updatedAt: now };
    }

    case 'addItem': {
      if (bill.items.some((i) => i.id === action.id)) return bill;
      const trimmed = action.name.trim().slice(0, 80) || 'Added Item';
      const safeCents = Math.max(0, Math.min(10_000_000, Math.round(action.totalCents)));
      const newItem: BillItem = {
        id: action.id,
        name: trimmed,
        quantity: Math.max(1, Math.round(action.quantity ?? 1)),
        totalCents: safeCents,
        claims: {},
      };
      return { ...bill, items: [...bill.items, newItem], updatedAt: now };
    }

    case 'deleteItem': {
      const items = bill.items.filter((item) => item.id !== action.itemId);
      return { ...bill, items, updatedAt: now };
    }

    case 'updateExtras': {
      return {
        ...bill,
        taxCents:
          action.taxCents !== undefined
            ? Math.max(0, Math.min(10_000_000, Math.round(action.taxCents)))
            : bill.taxCents,
        serviceChargeCents:
          action.serviceChargeCents !== undefined
            ? Math.max(0, Math.min(10_000_000, Math.round(action.serviceChargeCents)))
            : bill.serviceChargeCents,
        tipMode: action.tipMode ?? bill.tipMode,
        tipPercent:
          action.tipPercent !== undefined
            ? Math.max(0, Math.min(100, Number(action.tipPercent)))
            : bill.tipPercent,
        customTipCents:
          action.customTipCents !== undefined
            ? Math.max(0, Math.min(10_000_000, Math.round(action.customTipCents)))
            : bill.customTipCents,
        updatedAt: now,
      };
    }

    case 'addParticipant': {
      if (bill.participants.some((p) => p.id === action.id)) return bill;
      if (bill.participants.length >= 24) return bill;
      const cleanName = action.name.trim().slice(0, 32) || `Friend ${bill.participants.length + 1}`;
      const color =
        action.color || SEAT_COLORS[bill.participants.length % SEAT_COLORS.length];
      return {
        ...bill,
        participants: [
          ...bill.participants,
          { id: action.id, name: cleanName, color, settled: false },
        ],
        updatedAt: now,
      };
    }

    case 'renameParticipant': {
      const cleanName = action.name.trim().slice(0, 32);
      if (!cleanName) return bill;
      const participants = bill.participants.map((p) =>
        p.id === action.participantId ? { ...p, name: cleanName } : p
      );
      return { ...bill, participants, updatedAt: now };
    }

    case 'removeParticipant': {
      if (bill.participants.length <= 1) return bill;
      const participants = bill.participants.filter((p) => p.id !== action.participantId);
      const items = bill.items.map((item) => {
        if (!item.claims[action.participantId]) return item;
        const claims = { ...item.claims };
        delete claims[action.participantId];
        return { ...item, claims };
      });
      return { ...bill, participants, items, updatedAt: now };
    }

    case 'toggleSettled': {
      const participants = bill.participants.map((p) =>
        p.id === action.participantId ? { ...p, settled: !p.settled } : p
      );
      return { ...bill, participants, updatedAt: now };
    }

    case 'updatePaymentInfo': {
      return {
        ...bill,
        paymentInfo: {
          method: action.method,
          handle: action.handle.trim().slice(0, 80),
        },
        updatedAt: now,
      };
    }

    case 'updateMerchant': {
      const merchantName = action.merchantName.trim().slice(0, 64) || bill.merchantName;
      const dateLabel = action.dateLabel ? action.dateLabel.trim().slice(0, 32) : bill.dateLabel;
      return { ...bill, merchantName, dateLabel, updatedAt: now };
    }

    default:
      return bill;
  }
}
