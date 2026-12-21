import type { Machine } from "../../shared/machines.ts";

/**
 * The PCs a copy can land on (TransferDialog): this one, and the SSH PCs connected now, since those are the
 * shells the hub can run tar in (server/transfers.ts); never the source itself.
 */
export function transferTargets(machines: readonly Machine[], sourceId: string): Machine[] {
  return machines.filter((machine) => machine.id !== sourceId && machine.enabled && (machine.kind === "local" || (machine.kind === "ssh" && machine.state === "connected")));
}
