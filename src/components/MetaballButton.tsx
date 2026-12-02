import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';

interface MetaballButtonProps {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  fullWidth?: boolean;
  variant?: 'lime' | 'violet';
}

/**
 * Signature pinched pill-to-circle metaball button matching the reference UI.
 */
export function MetaballButton({
  label,
  icon,
  onClick,
  disabled = false,
  fullWidth = false,
  variant = 'lime',
}: MetaballButtonProps) {
  const fillColor = variant === 'lime' ? '#BAF93A' : '#5E28D6';
  const textColor = variant === 'lime' ? 'text-[#14141A]' : 'text-white';
  const circleBg = variant === 'lime' ? 'bg-[#14141A]' : 'bg-[#BAF93A]';
  const arrowColor = variant === 'lime' ? 'text-[#BAF93A]' : 'text-[#14141A]';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative inline-flex items-center select-none cursor-pointer disabled:opacity-50 active:scale-[0.985] transition-transform ${
        fullWidth ? 'w-full' : ''
      }`}
    >
      {/* Main Pill */}
      <span
        className={`h-[54px] px-6 rounded-full flex items-center justify-center gap-2.5 font-display font-bold text-sm sm:text-[15px] tracking-tight whitespace-nowrap transition-colors ${textColor} ${
          fullWidth ? 'flex-1' : ''
        }`}
        style={{ backgroundColor: fillColor }}
      >
        {icon}
        <span>{label}</span>
      </span>

      {/* Concave Metaball Bridge */}
      <svg
        width="18"
        height="54"
        viewBox="0 0 18 54"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="-mx-2.5 shrink-0 pointer-events-none"
      >
        <path
          d="M0 9C6 9 6 16 9 16C12 16 12 9 18 9V45C12 45 12 38 9 38C6 38 6 45 0 45V9Z"
          fill={fillColor}
        />
      </svg>

      {/* Circular Endcap */}
      <span
        className="w-[54px] h-[54px] rounded-full flex items-center justify-center shrink-0 p-[5px]"
        style={{ backgroundColor: fillColor }}
      >
        <span
          className={`w-full h-full rounded-full flex items-center justify-center transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${circleBg}`}
        >
          <ArrowUpRight className={`w-5 h-5 stroke-[2.25] ${arrowColor}`} />
        </span>
      </span>
    </button>
  );
}
