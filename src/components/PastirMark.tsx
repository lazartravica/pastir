import { withBase } from "../lib/basePath.ts";
import type { ComponentProps } from "react";

export function PastirMark({ className, ...rest }: ComponentProps<"img">) {
  return <img src={withBase("/icons/icon-192.png?v=mono1")} alt="" {...rest} className={`pastir-mark${className ? ` ${className}` : ""}`} />;
}
