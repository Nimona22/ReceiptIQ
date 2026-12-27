type BrandMarkProps = {
  size?: number;
  className?: string;
};

/**
 * ReceiptIQ brand mark: a receipt with a verified-corner check inside a
 * rounded emerald tile. Pure SVG so it stays crisp at any size.
 */
export function BrandMark({ size = 32, className }: BrandMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="9" fill="#0E6B4E" />
      <path
        d="M9.4 7.2h13.2v15.6l-2.2-1.45-2.2 1.45-2.2-1.45-2.2 1.45-2.2-1.45-2.2 1.45V7.2Z"
        fill="#FFFFFF"
      />
      <path d="M13 12h6" stroke="#0E6B4E" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M13 15.2h4" stroke="#0E6B4E" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="21.4" cy="21.4" r="4.7" fill="#7ADBB6" stroke="#0B3B2C" strokeWidth="1.5" />
      <path
        d="m19.3 21.5 1.5 1.5 2.5-2.7"
        fill="none"
        stroke="#0B3B2C"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type BrandProps = {
  tone?: "dark" | "light";
  size?: number;
  className?: string;
};

/** ReceiptIQ wordmark paired with the brand mark. */
export function Brand({ tone = "dark", size = 32, className }: BrandProps) {
  return (
    <span className={className ? `brand-lockup ${className}` : "brand-lockup"}>
      <BrandMark size={size} />
      <span className={`brand-wordmark brand-wordmark-${tone}`}>
        Receipt<span className="brand-wordmark-accent">IQ</span>
      </span>
    </span>
  );
}
