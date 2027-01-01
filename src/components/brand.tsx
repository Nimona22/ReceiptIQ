type BrandProps = {
  tone?: "dark" | "light";
  size?: number;
  className?: string;
};

export function BrandMark({ size = 32, className }: BrandProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M4 2h18l9 9v8c0 4-2 7-6 8l6 7H20l-6-8h-2v8H4zm8 8v9h7a4.5 4.5 0 0 0 0-9z"
      />
      <path fill="var(--coral)" d="M23 1h10v10z" />
    </svg>
  );
}

export function Brand({ tone = "dark", size, className = "" }: BrandProps) {
  return (
    <span className={`brand-lockup brand-${tone} ${className}`}>
      <BrandMark size={size} />
      <span>ReceiptIQ</span>
    </span>
  );
}

/** Fine engraved lines on the printed side of a request. */
export function Engraving() {
  return (
    <svg
      aria-hidden="true"
      className="engraving"
      viewBox="0 0 360 240"
      preserveAspectRatio="none"
      fill="none"
      stroke="currentColor"
    >
      {Array.from({ length: 43 }, (_, i) => (
        <path
          key={i}
          d={`M${8 + i * 4} 246 C 180 ${230 - i * 6}, 154 ${32 + i * 5}, 370 ${8 + i * 3.6}`}
        />
      ))}
    </svg>
  );
}
