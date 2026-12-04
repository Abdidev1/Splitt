import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  ListChecks,
  Moon,
  Pencil,
  Plus,
  Receipt,
  Share2,
  Split,
  Sun,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { BillAction, BillItem, BillRoom, PaymentMethod } from '../types/bill.ts';
import { QUICK_FRIEND_NAMES, SEAT_COLORS } from '../types/bill.ts';
import { applyBillAction } from '../utils/billReducer.ts';
import { computeBillSummary, formatMoney, getItemTotalShares } from '../utils/splitMath.ts';
import { SnapSplitLogo } from './SnapSplitLogo.tsx';
import { QuickPriceKeypad } from './QuickPriceKeypad.tsx';
import { ShareReceiptModal } from './ShareReceiptModal.tsx';
import { MetaballButton } from './MetaballButton.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { getApiUrl, getWsUrl, saveLocalBillRoom } from '../utils/apiBase.ts';

interface BillWorkspaceProps {
  initialBill: BillRoom;
  onBackHome: () => void;
  onBillUpdated?: (bill: BillRoom) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

type KeypadTarget =
  | { kind: 'item'; itemId: string; title: string; cents: number }
  | { kind: 'tax'; title: string; cents: number }
  | { kind: 'service'; title: string; cents: number }
  | { kind: 'customTip'; title: string; cents: number }
  | { kind: 'newItem'; title: string; cents: number };

const PAYMENT_PREF_KEY = 'snapsplit_payment_pref';

export function BillWorkspace({
  initialBill,
  onBackHome,
  onBillUpdated,
  isDark,
  onToggleTheme,
}: BillWorkspaceProps) {
  const [bill, setBill] = useState<BillRoom>(initialBill);
  const [presenceCount, setPresenceCount] = useState<number>(1);
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  const seatStorageKey = `snapsplit_seat_${initialBill.id}`;
  const [activeSeatId, setActiveSeatId] = useState<string>(() => {
    const saved = localStorage.getItem(seatStorageKey);
    if (saved && initialBill.participants.some((p) => p.id === saved)) {
      return saved;
    }
    return initialBill.participants[0]?.id || 'p_1';
  });

  const [mobileTab, setMobileTab] = useState<'items' | 'summary'>('items');
  const [showAddFriendTray, setShowAddFriendTray] = useState(false);
  const [customFriendName, setCustomFriendName] = useState('');
  const [renamingSeatId, setRenamingSeatId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [showReceiptPhoto, setShowReceiptPhoto] = useState(false);
  const [receiptPhotoFailed, setReceiptPhotoFailed] = useState(false);
  const [keypadTarget, setKeypadTarget] = useState<KeypadTarget | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const [showAddItemRow, setShowAddItemRow] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [editingMerchant, setEditingMerchant] = useState(false);
  const [merchantDraft, setMerchantDraft] = useState(initialBill.merchantName);
  const [showLocalNotice, setShowLocalNotice] = useState(initialBill.scanSource === 'local');

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const shareUrl = `${window.location.origin}/b/${bill.id}`;
  const summary = useMemo(() => computeBillSummary(bill), [bill]);

  useEffect(() => {
    if (!bill.participants.some((p) => p.id === activeSeatId) && bill.participants.length > 0) {
      setActiveSeatId(bill.participants[0].id);
    }
  }, [bill.participants, activeSeatId]);

  useEffect(() => {
    localStorage.setItem(seatStorageKey, activeSeatId);
  }, [seatStorageKey, activeSeatId]);

  useEffect(() => {
    onBillUpdated?.(bill);
  }, [bill, onBillUpdated]);

  useEffect(() => {
    if (!bill.paymentInfo.handle) {
      try {
        const raw = localStorage.getItem(PAYMENT_PREF_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as { method?: PaymentMethod; handle?: string };
          if (saved.handle) {
            dispatchAction({
              type: 'updatePaymentInfo',
              method: saved.method || 'venmo',
              handle: saved.handle,
            });
          }
        }
      } catch {
        // Ignore storage errors
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bill.id]);

  useEffect(() => {
    if (bill.id.startsWith('loc_')) {
      setWsConnected(false);
      return;
    }

    let closedByUnmount = false;

    function connect() {
      if (closedByUnmount) return;
      const ws = new WebSocket(getWsUrl(`/ws?billId=${encodeURIComponent(bill.id)}`));
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'sync' }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            bill?: BillRoom;
            presenceCount?: number;
          };
          if (msg.type === 'state' && msg.bill) {
            setBill(msg.bill);
            if (typeof msg.presenceCount === 'number') {
              setPresenceCount(msg.presenceCount);
            }
          } else if (msg.type === 'presence' && typeof msg.presenceCount === 'number') {
            setPresenceCount(msg.presenceCount);
          }
        } catch {
          // Ignore invalid socket frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        wsRef.current = null;
        if (!closedByUnmount) {
          reconnectTimerRef.current = window.setTimeout(connect, 1800);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
    };
  }, [bill.id]);

  const dispatchAction = (action: BillAction) => {
    setBill((prev) => {
      const next = applyBillAction(prev, action);
      saveLocalBillRoom(next);
      return next;
    });

    if (bill.id.startsWith('loc_')) {
      return;
    }

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'action', action }));
    } else {
      void fetch(getApiUrl(`/api/bills/${encodeURIComponent(bill.id)}/action`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.bill) setBill(data.bill as BillRoom);
        })
        .catch(() => {});
    }
  };

  const handleQuickAddFriend = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const newId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const color = SEAT_COLORS[bill.participants.length % SEAT_COLORS.length];
    dispatchAction({ type: 'addParticipant', id: newId, name: clean, color });
    setActiveSeatId(newId);
    setCustomFriendName('');
    setShowAddFriendTray(false);
  };

  const handleCopyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2200);
    } catch {
      setShowShareModal(true);
    }
  };

  const activeSeat =
    bill.participants.find((p) => p.id === activeSeatId) || bill.participants[0];
  const activeBreakdown = summary.breakdowns.find((b) => b.participant.id === activeSeat?.id);

  const availableQuickNames = QUICK_FRIEND_NAMES.filter(
    (name) => !bill.participants.some((p) => p.name.toLowerCase() === name.toLowerCase())
  );

  const claimedItemsCount = bill.items.filter((i) => getItemTotalShares(i) > 0).length;
  const claimedRatioPct =
    bill.items.length > 0 ? Math.round((claimedItemsCount / bill.items.length) * 100) : 100;

  const handlePaymentUpdate = (method: PaymentMethod, handle: string) => {
    dispatchAction({ type: 'updatePaymentInfo', method, handle });
    try {
      localStorage.setItem(PAYMENT_PREF_KEY, JSON.stringify({ method, handle }));
    } catch {
      // Ignore
    }
  };

  const renderItemRow = (item: BillItem) => {
    const myWeight = activeSeat ? item.claims[activeSeat.id] || 0 : 0;
    const isClaimedByMe = myWeight > 0;
    const totalShares = getItemTotalShares(item);
    const claimers = bill.participants.filter((p) => (item.claims[p.id] || 0) > 0);
    const isShared = claimers.length > 1;
    const perShareCents = totalShares > 0 ? Math.round(item.totalCents / totalShares) : item.totalCents;

    return (
      <div
        key={item.id}
        className={`rounded-2xl p-3.5 transition-all flex items-center justify-between gap-3 border ${
          isClaimedByMe
            ? 'bg-[#7340ED] border-[#BAF93A] shadow-sm'
            : 'bg-[#6A35E3] border-white/10 hover:bg-[#713CEB]'
        }`}
      >
        <button
          type="button"
          onClick={() =>
            activeSeat &&
            dispatchAction({
              type: 'toggleClaim',
              itemId: item.id,
              participantId: activeSeat.id,
            })
          }
          className="flex-1 min-w-0 min-h-[44px] flex items-center gap-3 text-left cursor-pointer"
        >
          <span
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              isClaimedByMe
                ? 'bg-[#BAF93A] text-[#14141A]'
                : 'border border-white/40 bg-white/10 text-transparent'
            }`}
            aria-hidden="true"
          >
            <Check className="w-4 h-4 stroke-[2.75]" />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {item.quantity > 1 && (
                <span className="font-mono text-xs font-bold text-[#BAF93A] shrink-0">
                  {item.quantity}x
                </span>
              )}
              <span className="font-display font-semibold text-sm sm:text-[15px] text-white truncate">
                {item.name}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-xs">
              {claimers.length === 0 ? (
                <span className="px-2 py-0.5 rounded-full bg-white/15 text-[#88F7F4] font-semibold text-[11px]">
                  Tap to claim
                </span>
              ) : (
                <>
                  {claimers.map((c) => (
                    <span
                      key={c.id}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        c.id === activeSeat?.id
                          ? 'bg-[#BAF93A] text-[#14141A]'
                          : 'bg-[#14141A]/45 text-white'
                      }`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      <span>{c.name}</span>
                    </span>
                  ))}
                  {isShared && (
                    <span className="px-2 py-0.5 rounded-full bg-[#88F7F4] text-[#14141A] font-mono tabular-nums text-[11px] font-bold">
                      {formatMoney(perShareCents, bill.currency)} ea
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {item.quantity > 1 && (
            <button
              type="button"
              onClick={() => dispatchAction({ type: 'splitQuantity', itemId: item.id })}
              title={`Split ${item.quantity}x into separate rows`}
              className="min-h-[36px] px-2.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold text-white whitespace-nowrap transition-colors cursor-pointer"
            >
              Split {item.quantity}x
            </button>
          )}

          {bill.participants.length > 1 && (
            <button
              type="button"
              onClick={() => dispatchAction({ type: 'splitItemAmongAll', itemId: item.id })}
              title="Split this item evenly among everyone"
              className={`min-h-[36px] px-2.5 rounded-full text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                claimers.length === bill.participants.length
                  ? 'bg-[#88F7F4] text-[#14141A]'
                  : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              <Split className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">All</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              setKeypadTarget({
                kind: 'item',
                itemId: item.id,
                title: item.name,
                cents: item.totalCents,
              })
            }
            title="Tap to fix price in one tap"
            className="min-h-[40px] min-w-[70px] px-2.5 rounded-xl bg-black/20 hover:bg-black/35 font-mono text-sm font-bold tabular-nums text-white text-right transition-colors cursor-pointer"
          >
            {formatMoney(item.totalCents, bill.currency)}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F2F1F7] dark:bg-[#14141A] text-[#14141A] dark:text-white pb-28 lg:pb-12 transition-colors">
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top,0px)] bg-[#F2F1F7]/85 dark:bg-[#14141A]/85 backdrop-blur-xl border-b border-black/5 dark:border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="w-10 h-10 flex items-center justify-center rounded-full border border-black/10 dark:border-white/15 bg-white dark:bg-[#1D1D25] text-[#14141A] dark:text-white hover:bg-slate-100 dark:hover:bg-[#262632] transition-colors cursor-pointer shrink-0"
              aria-label="Back to Splitt home"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onBackHome}
              className="hidden sm:inline-flex cursor-pointer"
            >
              <SnapSplitLogo size="sm" />
            </button>
          </div>

          <div className="min-w-0 flex items-center justify-center">
            {editingMerchant ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  dispatchAction({ type: 'updateMerchant', merchantName: merchantDraft });
                  setEditingMerchant(false);
                }}
              >
                <input
                  type="text"
                  value={merchantDraft}
                  onChange={(e) => setMerchantDraft(e.target.value)}
                  autoFocus
                  onBlur={() => {
                    dispatchAction({ type: 'updateMerchant', merchantName: merchantDraft });
                    setEditingMerchant(false);
                  }}
                  className="px-3 py-1.5 text-sm font-bold rounded-full border border-[#5E28D6] bg-white dark:bg-[#1D1D25] text-[#14141A] dark:text-white w-44 sm:w-56"
                />
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMerchantDraft(bill.merchantName);
                  setEditingMerchant(true);
                }}
                className="min-h-[40px] px-3 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-1.5 min-w-0 cursor-pointer"
                title="Rename place"
              >
                <span className="font-display font-bold text-base sm:text-lg text-[#14141A] dark:text-white truncate">
                  {bill.merchantName}
                </span>
                <Pencil className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:inline-flex">
              <PWAInstallButton compact />
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-pressed={isDark}
              className="w-10 h-10 sm:w-auto sm:px-3 rounded-full border border-black/10 dark:border-white/15 bg-white dark:bg-[#1D1D25] hover:bg-slate-100 dark:hover:bg-[#262632] text-xs font-semibold text-[#14141A] dark:text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-[#BAF93A]" />
              ) : (
                <Moon className="w-4 h-4 text-[#5E28D6]" />
              )}
              <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowShareModal(true)}
              className="min-h-[40px] px-4 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] text-[#14141A] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span>Share PNG</span>
            </button>
          </div>
        </div>
      </header>

      {/* Seat Selector & Filter Strip (Screen 2 Style) */}
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 space-y-3">
        {showLocalNotice && (
          <div className="rounded-2xl border border-[#5E28D6]/25 dark:border-[#88F7F4]/30 bg-[#5E28D6]/8 dark:bg-[#88F7F4]/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[#14141A] dark:text-[#88F7F4]">
            <span>
              {bill.scanNote ||
                'Scanned on-device with Splitt Reader. Tap any item name or price to adjust if needed.'}
            </span>
            <button
              type="button"
              onClick={() => setShowLocalNotice(false)}
              aria-label="Dismiss offline OCR notice"
              className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Tap your name, then tap what you ordered</span>
            {wsConnected && presenceCount > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#88F7F4]/20 text-[#0E7490] dark:text-[#88F7F4] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#88F7F4]" />
                  <span>{presenceCount} live</span>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {bill.receiptImageDataUrl && (
              <button
                type="button"
                onClick={() => setShowReceiptPhoto((v) => !v)}
                className="min-h-[38px] px-3.5 rounded-full border border-black/10 dark:border-white/15 bg-white dark:bg-[#1D1D25] hover:bg-slate-100 dark:hover:bg-[#262632] text-xs font-semibold text-[#14141A] dark:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {showReceiptPhoto ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showReceiptPhoto ? 'Hide Photo' : 'Receipt Photo'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="min-h-[38px] px-4 rounded-full bg-[#5E28D6] hover:bg-[#5220C4] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              {copiedInvite ? (
                <Check className="w-3.5 h-3.5 text-[#BAF93A]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#88F7F4]" />
              )}
              <span>{copiedInvite ? 'Link Copied' : 'Copy Group Link'}</span>
            </button>
          </div>
        </div>

        {/* 1-Tap Seat Switcher Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {bill.participants.map((p) => {
            const isSelected = p.id === activeSeat?.id;
            const pBreakdown = summary.breakdowns.find((b) => b.participant.id === p.id);
            return (
              <div key={p.id} className="flex items-center shrink-0">
                {renamingSeatId === p.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      dispatchAction({
                        type: 'renameParticipant',
                        participantId: p.id,
                        name: renameDraft,
                      });
                      setRenamingSeatId(null);
                    }}
                  >
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      autoFocus
                      onBlur={() => {
                        dispatchAction({
                          type: 'renameParticipant',
                          participantId: p.id,
                          name: renameDraft,
                        });
                        setRenamingSeatId(null);
                      }}
                      className="min-h-[44px] w-28 px-3.5 rounded-full border-2 border-[#BAF93A] text-sm font-semibold bg-white dark:bg-[#1D1D25] text-[#14141A] dark:text-white"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveSeatId(p.id)}
                    className={`min-h-[44px] pl-1.5 pr-4 py-1.5 rounded-full border text-sm font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'bg-[#BAF93A] border-[#BAF93A] text-[#14141A] shadow-sm'
                        : 'bg-white dark:bg-[#1D1D25] border-black/10 dark:border-[#2B2B36] text-[#14141A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#262632]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        isSelected
                          ? 'bg-[#14141A] text-[#BAF93A]'
                          : 'bg-[#88F7F4] text-[#14141A]'
                      }`}
                    >
                      {p.name[0]?.toUpperCase() || '?'}
                    </span>
                    <span>{p.name}</span>
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        isSelected ? 'text-[#14141A]/75 font-bold' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {formatMoney(pBreakdown?.totalCents ?? 0, bill.currency)}
                    </span>
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setShowAddFriendTray((v) => !v)}
            className="min-h-[44px] px-4 py-2 rounded-full border border-dashed border-black/20 dark:border-white/20 hover:border-[#5E28D6] dark:hover:border-[#BAF93A] text-sm font-semibold text-[#14141A] dark:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4 text-[#5E28D6] dark:text-[#BAF93A]" />
            <span>Add Friend</span>
          </button>

          {activeSeat && (
            <button
              type="button"
              onClick={() => {
                setRenamingSeatId(activeSeat.id);
                setRenameDraft(activeSeat.name);
              }}
              className="min-h-[44px] px-3 rounded-full text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#14141A] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              title={`Rename ${activeSeat.name}`}
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Rename</span>
            </button>
          )}
        </div>

        {/* 1-Tap Quick Friend Adder */}
        {showAddFriendTray && (
          <div className="p-4 rounded-3xl bg-white dark:bg-[#1D1D25] border border-black/5 dark:border-[#2B2B36] space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Tap a name to add instantly:
              </span>
              <button
                type="button"
                onClick={() => setShowAddFriendTray(false)}
                className="text-slate-400 hover:text-[#14141A] dark:hover:text-white p-1"
                aria-label="Close add friend tray"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {availableQuickNames.slice(0, 6).map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => handleQuickAddFriend(name)}
                  className="min-h-[38px] px-3.5 rounded-full bg-[#F2F1F7] dark:bg-[#262632] hover:bg-[#BAF93A] hover:text-[#14141A] text-sm font-semibold text-[#14141A] dark:text-white transition-colors cursor-pointer"
                >
                  + {name}
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  handleQuickAddFriend(`Friend ${bill.participants.length + 1}`)
                }
                className="min-h-[38px] px-3.5 rounded-full bg-[#5E28D6] text-white text-sm font-semibold cursor-pointer"
              >
                + Friend {bill.participants.length + 1}
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleQuickAddFriend(customFriendName);
              }}
              className="flex gap-2 pt-1"
            >
              <input
                type="text"
                value={customFriendName}
                onChange={(e) => setCustomFriendName(e.target.value)}
                placeholder="Or enter custom name…"
                maxLength={30}
                className="flex-1 min-h-[42px] px-4 rounded-full border border-black/10 dark:border-white/15 bg-[#F2F1F7] dark:bg-[#14141A] text-sm text-[#14141A] dark:text-white focus:outline-none focus:border-[#5E28D6]"
              />
              <button
                type="submit"
                disabled={!customFriendName.trim()}
                className="min-h-[42px] px-5 rounded-full bg-[#BAF93A] disabled:opacity-40 text-[#14141A] text-sm font-bold cursor-pointer"
              >
                Add
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Main 2-Column Workspace */}
      <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 flex-1">
        {showReceiptPhoto && bill.receiptImageDataUrl && (
          <div className="mb-5 rounded-[28px] border border-black/5 dark:border-[#2B2B36] bg-white dark:bg-[#1D1D25] p-4 flex flex-col sm:flex-row items-center gap-4">
            {receiptPhotoFailed ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Original receipt preview unavailable.
              </p>
            ) : (
              <img
                src={bill.receiptImageDataUrl}
                alt="Original restaurant receipt"
                className="max-h-72 w-auto rounded-2xl border border-black/10 dark:border-white/10 object-contain"
                referrerPolicy="no-referrer"
                onError={() => setReceiptPhotoFailed(true)}
              />
            )}
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p className="font-display font-bold text-sm text-[#14141A] dark:text-white">
                Original Receipt Reference
              </p>
              <p>Spot a misread price? Tap any amount on the items sheet below to edit in one tap.</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN (Screen 3 Exact Layout: Acid Lime Progress Card -> Violet Receipt Sheet) */}
          <div
            className={`lg:col-span-7 space-y-5 ${
              mobileTab === 'items' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="rounded-[32px] overflow-hidden bg-white dark:bg-[#1D1D25] border border-black/5 dark:border-[#2B2B36] shadow-sm">
              {/* Acid Lime Claim Progress Card */}
              <div className="p-4 sm:p-5 pb-0">
                <div className="rounded-[24px] bg-[#BAF93A] text-[#14141A] p-5">
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                      <span className="w-1 h-4 rounded-full bg-[#5E28D6]" />
                      <span>
                        {summary.allClaimed
                          ? 'All items claimed'
                          : `${summary.unclaimedItemCount} unclaimed (${formatMoney(
                              summary.unclaimedItemsCents,
                              bill.currency
                            )} left)`}
                      </span>
                    </span>

                    <div className="flex -space-x-2">
                      {bill.participants.slice(0, 5).map((p, idx) => (
                        <span
                          key={p.id}
                          className={`w-7 h-7 rounded-full border-2 border-[#BAF93A] text-[10px] font-bold flex items-center justify-center ${
                            idx === 0
                              ? 'bg-[#5E28D6] text-white'
                              : idx === 1
                              ? 'bg-[#88F7F4] text-[#14141A]'
                              : 'bg-[#14141A] text-white'
                          }`}
                        >
                          {p.name[0]?.toUpperCase()}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-baseline justify-between mb-3">
                    <span className="font-mono font-extrabold text-3xl sm:text-4xl tabular-nums">
                      {claimedItemsCount}
                      <span className="text-xl font-bold text-[#14141A]/55">
                        /{bill.items.length}
                      </span>
                    </span>
                    <span className="font-mono text-xs font-bold">
                      Subtotal {formatMoney(summary.itemsSubtotalCents, bill.currency)}
                    </span>
                  </div>

                  {/* Diagonal Striped Progress Bar */}
                  <div className="h-7 rounded-xl overflow-hidden progress-stripes-track flex">
                    <div
                      className="h-full progress-stripes-violet transition-all duration-300"
                      style={{ width: `${Math.max(claimedRatioPct, 6)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Pinched Connector Dot */}
              <div className="relative h-5 flex items-center justify-center z-10 -my-1">
                <span className="w-9 h-9 rounded-full bg-[#14141A] text-[#BAF93A] border-4 border-white dark:border-[#1D1D25] flex items-center justify-center">
                  <Receipt className="w-4 h-4" />
                </span>
              </div>

              {/* Electric Violet Receipt Items Sheet */}
              <div className="bg-[#5E28D6] text-white p-5 sm:p-6 pt-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display font-bold text-lg">
                    Items ({bill.items.length})
                  </h2>
                  <span className="text-xs text-white/75">
                    Tap dish to claim · Tap price to edit
                  </span>
                </div>

                <div className="space-y-2.5">
                  {bill.items.map(renderItemRow)}
                </div>

                {/* Add Missed Item */}
                <div className="pt-2">
                  {showAddItemRow ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const cleanName = newItemName.trim() || 'Added Item';
                        setKeypadTarget({
                          kind: 'newItem',
                          title: cleanName,
                          cents: 1200,
                        });
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={newItemName}
                        onChange={(e) => setNewItemName(e.target.value)}
                        placeholder="Dish or drink name…"
                        autoFocus
                        className="flex-1 min-h-[44px] px-4 rounded-full border border-white/25 bg-[#4C1CC0] text-sm text-white placeholder:text-white/60 focus:outline-none focus:border-[#BAF93A]"
                      />
                      <button
                        type="submit"
                        className="min-h-[44px] px-4 rounded-full bg-[#BAF93A] text-[#14141A] text-sm font-bold cursor-pointer whitespace-nowrap"
                      >
                        Set Price
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddItemRow(false);
                          setNewItemName('');
                        }}
                        className="min-h-[44px] px-3 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowAddItemRow(true)}
                      className="w-full min-h-[44px] rounded-2xl border border-dashed border-white/30 hover:border-[#BAF93A] hover:bg-white/10 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4 text-[#BAF93A]" />
                      <span>Add missed item</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Tax, Service Charge & Proportional Tip Card */}
            <div className="rounded-[28px] border border-black/5 dark:border-[#2B2B36] bg-white dark:bg-[#1D1D25] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-base text-[#14141A] dark:text-white">
                  Tax, Service & Tip
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Divided proportionally by order
                </span>
              </div>

              <div className="divide-y divide-black/5 dark:divide-white/10">
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Tax
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setKeypadTarget({
                        kind: 'tax',
                        title: 'Receipt Tax',
                        cents: bill.taxCents,
                      })
                    }
                    className="min-h-[38px] px-3.5 rounded-full bg-[#F2F1F7] dark:bg-[#262632] hover:bg-[#BAF93A] hover:text-[#14141A] font-mono text-sm font-bold tabular-nums text-[#14141A] dark:text-white cursor-pointer transition-colors"
                  >
                    {formatMoney(bill.taxCents, bill.currency)}
                  </button>
                </div>

                <div className="py-2.5 flex items-center justify-between">
                  <div>
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      Service Charge
                    </span>
                    {bill.serviceChargeCents > 0 && (
                      <span className="ml-2 text-xs text-[#5E28D6] dark:text-[#88F7F4] font-semibold">
                        Included
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setKeypadTarget({
                        kind: 'service',
                        title: 'Service Charge',
                        cents: bill.serviceChargeCents,
                      })
                    }
                    className="min-h-[38px] px-3.5 rounded-full bg-[#F2F1F7] dark:bg-[#262632] hover:bg-[#BAF93A] hover:text-[#14141A] font-mono text-sm font-bold tabular-nums text-[#14141A] dark:text-white cursor-pointer transition-colors"
                  >
                    {formatMoney(bill.serviceChargeCents, bill.currency)}
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-black/5 dark:border-white/10">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-sm font-semibold text-[#14141A] dark:text-white">Tip</span>
                  <span className="font-mono text-sm font-bold tabular-nums text-[#14141A] dark:text-white">
                    {formatMoney(summary.tipCents, bill.currency)}
                  </span>
                </div>

                <div className="grid grid-cols-6 gap-1.5">
                  {[0, 15, 18, 20, 25].map((pct) => {
                    const active = bill.tipMode === 'percent' && bill.tipPercent === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() =>
                          dispatchAction({
                            type: 'updateExtras',
                            tipMode: 'percent',
                            tipPercent: pct,
                          })
                        }
                        className={`min-h-[42px] rounded-full font-mono text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                          active
                            ? 'bg-[#BAF93A] text-[#14141A]'
                            : 'bg-[#F2F1F7] dark:bg-[#262632] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-[#323240]'
                        }`}
                      >
                        {pct}%
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      setKeypadTarget({
                        kind: 'customTip',
                        title: 'Custom Tip Amount',
                        cents: summary.tipCents,
                      })
                    }
                    className={`min-h-[42px] rounded-full text-xs font-bold transition-all cursor-pointer ${
                      bill.tipMode === 'custom'
                        ? 'bg-[#BAF93A] text-[#14141A]'
                        : 'bg-[#F2F1F7] dark:bg-[#262632] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-[#323240]'
                    }`}
                  >
                    Custom
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-black/5 dark:border-white/10 flex items-center justify-between">
                <span className="font-display font-bold text-base text-[#14141A] dark:text-white">
                  Grand Total
                </span>
                <span className="font-mono font-extrabold text-xl tabular-nums text-[#5E28D6] dark:text-[#BAF93A]">
                  {formatMoney(summary.grandTotalCents, bill.currency)}
                </span>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN (Screen 2 Bento Breakdown Grid + Payment Details + Metaball Share CTA) */}
          <div
            className={`lg:col-span-5 space-y-5 ${
              mobileTab === 'summary' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="rounded-[32px] border border-black/5 dark:border-[#2B2B36] bg-white dark:bg-[#1D1D25] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display font-bold text-xl text-[#14141A] dark:text-white">
                    Who Owes What
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Proportional tax & tip included
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Bill Total
                  </span>
                  <span className="font-mono font-extrabold text-lg tabular-nums text-[#5E28D6] dark:text-[#BAF93A]">
                    {formatMoney(summary.grandTotalCents, bill.currency)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
                {summary.breakdowns.map((b) => {
                  const isMe = b.participant.id === activeSeat?.id;
                  const shareRatio =
                    summary.grandTotalCents > 0
                      ? Math.min(100, Math.round((b.totalCents / summary.grandTotalCents) * 100))
                      : 0;

                  return (
                    <div
                      key={b.participant.id}
                      className={`rounded-2xl p-4 space-y-2.5 transition-colors border ${
                        isMe
                          ? 'bg-[#BAF93A] border-[#BAF93A] text-[#14141A]'
                          : 'bg-[#F6F5FA] dark:bg-[#23232D] border-black/5 dark:border-[#2E2E3A] text-[#14141A] dark:text-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              isMe
                                ? 'bg-[#14141A] text-[#BAF93A]'
                                : 'bg-[#88F7F4] text-[#14141A]'
                            }`}
                          >
                            {b.participant.name[0]?.toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <span className="font-display font-bold text-sm block truncate">
                              {b.participant.name}
                            </span>
                            <span
                              className={`text-[11px] ${
                                isMe
                                  ? 'text-[#14141A]/70 font-medium'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {b.lines.length} {b.lines.length === 1 ? 'item' : 'items'} · {shareRatio}%
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono font-extrabold text-lg tabular-nums">
                            {formatMoney(b.totalCents, bill.currency)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              dispatchAction({
                                type: 'toggleSettled',
                                participantId: b.participant.id,
                              })
                            }
                            className={`min-h-[30px] px-2.5 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                              b.participant.settled
                                ? 'bg-[#5E28D6] text-white'
                                : isMe
                                ? 'bg-[#14141A] text-white'
                                : 'bg-white dark:bg-[#1D1D25] text-[#14141A] dark:text-white border border-black/10 dark:border-white/15'
                            }`}
                          >
                            {b.participant.settled ? 'Paid' : 'Mark Paid'}
                          </button>
                          {bill.participants.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                dispatchAction({
                                  type: 'removeParticipant',
                                  participantId: b.participant.id,
                                })
                              }
                              className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                                isMe
                                  ? 'text-[#14141A]/60 hover:bg-[#14141A]/10'
                                  : 'text-slate-400 hover:text-rose-500 hover:bg-rose-500/10'
                              }`}
                              aria-label={`Remove ${b.participant.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Thin progress bar */}
                      <div
                        className={`h-1.5 rounded-full overflow-hidden ${
                          isMe ? 'bg-[#14141A]/15' : 'bg-black/10 dark:bg-white/10'
                        }`}
                      >
                        <div
                          className={`h-full rounded-full ${
                            isMe ? 'bg-[#14141A]' : 'bg-[#88F7F4]'
                          }`}
                          style={{ width: `${Math.max(shareRatio, 4)}%` }}
                        />
                      </div>

                      {b.lines.length > 0 && (
                        <ul className="space-y-1 pt-0.5">
                          {b.lines.map((line) => (
                            <li
                              key={line.itemId}
                              className={`flex items-center justify-between gap-2 text-xs ${
                                isMe ? 'text-[#14141A]/85' : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <span className="truncate">
                                {line.name}
                                {line.shareDenominator > line.shareNumerator
                                  ? ` (${line.shareNumerator}/${line.shareDenominator})`
                                  : ''}
                              </span>
                              <span className="font-mono tabular-nums font-semibold shrink-0">
                                {formatMoney(line.shareCents, bill.currency)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Optional Payment Details */}
            <div className="rounded-[28px] border border-black/5 dark:border-[#2B2B36] bg-white dark:bg-[#1D1D25] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-sm text-[#14141A] dark:text-white">
                  Optional Payment Details
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Shown on receipt PNG
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'venmo', label: 'Venmo' },
                    { id: 'cashapp', label: 'Cash App' },
                    { id: 'zelle', label: 'Zelle' },
                    { id: 'paypal', label: 'PayPal' },
                    { id: 'upi', label: 'UPI' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handlePaymentUpdate(m.id, bill.paymentInfo.handle)}
                    className={`min-h-[34px] px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      bill.paymentInfo.method === m.id
                        ? 'bg-[#5E28D6] text-white'
                        : 'bg-[#F2F1F7] dark:bg-[#262632] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#323240]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={bill.paymentInfo.handle}
                onChange={(e) =>
                  handlePaymentUpdate(bill.paymentInfo.method || 'venmo', e.target.value)
                }
                placeholder="Your @handle, $cashtag, phone, or UPI (optional)"
                className="w-full min-h-[44px] px-4 rounded-full border border-black/10 dark:border-white/15 bg-[#F2F1F7] dark:bg-[#14141A] text-sm text-[#14141A] dark:text-white focus:outline-none focus:border-[#5E28D6]"
              />
            </div>

            {/* Pinched Metaball Share Receipt CTA */}
            <MetaballButton
              label="Generate Receipt Image & Share"
              icon={<Share2 className="w-4 h-4 shrink-0" />}
              onClick={() => setShowShareModal(true)}
              fullWidth
              variant="lime"
            />
          </div>
        </div>
      </main>

      {/* Mobile Floating Glassmorphic Pill Dock (Screen 2 Signature Bottom Nav) */}
      <div className="lg:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-30">
        <div className="flex items-center gap-1.5 p-1.5 rounded-full bg-[#1D1D25]/85 dark:bg-white/15 backdrop-blur-xl border border-white/20 shadow-2xl">
          <button
            type="button"
            onClick={() => setMobileTab('items')}
            className={`h-11 px-4 rounded-full flex items-center gap-2 text-xs font-bold transition-all cursor-pointer ${
              mobileTab === 'items'
                ? 'bg-[#BAF93A] text-[#14141A]'
                : 'text-white/80 hover:text-white'
            }`}
          >
            <ListChecks className="w-4 h-4" />
            <span>Items</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('summary')}
            className={`h-11 px-4 rounded-full flex items-center gap-2 text-xs font-bold transition-all cursor-pointer ${
              mobileTab === 'summary'
                ? 'bg-[#BAF93A] text-[#14141A]'
                : 'text-white/80 hover:text-white'
            }`}
          >
            <Users className="w-4 h-4" />
            <span className="font-mono tabular-nums">
              {formatMoney(activeBreakdown?.totalCents ?? 0, bill.currency)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="w-11 h-11 rounded-full bg-[#5E28D6] text-white flex items-center justify-center cursor-pointer"
            aria-label="Share receipt image"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {keypadTarget && (
        <QuickPriceKeypad
          title={keypadTarget.title}
          initialCents={keypadTarget.cents}
          currency={bill.currency}
          onDelete={
            keypadTarget.kind === 'item'
              ? () => dispatchAction({ type: 'deleteItem', itemId: keypadTarget.itemId })
              : undefined
          }
          onSave={(newCents) => {
            if (keypadTarget.kind === 'item') {
              dispatchAction({
                type: 'updateItemPrice',
                itemId: keypadTarget.itemId,
                totalCents: newCents,
              });
            } else if (keypadTarget.kind === 'tax') {
              dispatchAction({ type: 'updateExtras', taxCents: newCents });
            } else if (keypadTarget.kind === 'service') {
              dispatchAction({ type: 'updateExtras', serviceChargeCents: newCents });
            } else if (keypadTarget.kind === 'customTip') {
              dispatchAction({
                type: 'updateExtras',
                tipMode: 'custom',
                customTipCents: newCents,
              });
            } else if (keypadTarget.kind === 'newItem') {
              const id = `item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
              dispatchAction({
                type: 'addItem',
                id,
                name: keypadTarget.title,
                totalCents: newCents,
              });
              setShowAddItemRow(false);
              setNewItemName('');
            }
          }}
          onClose={() => setKeypadTarget(null)}
        />
      )}

      {showShareModal && (
        <ShareReceiptModal
          bill={bill}
          shareUrl={shareUrl}
          onClose={() => setShowShareModal(false)}
        />
      )}
    </div>
  );
}
