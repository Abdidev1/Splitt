import { useEffect, useRef } from 'react';

interface HalftoneBackgroundProps {
  dark?: boolean;
}

/**
 * Renders resolution-independent, zero-pixelation theme backgrounds:
 * - Black mode: Retina Canvas2D 3D undulating dotted wave ribbons on pure black.
 * - White mode: Crisp vector SVG optical glass arcs with prismatic chromatic dispersion on white.
 */
export function HalftoneBackground({ dark = false }: HalftoneBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!dark) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;

    const drawWaves = () => {
      const width = parent.clientWidth;
      const height = parent.clientHeight;
      if (width <= 0 || height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Pure deep black base
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);

      // Smooth 3D multi-octave surface function (undulating fabric / wave terrain)
      const surfaceZ = (nx: number, ny: number): number => {
        const w1 = Math.sin(nx * 5.2 + ny * 2.4 + 0.6) * 0.42;
        const w2 = Math.cos(nx * 9.1 - ny * 4.7 + 1.4) * 0.28;
        const w3 = Math.sin(nx * 3.1 - ny * 7.5 + Math.cos(nx * 4.0) * 0.9) * 0.24;
        const w4 = Math.cos((nx * 14.2 + ny * 8.6) * 0.85) * 0.12;
        const swell = Math.sin(ny * 10.5 + Math.sin(nx * 6.0) * 1.1) * 0.14;
        return w1 + w2 + w3 + w4 + swell;
      };

      const rowSpacing = Math.max(9.5, Math.min(12.5, height / 95));
      const dotSpacing = 3.6;
      const amplitude = Math.max(22, Math.min(34, height * 0.032));
      const rows = Math.ceil((height + amplitude * 2) / rowSpacing) + 4;
      const cols = Math.ceil(width / dotSpacing) + 2;

      for (let r = -2; r < rows; r++) {
        const baseY = r * rowSpacing;
        const ny = baseY / Math.max(height, 700);

        for (let c = 0; c < cols; c++) {
          const x = c * dotSpacing;
          const nx = x / Math.max(width, 900);

          const z = surfaceZ(nx, ny);
          const zNextY = surfaceZ(nx, ny + 0.014);
          const zNextX = surfaceZ(nx + 0.012, ny);

          const dySlope = (zNextY - z) / 0.014;
          const dxSlope = (zNextX - z) / 0.012;

          // Directional lighting + crest elevation gives the crisp white ribbons & dark folds
          const light = 0.45 + z * 0.62 - dySlope * 0.18 + dxSlope * 0.06;
          const intensity = Math.max(0, Math.min(1, light));

          if (intensity < 0.1) continue;

          const y = baseY - z * amplitude;
          if (y < -4 || y > height + 4) continue;

          // Highlight ridges shine crisp white; valleys fade into deep shadow
          const alpha = Math.pow(intensity, 1.45) * 0.96;
          const radius = 0.55 + Math.pow(intensity, 1.3) * 0.78;

          ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    drawWaves();

    const observer = new ResizeObserver(() => {
      drawWaves();
    });
    observer.observe(parent);
    window.addEventListener('resize', drawWaves);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', drawWaves);
    };
  }, [dark]);

  if (dark) {
    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 w-full h-full z-0"
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 w-full h-full z-0 overflow-hidden bg-[#FAF9F6]"
    >
      <svg
        viewBox="0 0 1600 1000"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Warm ivory-white studio canvas */}
          <radialGradient id="whiteStudioBg" cx="25%" cy="18%" r="90%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="55%" stopColor="#FAF8F4" />
            <stop offset="100%" stopColor="#F3F5F8" />
          </radialGradient>

          {/* Translucent optical glass body gradients */}
          <linearGradient id="glassBodyPrimary" x1="15%" y1="5%" x2="85%" y2="95%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
            <stop offset="32%" stopColor="#E2E8F0" stopOpacity="0.46" />
            <stop offset="68%" stopColor="#FFFFFF" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#CBD5E1" stopOpacity="0.34" />
          </linearGradient>

          <linearGradient id="glassBodyUpper" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
            <stop offset="45%" stopColor="#E2E8F0" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#94A3B8" stopOpacity="0.22" />
          </linearGradient>

          <linearGradient id="glassBodyLower" x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor="#CBD5E1" stopOpacity="0.38" />
            <stop offset="35%" stopColor="#FFFFFF" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#F8FAFC" stopOpacity="0.92" />
          </linearGradient>

          {/* Prismatic spectral dispersion gradients */}
          <linearGradient id="prismSweepLeft" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#2563EB" stopOpacity="0.85" />
            <stop offset="22%" stopColor="#06B6D4" stopOpacity="0.7" />
            <stop offset="48%" stopColor="#FACC15" stopOpacity="0.82" />
            <stop offset="72%" stopColor="#F97316" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#EF4444" stopOpacity="0.75" />
          </linearGradient>

          <linearGradient id="prismSweepUpper" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.82" />
            <stop offset="35%" stopColor="#F59E0B" stopOpacity="0.86" />
            <stop offset="68%" stopColor="#EF4444" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.78" />
          </linearGradient>

          <linearGradient id="prismSweepLower" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#1D4ED8" stopOpacity="0.85" />
            <stop offset="28%" stopColor="#06B6D4" stopOpacity="0.6" />
            <stop offset="56%" stopColor="#F59E0B" stopOpacity="0.88" />
            <stop offset="82%" stopColor="#DC2626" stopOpacity="0.8" />
            <stop offset="100%" stopColor="#2563EB" stopOpacity="0.65" />
          </linearGradient>

          <linearGradient id="darkEdgeRim" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#0F172A" stopOpacity="0.72" />
            <stop offset="45%" stopColor="#475569" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#1E293B" stopOpacity="0.78" />
          </linearGradient>

          <filter id="prismBlurSoft" x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur stdDeviation="8.5" />
          </filter>

          <filter id="prismBlurTight" x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="3.5" />
          </filter>

          <filter id="glassSoftGlow" x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur stdDeviation="22" />
          </filter>
        </defs>

        {/* Background */}
        <rect width="1600" height="1000" fill="url(#whiteStudioBg)" />

        {/* Soft ambient glass shadow */}
        <path
          d="M 240 1050 C 260 540, 620 140, 1280 -80 L 1680 -80 L 1680 1050 Z"
          fill="#E2E8F0"
          opacity="0.28"
          filter="url(#glassSoftGlow)"
        />

        {/* Main sweeping outer crystal arch */}
        <path
          d="M 285 1040 C 265 565, 595 155, 1185 -60 L 1650 -60 C 1105 145, 765 510, 740 1040 Z"
          fill="url(#glassBodyPrimary)"
        />

        {/* Chromatic dispersion aura along the main inner sweep */}
        <path
          d="M 742 1040 C 768 518, 1100 152, 1635 -45"
          fill="none"
          stroke="url(#prismSweepLeft)"
          strokeWidth="22"
          strokeLinecap="round"
          opacity="0.52"
          filter="url(#prismBlurSoft)"
        />
        <path
          d="M 746 1040 C 772 520, 1106 156, 1640 -42"
          fill="none"
          stroke="url(#prismSweepLeft)"
          strokeWidth="7"
          strokeLinecap="round"
          opacity="0.68"
          filter="url(#prismBlurTight)"
        />

        {/* Upper curved lens dome */}
        <path
          d="M 655 -40 C 590 155, 690 365, 925 365 C 1170 365, 1425 220, 1640 70 L 1640 -40 Z"
          fill="url(#glassBodyUpper)"
        />

        {/* Prismatic caustic along upper dome edge */}
        <path
          d="M 658 -40 C 594 152, 694 360, 925 360 C 1168 360, 1422 216, 1640 68"
          fill="none"
          stroke="url(#prismSweepUpper)"
          strokeWidth="16"
          opacity="0.48"
          filter="url(#prismBlurSoft)"
        />
        <path
          d="M 655 -40 C 590 155, 690 365, 925 365 C 1170 365, 1425 220, 1640 70"
          fill="none"
          stroke="url(#darkEdgeRim)"
          strokeWidth="2.2"
        />
        <path
          d="M 672 -40 C 612 142, 704 342, 928 342 C 1160 342, 1412 204, 1640 52"
          fill="none"
          stroke="#0F172A"
          strokeWidth="1.15"
          opacity="0.55"
        />
        <path
          d="M 688 -40 C 632 132, 718 324, 932 324 C 1154 324, 1405 188, 1640 36"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.5"
          opacity="0.92"
        />

        {/* Lower-right overlapping curved glass lens */}
        <path
          d="M 595 1040 C 640 715, 905 495, 1285 495 C 1435 495, 1555 525, 1650 580 L 1650 1040 Z"
          fill="url(#glassBodyLower)"
        />

        {/* Prismatic dispersion along lower-right lens rim */}
        <path
          d="M 598 1040 C 644 720, 908 502, 1285 502 C 1434 502, 1552 532, 1650 585"
          fill="none"
          stroke="url(#prismSweepLower)"
          strokeWidth="20"
          opacity="0.55"
          filter="url(#prismBlurSoft)"
        />
        <path
          d="M 604 1040 C 649 726, 912 508, 1285 508 C 1432 508, 1550 538, 1650 590"
          fill="none"
          stroke="url(#prismSweepLower)"
          strokeWidth="6"
          opacity="0.72"
          filter="url(#prismBlurTight)"
        />

        {/* Crisp optical bevel rims (vector sharp at any zoom) */}
        {/* Outer left sweep bevels */}
        <path
          d="M 285 1040 C 265 565, 595 155, 1185 -60"
          fill="none"
          stroke="url(#darkEdgeRim)"
          strokeWidth="2.4"
        />
        <path
          d="M 304 1040 C 284 574, 610 168, 1205 -60"
          fill="none"
          stroke="#0F172A"
          strokeWidth="1.1"
          opacity="0.48"
        />
        <path
          d="M 320 1040 C 302 582, 628 180, 1228 -60"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="3"
          opacity="0.95"
        />

        {/* Inner sweep bevels */}
        <path
          d="M 740 1040 C 765 510, 1105 145, 1650 -60"
          fill="none"
          stroke="url(#darkEdgeRim)"
          strokeWidth="2"
        />
        <path
          d="M 724 1040 C 750 500, 1088 136, 1626 -60"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          opacity="0.92"
        />

        {/* Lower lens double bevel */}
        <path
          d="M 595 1040 C 640 715, 905 495, 1285 495 C 1435 495, 1555 525, 1650 580"
          fill="none"
          stroke="url(#darkEdgeRim)"
          strokeWidth="2.2"
        />
        <path
          d="M 616 1040 C 660 730, 916 515, 1285 515 C 1430 515, 1546 544, 1650 598"
          fill="none"
          stroke="#0F172A"
          strokeWidth="1.05"
          opacity="0.48"
        />
        <path
          d="M 632 1040 C 676 742, 926 530, 1285 530 C 1425 530, 1540 558, 1650 612"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="3"
          opacity="0.95"
        />
      </svg>
    </div>
  );
}
