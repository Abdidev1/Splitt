import { useEffect, useRef, useState } from 'react';
import { Camera, Upload, X } from 'lucide-react';

interface CameraModalProps {
  onCapture: (file: File) => void;
  onFallbackUpload: () => void;
  onClose: () => void;
}

export function CameraModal({ onCapture, onFallbackUpload, onClose }: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Live camera is not available in this browser. Upload a photo instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setReady(true);
        }
      } catch {
        if (active) {
          setError('Camera access was declined or unavailable. You can upload a receipt photo instead.');
        }
      }
    }

    startCamera();

    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || !ready) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 1600;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `receipt_${Date.now()}.jpg`, { type: 'image/jpeg' });
        onCapture(file);
      },
      'image/jpeg',
      0.9
    );
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#14141A]/85 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Take receipt photo"
    >
      <div
        className="w-full max-w-md max-h-[90vh] flex flex-col bg-[#1D1D25] text-white rounded-[32px] overflow-hidden border border-[#2B2B36] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2B2B36] shrink-0">
          <h3 className="font-display font-bold text-base">Frame Your Receipt</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            aria-label="Close camera"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error ? (
          <div className="px-6 py-10 bg-[#14141A] text-center space-y-5">
            <p className="text-sm text-slate-300 leading-relaxed max-w-xs mx-auto">{error}</p>
            <div className="flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onFallbackUpload();
                }}
                className="min-h-[46px] px-6 py-2.5 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] text-[#14141A] font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Choose Photo</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] px-5 py-2.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/15 text-white font-semibold text-sm inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Close</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="relative flex-1 min-h-0 max-h-[62vh] aspect-[3/4] mx-auto w-full bg-[#14141A] flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div className="pointer-events-none absolute inset-6 border-2 border-dashed border-[#88F7F4]/75 rounded-2xl" />
            </div>

            <div className="p-5 flex items-center justify-center bg-[#1D1D25] shrink-0">
              <button
                type="button"
                onClick={handleSnap}
                disabled={!ready}
                className="min-h-[52px] px-7 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] disabled:opacity-50 text-[#14141A] font-bold text-sm inline-flex items-center gap-2.5 transition-all active:scale-[0.98] cursor-pointer"
              >
                <Camera className="w-5 h-5" />
                <span>Capture Receipt</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
