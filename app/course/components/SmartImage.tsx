"use client";

import { useCallback, useState, type ReactNode } from "react";

interface Props {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  /** Shown instead of a broken-image icon when the file is missing */
  fallback: ReactNode;
}

export default function SmartImage({ src, alt, width, height, className, fallback }: Props) {
  const [failed, setFailed] = useState(false);

  // the image may already have failed before React attached onError
  const ref = useCallback((img: HTMLImageElement | null) => {
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, []);

  if (!src || failed) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={alt}
      width={width}
      height={height}
      className={className}
      onError={() => setFailed(true)}
    />
  );
}
