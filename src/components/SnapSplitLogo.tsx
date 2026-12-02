interface SnapSplitLogoProps {
  size?: 'sm' | 'md';
}

export function SnapSplitLogo({ size = 'md' }: SnapSplitLogoProps) {
  const textClass = size === 'sm' ? 'text-lg' : 'text-xl';

  return (
    <span className="inline-flex items-center whitespace-nowrap shrink-0 select-none">
      <span
        className={`font-display font-bold tracking-tight text-[#14141A] dark:text-white ${textClass}`}
      >
        Splitt<span className="text-[#5E28D6] dark:text-[#BAF93A]">.</span>
      </span>
    </span>
  );
}
