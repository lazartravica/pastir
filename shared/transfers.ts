/**
 * A copy of a file or folder from one PC to another, run by the server the browser talks to (the hub): it
 * reads the source as a compressed tar stream over that PC's ssh connection (or from its own disk when the
 * source is this PC) and unpacks the stream on the destination the same way, so the bytes travel
 * source → this server → destination once, compressed on the wire, and never through the browser. The two
 * PCs need no road to each other: the hub holds the connection to both.
 *
 * `POST /api/transfers` starts one and answers 202 with the job; `GET /api/transfers/:id` follows it,
 * `DELETE /api/transfers/:id` cancels it, `GET /api/transfers` lists the ones running and the ones just done.
 */
export interface TransferRequest {
  from: { machine: string; path: string };
  to: { machine: string; directory: string };
  /** something of the same name already at the destination is removed first; without it the copy is refused with `exists` */
  replace?: boolean;
}

export type TransferPhase = "starting" | "copying" | "done" | "failed" | "cancelled";

export type TransferErrorCode =
  /** nothing at the source path */
  | "source_missing"
  /** the destination folder does not exist, or cannot be entered */
  | "destination_missing"
  /** something of the item's name is already in the destination folder (send `replace`) */
  | "exists"
  /** tar on the source PC failed; `error` carries its words */
  | "source_failed"
  /** tar on the destination PC failed; `error` carries its words */
  | "destination_failed"
  /** a PC's connection went while the copy ran */
  | "disconnected"
  | "cancelled";

export interface TransferJob {
  id: string;
  from: { machine: string; name: string; path: string };
  to: { machine: string; name: string; directory: string };
  /** the file or folder's own name, which is also what it is called at the destination */
  item: string;
  /** what the source turned out to be; null until the source answered */
  kind: "file" | "directory" | null;
  phase: TransferPhase;
  /** compressed bytes moved so far */
  bytes: number;
  /** the bytes the item holds at the source (its files' sizes where the PC's du can tell them, else blocks on disk), when the source could say */
  size: number | null;
  /** compressed bytes per second over the copy so far */
  rate: number | null;
  elapsed_ms: number;
  error: string | null;
  error_code: TransferErrorCode | null;
}

/** POST's limits: a running count the hub keeps, so a page cannot queue a hundred tars. */
export const TRANSFERS_AT_ONCE = 4;
