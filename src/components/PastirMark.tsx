import type { ComponentProps } from "react";

export function PastirMark({ className, ...rest }: ComponentProps<"img">) {
  return <img src="/icons/icon-192.png?v=mono1" alt="" {...rest} className={`pastir-mark${className ? ` ${className}` : ""}`} />;
}
