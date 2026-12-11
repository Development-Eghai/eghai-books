import Image from "next/image";
import Link from "next/link";
import clsx from "clsx";

/**
 * The OFFICIAL eGhai logo, used exactly as supplied (public/brand/eghai-logo.png). Never recolour, crop, recreate or
 * redraw it. The product name "Books" is set as separate text beside it, so the logo asset itself is untouched.
 */
export function Logo({ href = "/", height = 40, product = true, className }: { href?: string | null; height?: number; product?: boolean; className?: string }) {
  const img = (
    <span className={clsx("inline-flex items-center gap-2.5", className)}>
      <Image src="/brand/eghai-logo.png" alt="eGhai | ஈகை" width={500} height={286} priority style={{ height, width: "auto" }} />
      {product && (
        <span className="border-l border-line pl-2.5 font-display font-semibold tracking-tight text-brand-700" style={{ lineHeight: 1, fontSize: Math.max(15, Math.round(height * 0.34)) }}>
          Books
        </span>
      )}
    </span>
  );
  return href ? <Link href={href} aria-label="eGhai Books home">{img}</Link> : img;
}
