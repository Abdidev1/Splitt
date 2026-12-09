import { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Share2, X } from 'lucide-react';
import type { BillRoom } from '../types/bill.ts';
import { isNativeApp } from '../utils/apiBase.ts';
import { saveReceiptPngNative, shareReceiptPngNative } from '../utils/nativeShare.ts';
import { generateReceiptImage } from '../utils/receiptImage.ts';
import { buildShareText, computeBillSummary } from '../utils/splitMath.ts';

interface ShareReceiptModalProps {
  bill: BillRoom;
  shareUrl: string;
  onClose: () => void;
}

export function ShareReceiptModal({ bill, shareUrl, onClose }: ShareReceiptModalProps) {
  const [focusId, setFocusId] = useState<string>('all');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [generating, setGenerating] = useState(true);
  const [downloaded, setDownloaded] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);

  const summary = computeBillSummary(bill);

  useEffect(() => {
    let cancelled = false;
    setGenerating(true);
    generateReceiptImage(bill, focusId === 'all' ? undefined : focusId)
      .then((res) => {
        if (cancelled) return;
        setImageUrl(res.dataUrl);
        setImageBlob(res.blob);
        setGenerating(false);
      })
      .catch(() => {
        if (!cancelled) setGenerating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bill, focusId]);

  const shareText = buildShareText(bill, summary, shareUrl);
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  const slug = bill.merchantName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const fileName = `splitt-${slug || 'receipt'}.png`;

  const handleDownload = async () => {
    if (!imageUrl) return;
    if (isNativeApp()) {
      try {
        const res = await saveReceiptPngNative(imageUrl, fileName);
        setDownloaded(true);
        setShareNote(`Saved to ${res.location}`);
        window.setTimeout(() => setDownloaded(false), 2600);
        return;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Could not save PNG to device.';
        setShareNote(msg);
        return;
      }
    }

    const blobUrl = imageBlob ? URL.createObjectURL(imageBlob) : null;
    const link = document.createElement('a');
    link.download = fileName;
    link.href = blobUrl || imageUrl;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (blobUrl) {
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
    }
    setDownloaded(true);
    setShareNote('Receipt PNG downloaded.');
    window.setTimeout(() => setDownloaded(false), 2200);
  };

  const handleNativeShare = async () => {
    if (!imageUrl || !imageBlob) return;
    if (isNativeApp()) {
      try {
        await shareReceiptPngNative(imageUrl, fileName, `${bill.merchantName} Split`);
        return;
      } catch {
        await handleDownload();
        return;
      }
    }

    const file = new File([imageBlob], fileName, { type: 'image/png' });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `${bill.merchantName} Split — Splitt`,
        });
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    await handleDownload();
    setShareNote('Receipt PNG downloaded — drop it straight into your group chat.');
  };

  const handleCopyImage = async () => {
    if (!imageBlob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': imageBlob })]);
      setCopiedImg(true);
      setTimeout(() => setCopiedImg(false), 2200);
    } catch {
      await handleDownload();
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setShareNote(shareUrl);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14141A]/70 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Share split receipt image"
    >
      <div
        className="w-full sm:max-w-lg max-h-[92vh] flex flex-col bg-white dark:bg-[#1D1D25] rounded-t-[32px] sm:rounded-[28px] border border-black/10 dark:border-[#2B2B36] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-black/5 dark:border-[#2B2B36] shrink-0">
          <div>
            <h3 className="font-display font-bold text-lg text-[#14141A] dark:text-white">
              Share Receipt Split
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Send this receipt image to WhatsApp or group chat in one tap
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#14141A] dark:hover:text-white transition-colors"
            aria-label="Close share sheet"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* View filter tabs */}
        <div className="px-5 pt-3 pb-2.5 border-b border-black/5 dark:border-[#2B2B36] overflow-x-auto shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFocusId('all')}
              className={`min-h-[36px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                focusId === 'all'
                  ? 'bg-[#BAF93A] text-[#14141A]'
                  : 'bg-[#F2F1F7] dark:bg-[#262632] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#323240]'
              }`}
            >
              Full Group
            </button>
            {bill.participants.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setFocusId(p.id)}
                className={`min-h-[36px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                  focusId === p.id
                    ? 'bg-[#BAF93A] text-[#14141A]'
                    : 'bg-[#F2F1F7] dark:bg-[#262632] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#323240]'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        {/* Generated Receipt PNG Preview */}
        <div className="flex-1 overflow-y-auto p-5 bg-[#F2F1F7] dark:bg-[#14141A] flex flex-col items-center">
          {generating || !imageUrl ? (
            <div className="w-full max-w-[360px] h-80 rounded-2xl bg-white dark:bg-[#1D1D25] border border-black/5 dark:border-[#2B2B36] flex items-center justify-center">
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Rendering receipt image…</span>
            </div>
          ) : (
            <img
              src={imageUrl}
              alt={`${bill.merchantName} receipt split summary`}
              className="w-full max-w-[380px] h-auto rounded-xl"
              referrerPolicy="no-referrer"
            />
          )}
        </div>

        {/* Action Footer */}
        <div className="p-4 sm:p-5 bg-white dark:bg-[#1D1D25] border-t border-black/5 dark:border-[#2B2B36] space-y-2.5 shrink-0">
          {shareNote && (
            <p className="text-xs font-semibold text-[#14141A] bg-[#BAF93A] px-3.5 py-2 rounded-full text-center">
              {shareNote}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleNativeShare}
              disabled={!imageBlob}
              className="min-h-[48px] px-4 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] text-[#14141A] font-bold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.99] whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              <span>Share Receipt Image</span>
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[48px] px-4 rounded-full bg-[#5E28D6] hover:bg-[#5220C4] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4 text-[#88F7F4]" />
              <span>Send to WhatsApp</span>
            </a>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleDownload}
              disabled={!imageUrl}
              className="min-h-[42px] px-3 rounded-full border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 text-[#14141A] dark:text-slate-100 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              {downloaded ? <Check className="w-4 h-4 text-[#5E28D6] dark:text-[#BAF93A]" /> : <Download className="w-4 h-4" />}
              <span>{downloaded ? 'Saved' : 'Download'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyImage}
              disabled={!imageBlob}
              className="min-h-[42px] px-3 rounded-full border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 text-[#14141A] dark:text-slate-100 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              {copiedImg ? <Check className="w-4 h-4 text-[#5E28D6] dark:text-[#BAF93A]" /> : <Copy className="w-4 h-4" />}
              <span>{copiedImg ? 'Copied' : 'Copy PNG'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[42px] px-3 rounded-full border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 text-[#14141A] dark:text-slate-100 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              {copiedLink ? <Check className="w-4 h-4 text-[#5E28D6] dark:text-[#BAF93A]" /> : <Copy className="w-4 h-4" />}
              <span>{copiedLink ? 'Link Copied' : 'Copy Link'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
