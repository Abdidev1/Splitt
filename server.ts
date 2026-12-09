import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type { BillAction, BillItem, BillRoom } from './src/types/bill.ts';
import { SEAT_COLORS } from './src/types/bill.ts';
import { applyBillAction } from './src/utils/billReducer.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.data', 'bills');
fs.mkdirSync(DATA_DIR, { recursive: true });
const CRASH_LOG = path.resolve(process.cwd(), '.data', 'crash.log');

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.stack || reason.message : String(reason);
  try {
    fs.appendFileSync(CRASH_LOG, `[${new Date().toISOString()}] unhandledRejection: ${msg}\n`);
  } catch {}
  console.error('[server] unhandledRejection:', msg);
});

process.on('uncaughtException', (err) => {
  const msg = err instanceof Error ? err.stack || err.message : String(err);
  try {
    fs.appendFileSync(CRASH_LOG, `[${new Date().toISOString()}] uncaughtException: ${msg}\n`);
  } catch {}
  console.error('[server] uncaughtException:', msg);
});

const ROOM_ID_RE = /^[a-zA-Z0-9_-]{4,24}$/;
const ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function generateRoomId(): string {
  return crypto.randomBytes(5).toString('base64url').slice(0, 8);
}

function getRoomFilePath(roomId: string): string | null {
  if (!ROOM_ID_RE.test(roomId)) return null;
  const resolved = path.resolve(DATA_DIR, `${roomId}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) return null;
  return resolved;
}

const roomCache = new Map<string, BillRoom>();
const roomSockets = new Map<string, Set<WebSocket>>();

function loadRoom(roomId: string): BillRoom | null {
  if (roomCache.has(roomId)) {
    return roomCache.get(roomId) ?? null;
  }
  const filePath = getRoomFilePath(roomId);
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as BillRoom;
    roomCache.set(roomId, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function saveRoom(room: BillRoom): void {
  roomCache.set(room.id, room);
  const filePath = getRoomFilePath(room.id);
  if (!filePath) return;
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(room), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function getPresenceCount(roomId: string): number {
  const set = roomSockets.get(roomId);
  if (!set) return 0;
  let count = 0;
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) count += 1;
  }
  return count;
}

function broadcastRoomState(roomId: string, room: BillRoom): void {
  const set = roomSockets.get(roomId);
  if (!set || set.size === 0) return;
  const presenceCount = getPresenceCount(roomId);
  const payload = JSON.stringify({ type: 'state', bill: room, presenceCount });
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function broadcastPresence(roomId: string): void {
  const set = roomSockets.get(roomId);
  if (!set || set.size === 0) return;
  const presenceCount = getPresenceCount(roomId);
  const payload = JSON.stringify({ type: 'presence', presenceCount });
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function createSampleBill(): BillRoom {
  const now = Date.now();
  const id = generateRoomId();
  return {
    id,
    merchantName: 'Osteria Verde',
    dateLabel: 'Table 14 · Dinner',
    currency: '$',
    items: [
      { id: 'item_1', name: 'Calamari Fritti', quantity: 2, totalCents: 3600, claims: { p_1: 1, p_2: 1 } },
      { id: 'item_2', name: 'Prosciutto & Melone', quantity: 1, totalCents: 1900, claims: { p_2: 1, p_3: 1 } },
      { id: 'item_3', name: "Bucatini All'Amatriciana", quantity: 1, totalCents: 2800, claims: { p_1: 1 } },
      { id: 'item_4', name: 'Spaghetti Al Nero', quantity: 1, totalCents: 3100, claims: { p_3: 1 } },
      { id: 'item_5', name: 'Filetto Di Manzo', quantity: 2, totalCents: 11000, claims: { p_1: 1, p_4: 1 } },
      { id: 'item_6', name: 'Pinot Grigio (Btl)', quantity: 1, totalCents: 5500, claims: { p_1: 1, p_2: 1, p_3: 1, p_4: 1 } },
      { id: 'item_7', name: 'Tiramisu', quantity: 1, totalCents: 1400, claims: { p_2: 1, p_4: 1 } },
      { id: 'item_8', name: 'Espresso', quantity: 1, totalCents: 500, claims: {} },
    ],
    taxCents: 2645,
    serviceChargeCents: 0,
    tipMode: 'percent',
    tipPercent: 18,
    customTipCents: 0,
    participants: [
      { id: 'p_1', name: 'You', color: SEAT_COLORS[0], settled: false },
      { id: 'p_2', name: 'Alex', color: SEAT_COLORS[1], settled: false },
      { id: 'p_3', name: 'Maya', color: SEAT_COLORS[2], settled: false },
      { id: 'p_4', name: 'Liam', color: SEAT_COLORS[3], settled: false },
    ],
    paymentInfo: { method: 'venmo', handle: '' },
    receiptImageDataUrl: '/src/assets/images/sample_bistro_receipt_1795275768098.jpg',
    createdAt: now,
    updatedAt: now,
  };
}

function toCents(amount: unknown): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return 0;
  return Math.max(0, Math.round(amount * 100));
}

interface CompactReceiptOutput {
  m?: string;
  d?: string;
  c?: string;
  i?: Array<{
    n?: string;
    q?: number;
    p?: number;
  }>;
  tx?: number;
  sv?: number;
  tp?: number;
}

let lastScanDiagnostic: {
  at: number;
  status: string;
  elapsedMs?: number;
  bytes?: number;
  error?: string;
  attempts?: Array<{ model: string; attempt: number; elapsedMs: number; outcome: string }>;
} | null = null;
let hydrogenCooldownUntil = 0;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Allow native Capacitor APK WebView origins (https://localhost, capacitor://localhost)
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const key = process.env.GEMINI_API_KEY;
    res.json({
      ok: true,
      hasApiKey: Boolean(key && key !== 'MY_GEMINI_API_KEY'),
      lastScan: lastScanDiagnostic,
    });
  });

  // Scan receipt image via Gemini API (server-side)
  app.post('/api/scan-receipt', async (req, res) => {
    const t0 = Date.now();
    const attemptLogs: Array<{ model: string; attempt: number; elapsedMs: number; outcome: string }> = [];
    try {
      const { imageBase64, mimeType, previewDataUrl } = req.body ?? {};
      if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
        return res.status(400).json({ error: 'Receipt image data is required.' });
      }
      const cleanMime = typeof mimeType === 'string' ? mimeType.toLowerCase() : 'image/jpeg';
      if (!ALLOWED_MIMES.has(cleanMime)) {
        return res.status(400).json({ error: 'Unsupported image format. Please upload a JPG, PNG, or WebP photo.' });
      }
      if (imageBase64.length > 14_000_000) {
        return res.status(400).json({ error: 'Image is too large. Please use a photo under 10 MB.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        lastScanDiagnostic = {
          at: Date.now(),
          status: 'no_api_key',
          elapsedMs: Date.now() - t0,
        };
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to scan receipt photos.',
        });
      }

      lastScanDiagnostic = {
        at: Date.now(),
        status: 'calling_gemini',
        bytes: imageBase64.length,
        attempts: attemptLogs,
      };
      console.log(`[scan-receipt] Calling Gemini (${imageBase64.length} base64 chars, ${cleanMime})`);

      const normalizedMime = cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime;
      const contentsPayload = {
        parts: [
          {
            inlineData: {
              mimeType: normalizedMime,
              data: imageBase64,
            },
          },
          {
            text:
              'Parse receipt JSON: m=merchant, d=date/table, c=currency symbol ($ default), ' +
              'i=[{n:item name, q:qty int, p:line total price}]. Exclude subtotal/tax/tip from i. ' +
              'tx=tax, sv=service/auto-gratuity, tp=explicit tip (0 if none). If no receipt text is readable, return i=[].',
          },
        ],
      };

      // Compact keys minimize output tokens (~40% fewer tokens = much faster OCR)
      const receiptSchema = {
        type: Type.OBJECT,
        properties: {
          m: { type: Type.STRING },
          d: { type: Type.STRING },
          c: { type: Type.STRING },
          i: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                n: { type: Type.STRING },
                q: { type: Type.INTEGER },
                p: { type: Type.NUMBER },
              },
              required: ['n', 'q', 'p'],
            },
          },
          tx: { type: Type.NUMBER },
          sv: { type: Type.NUMBER },
          tp: { type: Type.NUMBER },
        },
        required: ['m', 'c', 'i', 'tx', 'sv', 'tp'],
      };

      const isAuthError = (msg: string) =>
        /\b403\b/.test(msg) || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID');

      const isQuotaError = (msg: string) =>
        /\b429\b/.test(msg) || msg.includes('RESOURCE_EXHAUSTED');

      const isTransientError = (msg: string) =>
        !isQuotaError(msg) &&
        (/\b50[0234]\b/.test(msg) ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand') ||
          msg.includes('overloaded') ||
          msg.includes('ECONNRESET') ||
          msg.includes('ETIMEDOUT') ||
          msg.includes('fetch failed') ||
          msg.includes('AbortError') ||
          msg.includes('aborted') ||
          msg === 'SCAN_TIMEOUT');

      const sleepAbortable = (ms: number, signal: AbortSignal) =>
        new Promise<void>((resolve, reject) => {
          if (signal.aborted) {
            reject(new Error('ABORTED'));
            return;
          }
          const onAbort = () => {
            clearTimeout(timer);
            reject(new Error('ABORTED'));
          };
          const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          }, ms);
          signal.addEventListener('abort', onAbort, { once: true });
        });

      const runSingleAttempt = async (
        model: string,
        thinkingLevel: ThinkingLevel,
        timeoutMs: number,
        externalController: AbortController
      ): Promise<string> => {
        const attemptCtrl = new AbortController();
        const forwardAbort = () => attemptCtrl.abort();
        if (externalController.signal.aborted) {
          throw new Error('ABORTED');
        }
        externalController.signal.addEventListener('abort', forwardAbort, { once: true });
        const timer = setTimeout(() => attemptCtrl.abort(), timeoutMs);
        let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

        const genPromise = ai.models.generateContent({
          model,
          contents: contentsPayload,
          config: {
            abortSignal: attemptCtrl.signal,
            thinkingConfig: { thinkingLevel },
            responseMimeType: 'application/json',
            responseSchema: receiptSchema,
          },
        });
        genPromise.catch(() => {});

        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          fallbackTimer = setTimeout(() => reject(new Error('SCAN_TIMEOUT')), timeoutMs + 250);
        });
        timeoutPromise.catch(() => {});

        try {
          const response = await Promise.race([genPromise, timeoutPromise]);
          return response.text ?? '{}';
        } finally {
          clearTimeout(timer);
          if (fallbackTimer) clearTimeout(fallbackTimer);
          externalController.signal.removeEventListener('abort', forwardAbort);
        }
      };

      const attemptScanWithRetry = async (
        model: string,
        thinkingLevel: ThinkingLevel,
        budgetMs: number,
        maxAttempts: number,
        externalController: AbortController,
        onTransientMiss?: () => void
      ): Promise<string> => {
        const deadline = Date.now() + budgetMs;
        let lastErr: unknown = new Error('SCAN_TIMEOUT');

        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          if (externalController.signal.aborted) {
            throw new Error('ABORTED');
          }
          const remaining = deadline - Date.now();
          if (remaining < 1_800) break;

          const perAttemptTimeout = Math.min(14_000, remaining);
          const attemptStart = Date.now();
          try {
            const rawText = await runSingleAttempt(
              model,
              thinkingLevel,
              perAttemptTimeout,
              externalController
            );
            attemptLogs.push({
              model,
              attempt: attempt + 1,
              elapsedMs: Date.now() - attemptStart,
              outcome: 'ok',
            });
            return rawText;
          } catch (err: unknown) {
            lastErr = err;
            const msg = err instanceof Error ? err.message : String(err);
            attemptLogs.push({
              model,
              attempt: attempt + 1,
              elapsedMs: Date.now() - attemptStart,
              outcome: externalController.signal.aborted ? 'aborted_by_winner' : msg.slice(0, 140),
            });
            if (model === 'gemini-4-hydrogen' && isQuotaError(msg)) {
              hydrogenCooldownUntil = Date.now() + 60_000;
            }
            if (externalController.signal.aborted) {
              throw err;
            }
            if (isAuthError(msg) || !isTransientError(msg)) {
              if (attempt === 0) onTransientMiss?.();
              throw err;
            }
            if (attempt === 0) {
              onTransientMiss?.();
            }
            if (attempt < maxAttempts - 1) {
              const baseDelay = 550 * Math.pow(2, attempt);
              const backoffMs = Math.min(
                baseDelay + Math.round(Math.random() * 350),
                Math.max(0, deadline - Date.now() - 2_000)
              );
              if (backoffMs <= 150) break;
              await sleepAbortable(backoffMs, externalController.signal);
            }
          }
        }
        throw lastErr;
      };

      // Race primary against hedged fallback after 4s (switching hedge to parallel flash-lite if hydrogen is in 429 cooldown)
      const rawText = await new Promise<string>((resolve, reject) => {
        let settled = false;
        let fallbackStarted = false;
        let activeFailures = 0;
        let lastErr: unknown = null;

        const primaryCtrl = new AbortController();
        const fallbackCtrl = new AbortController();

        const finishWin = (textVal: string, winner: string) => {
          if (settled) return;
          settled = true;
          clearTimeout(hedgeTimer);
          if (winner === 'primary') fallbackCtrl.abort();
          else primaryCtrl.abort();
          resolve(textVal);
        };

        const finishFail = (err: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(hedgeTimer);
          primaryCtrl.abort();
          fallbackCtrl.abort();
          reject(err);
        };

        const handleFallbackErr = (err: unknown) => {
          if (settled) return;
          const msg = err instanceof Error ? err.message : String(err);
          if (isAuthError(msg)) {
            finishFail(err);
            return;
          }
          if (!lastErr) lastErr = err;
          activeFailures += 1;
          if (activeFailures >= 2) {
            finishFail(lastErr);
          }
        };

        const runLiteHedge = () => {
          attemptScanWithRetry('gemini-3.1-flash-lite', ThinkingLevel.MINIMAL, 15_000, 2, fallbackCtrl)
            .then((r) => finishWin(r, 'fallback'))
            .catch(handleFallbackErr);
        };

        const startFallback = () => {
          if (settled || fallbackStarted) return;
          fallbackStarted = true;
          clearTimeout(hedgeTimer);

          if (Date.now() < hydrogenCooldownUntil) {
            runLiteHedge();
            return;
          }

          attemptScanWithRetry('gemini-4-hydrogen', ThinkingLevel.LOW, 15_000, 1, fallbackCtrl)
            .then((r) => finishWin(r, 'fallback'))
            .catch((err: unknown) => {
              if (settled) return;
              const msg = err instanceof Error ? err.message : String(err);
              if (isAuthError(msg)) {
                finishFail(err);
                return;
              }
              if (isQuotaError(msg)) {
                // Immediately use parallel flash-lite hedge instead of wasting the fallback lane
                runLiteHedge();
                return;
              }
              handleFallbackErr(err);
            });
        };

        const hedgeTimer = setTimeout(startFallback, 4_000);

        attemptScanWithRetry(
          'gemini-3.5-flash-lite',
          ThinkingLevel.MINIMAL,
          20_000,
          3,
          primaryCtrl,
          () => {
            startFallback();
          }
        )
          .then((r) => finishWin(r, 'primary'))
          .catch((err: unknown) => {
            if (settled) return;
            const msg = err instanceof Error ? err.message : String(err);
            if (isAuthError(msg)) {
              finishFail(err);
              return;
            }
            lastErr = err;
            activeFailures += 1;
            clearTimeout(hedgeTimer);
            if (!fallbackStarted) {
              startFallback();
            } else if (activeFailures >= 2) {
              finishFail(lastErr);
            }
          });
      });

      const elapsedMs = Date.now() - t0;
      console.log(`[scan-receipt] Gemini responded in ${elapsedMs}ms`);
      lastScanDiagnostic = {
        at: Date.now(),
        status: 'success',
        elapsedMs,
        bytes: imageBase64.length,
        attempts: attemptLogs,
      };

      const cleanedText = rawText.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim() || '{}';
      const parsed = JSON.parse(cleanedText) as CompactReceiptOutput;

      const rawItems = Array.isArray(parsed.i) ? parsed.i : [];
      if (rawItems.length === 0) {
        return res.status(422).json({
          error: 'Could not find clear line items on that photo. Try a sharper, well-lit photo of the receipt.',
        });
      }

      const items: BillItem[] = rawItems.map((it, idx) => ({
        id: `item_${idx + 1}_${crypto.randomBytes(2).toString('hex')}`,
        name: (it.n || `Item ${idx + 1}`).trim().slice(0, 80),
        quantity: typeof it.q === 'number' && it.q >= 1 ? Math.round(it.q) : 1,
        totalCents: toCents(it.p),
        claims: {},
      }));

      const fallbackPreviewDataUrl =
        imageBase64.length < 440_000 ? `data:${normalizedMime};base64,${imageBase64}` : undefined;
      const roomPreviewUrl =
        typeof previewDataUrl === 'string' &&
        previewDataUrl.startsWith('data:image/') &&
        previewDataUrl.length < 450_000
          ? previewDataUrl
          : fallbackPreviewDataUrl;

      const now = Date.now();
      const existingTipCents = toCents(parsed.tp);
      const room: BillRoom = {
        id: generateRoomId(),
        merchantName: (parsed.m || 'Restaurant Bill').trim().slice(0, 64),
        dateLabel: (parsed.d || 'Today').trim().slice(0, 32),
        currency: (parsed.c || '$').trim().slice(0, 4) || '$',
        items,
        taxCents: toCents(parsed.tx),
        serviceChargeCents: toCents(parsed.sv),
        tipMode: existingTipCents > 0 ? 'custom' : 'percent',
        tipPercent: existingTipCents > 0 ? 0 : 18,
        customTipCents: existingTipCents,
        participants: [
          { id: 'p_1', name: 'You', color: SEAT_COLORS[0], settled: false },
        ],
        paymentInfo: { method: 'venmo', handle: '' },
        receiptImageDataUrl: roomPreviewUrl,
        scanSource: 'ai',
        createdAt: now,
        updatedAt: now,
      };

      saveRoom(room);
      return res.json({ bill: room });
    } catch (err: unknown) {
      const elapsedMs = Date.now() - t0;
      const msg = err instanceof Error ? err.message : 'Receipt scan failed';
      console.log(`[scan-receipt] failed after ${elapsedMs}ms: ${msg.slice(0, 200)}`);
      lastScanDiagnostic = {
        at: Date.now(),
        status: 'error',
        elapsedMs,
        bytes: typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.length : undefined,
        error: msg.slice(0, 300),
        attempts: attemptLogs,
      };
      if (msg === 'SCAN_TIMEOUT' || msg.includes('AbortError') || msg.includes('aborted')) {
        return res.status(504).json({
          error: 'Receipt scanning timed out. Tap Retry or try a closer photo of the receipt.',
        });
      }
      if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
        return res.status(503).json({
          error: 'The receipt scanner is experiencing brief high demand. Tap Retry in a moment.',
        });
      }
      if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
        return res.status(403).json({
          error: 'Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
        });
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        return res.status(429).json({
          error: 'Rate limit reached while scanning. Please wait a few seconds and tap Retry.',
        });
      }
      return res.status(500).json({ error: 'Unable to read that receipt right now. Please tap Retry or try another photo.' });
    }
  });

  // Create a new bill (sample, offline OCR parsed bill, or blank manual split)
  app.post('/api/bills', (req, res) => {
    const { preset, parsedBill } = req.body ?? {};
    if (preset === 'sample') {
      const sample = createSampleBill();
      saveRoom(sample);
      return res.json({ bill: sample });
    }

    if (parsedBill && typeof parsedBill === 'object') {
      const rawItems = Array.isArray(parsedBill.items) ? parsedBill.items : [];
      const items: BillItem[] = rawItems
        .slice(0, 100)
        .map((it: { name?: unknown; quantity?: unknown; totalCents?: unknown }, idx: number) => ({
          id: `item_${idx + 1}_${crypto.randomBytes(2).toString('hex')}`,
          name: (typeof it?.name === 'string' && it.name.trim() ? it.name.trim() : `Item ${idx + 1}`).slice(0, 80),
          quantity:
            typeof it?.quantity === 'number' && Number.isFinite(it.quantity) && it.quantity >= 1
              ? Math.min(50, Math.round(it.quantity))
              : 1,
          totalCents:
            typeof it?.totalCents === 'number' && Number.isFinite(it.totalCents) && it.totalCents >= 0
              ? Math.min(10_000_000, Math.round(it.totalCents))
              : 0,
          claims: {},
        }))
        .filter((it: BillItem) => it.totalCents > 0);

      if (items.length > 0) {
        const now = Date.now();
        const safeTipCents =
          typeof parsedBill.customTipCents === 'number' && Number.isFinite(parsedBill.customTipCents)
            ? Math.max(0, Math.min(10_000_000, Math.round(parsedBill.customTipCents)))
            : 0;
        const safePreview =
          typeof parsedBill.receiptImageDataUrl === 'string' &&
          parsedBill.receiptImageDataUrl.startsWith('data:image/') &&
          parsedBill.receiptImageDataUrl.length < 450_000
            ? parsedBill.receiptImageDataUrl
            : undefined;

        const room: BillRoom = {
          id: generateRoomId(),
          merchantName:
            typeof parsedBill.merchantName === 'string' && parsedBill.merchantName.trim()
              ? parsedBill.merchantName.trim().slice(0, 64)
              : 'Scanned Receipt',
          dateLabel:
            typeof parsedBill.dateLabel === 'string' && parsedBill.dateLabel.trim()
              ? parsedBill.dateLabel.trim().slice(0, 32)
              : 'Offline Scan',
          currency:
            typeof parsedBill.currency === 'string' && parsedBill.currency.trim()
              ? parsedBill.currency.trim().slice(0, 4)
              : '$',
          items,
          taxCents:
            typeof parsedBill.taxCents === 'number' && Number.isFinite(parsedBill.taxCents)
              ? Math.max(0, Math.min(10_000_000, Math.round(parsedBill.taxCents)))
              : 0,
          serviceChargeCents:
            typeof parsedBill.serviceChargeCents === 'number' &&
            Number.isFinite(parsedBill.serviceChargeCents)
              ? Math.max(0, Math.min(10_000_000, Math.round(parsedBill.serviceChargeCents)))
              : 0,
          tipMode: safeTipCents > 0 ? 'custom' : 'percent',
          tipPercent: safeTipCents > 0 ? 0 : 18,
          customTipCents: safeTipCents,
          participants: [{ id: 'p_1', name: 'You', color: SEAT_COLORS[0], settled: false }],
          paymentInfo: { method: 'venmo', handle: '' },
          receiptImageDataUrl: safePreview,
          scanSource: 'local',
          scanNote:
            typeof parsedBill.scanNote === 'string' && parsedBill.scanNote.trim()
              ? parsedBill.scanNote.trim().slice(0, 180)
              : undefined,
          createdAt: now,
          updatedAt: now,
        };
        saveRoom(room);
        return res.json({ bill: room });
      }
    }

    const now = Date.now();
    const room: BillRoom = {
      id: generateRoomId(),
      merchantName: 'Dinner Bill',
      dateLabel: 'Today',
      currency: '$',
      items: [
        { id: `item_${crypto.randomBytes(3).toString('hex')}`, name: 'Shared Appetizer', quantity: 1, totalCents: 1600, claims: {} },
      ],
      taxCents: 0,
      serviceChargeCents: 0,
      tipMode: 'percent',
      tipPercent: 18,
      customTipCents: 0,
      participants: [{ id: 'p_1', name: 'You', color: SEAT_COLORS[0], settled: false }],
      paymentInfo: { method: 'venmo', handle: '' },
      createdAt: now,
      updatedAt: now,
    };
    saveRoom(room);
    return res.json({ bill: room });
  });

  // Get authoritative bill state
  app.get('/api/bills/:id', (req, res) => {
    const roomId = req.params.id;
    if (!ROOM_ID_RE.test(roomId)) {
      return res.status(400).json({ error: 'Invalid bill link.' });
    }
    const room = loadRoom(roomId);
    if (!room) {
      return res.status(404).json({ error: 'This bill split could not be found.' });
    }
    return res.json({ bill: room, presenceCount: getPresenceCount(roomId) });
  });

  // Apply mutation via HTTP (fallback / sync)
  app.post('/api/bills/:id/action', (req, res) => {
    const roomId = req.params.id;
    if (!ROOM_ID_RE.test(roomId)) {
      return res.status(400).json({ error: 'Invalid bill link.' });
    }
    const room = loadRoom(roomId);
    if (!room) {
      return res.status(404).json({ error: 'Bill not found.' });
    }
    const action = req.body?.action as BillAction | undefined;
    if (!action || typeof action.type !== 'string') {
      return res.status(400).json({ error: 'Invalid action payload.' });
    }
    const updated = applyBillAction(room, action);
    saveRoom(updated);
    broadcastRoomState(roomId, updated);
    return res.json({ bill: updated, presenceCount: getPresenceCount(roomId) });
  });

  // Return authoritative Android APK version metadata for the built-in in-app updater
  const getApkFileTarget = () => {
    const apkDist = path.resolve(process.cwd(), 'apk-dist', 'Splitt.apk');
    const distApk = path.resolve(process.cwd(), 'dist', 'Splitt.apk');
    const publicApk = path.resolve(process.cwd(), 'public', 'Splitt.apk');
    if (fs.existsSync(apkDist)) return apkDist;
    if (fs.existsSync(distApk)) return distApk;
    if (fs.existsSync(publicApk)) return publicApk;
    return null;
  };

  app.get('/api/app-version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    let versionCode = 1;
    let versionName = '1.0';
    try {
      const gradlePath = path.resolve(process.cwd(), 'android', 'app', 'build.gradle');
      if (fs.existsSync(gradlePath)) {
        const gradleContent = fs.readFileSync(gradlePath, 'utf8');
        const codeMatch = gradleContent.match(/versionCode\s+(\d+)/);
        const nameMatch = gradleContent.match(/versionName\s+"([^"]+)"/);
        if (codeMatch) versionCode = Number.parseInt(codeMatch[1], 10) || 1;
        if (nameMatch) versionName = nameMatch[1];
      }
    } catch {
      // Fall back to defaults if build.gradle cannot be read
    }

    const target = getApkFileTarget();
    const apkSizeBytes = target ? fs.statSync(target).size : 0;

    res.json({
      versionCode,
      versionName,
      apkSizeBytes,
      apkAvailable: Boolean(target && apkSizeBytes > 500_000),
      downloadPath: '/api/download-apk',
      releaseNotes:
        'Built-in automatic APK updates, neon nebula receipt cards, and reliable Android download & share.',
    });
  });

  // Serve compiled Android APK directly for download (/api/download-apk bypasses any cached SW)
  const serveApk = (req: express.Request, res: express.Response) => {
    const target = getApkFileTarget();
    if (!target) {
      return res.status(404).send('APK not built yet.');
    }

    const stat = fs.statSync(target);
    const totalSize = stat.size;
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('X-APK-Total-Bytes', String(totalSize));

    const rawOffset = req.query.offset;
    const rawLimit = req.query.limit;
    if (typeof rawOffset === 'string' && typeof rawLimit === 'string') {
      const offset = Math.max(0, Math.min(totalSize, Number.parseInt(rawOffset, 10) || 0));
      const limit = Math.max(1, Math.min(12 * 1024 * 1024, Number.parseInt(rawLimit, 10) || 8 * 1024 * 1024));
      const end = Math.min(totalSize - 1, offset + limit - 1);
      if (offset >= totalSize) {
        return res.status(204).end();
      }
      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(end - offset + 1));
      return fs.createReadStream(target, { start: offset, end }).pipe(res);
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="Splitt.apk"');
    return res.sendFile(target);
  };
  app.get('/api/download-apk', serveApk);
  app.get('/Splitt.apk', serveApk);

  // Vite dev middleware or static dist serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const billId = url.searchParams.get('billId') || '';

    if (!ROOM_ID_RE.test(billId)) {
      ws.close(1008, 'Invalid billId');
      return;
    }

    const room = loadRoom(billId);
    if (!room) {
      ws.close(1008, 'Bill not found');
      return;
    }

    let set = roomSockets.get(billId);
    if (!set) {
      set = new Set();
      roomSockets.set(billId, set);
    }
    set.add(ws);

    ws.send(
      JSON.stringify({
        type: 'state',
        bill: loadRoom(billId) ?? room,
        presenceCount: getPresenceCount(billId),
      })
    );
    broadcastPresence(billId);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; action?: BillAction };
        if (msg.type === 'action' && msg.action && typeof msg.action.type === 'string') {
          const current = loadRoom(billId);
          if (!current) return;
          const updated = applyBillAction(current, msg.action);
          saveRoom(updated);
          broadcastRoomState(billId, updated);
        } else if (msg.type === 'sync') {
          const current = loadRoom(billId);
          if (current && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'state',
                bill: current,
                presenceCount: getPresenceCount(billId),
              })
            );
          }
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      const roomSet = roomSockets.get(billId);
      if (roomSet) {
        roomSet.delete(ws);
        if (roomSet.size === 0) {
          roomSockets.delete(billId);
        } else {
          broadcastPresence(billId);
        }
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Splitt server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
