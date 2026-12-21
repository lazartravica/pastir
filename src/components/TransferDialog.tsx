/**
 * Copy a file or folder to another PC, from the Files dialog (DirectoryBrowser's row and folder actions).
 * The hub does the copying (shared/transfers.ts): the bytes go from the one PC to the other through it,
 * compressed, never through this browser. This sheet picks the PC and the folder the item lands in, then
 * follows the job until it is done, failed or cancelled; closing it leaves a copy under way running.
 */
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import "./TransferDialog.css";
import { DirectoryBrowser } from "./DirectoryBrowser.tsx";

import type { Machine } from "../../shared/machines.ts";
import type { TransferJob } from "../../shared/transfers.ts";
import { ApiError, cancelTransfer, fetchMachines, fetchTransfer, startTransfer } from "../lib/api.ts";
import { formatBytes } from "../lib/bridgeProgress.ts";
import { useT } from "../lib/i18n.ts";
import { MachineContext } from "../lib/machineContext.tsx";
import { nativeModalOver, useFocusTrap } from "../lib/useFocusTrap.ts";
import { useSheetSwipe } from "../lib/sheets.ts";
import { usePhoneSheetBack } from "../lib/sheetHistory.ts";
import { transferTargets } from "../lib/transferTargets.ts";

export interface TransferSource {
  machineId: string;
  /** the source PC's name when the caller knows it; else the roster's */
  machineName?: string;
  path: string;
  kind: "file" | "directory";
}

interface Props {
  source: TransferSource;
  onClose: () => void;
}

const POLL_MS = 600;

const running = (job: TransferJob | null): boolean => job !== null && (job.phase === "starting" || job.phase === "copying");

export function TransferDialog({ source, onClose }: Props) {
  const t = useT();
  const id = useId();
  const surface = useFocusTrap<HTMLDivElement>(true);
  const [machines, setMachines] = useState<Machine[] | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const [job, setJob] = useState<TransferJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const lastFolder = useRef<string | null>(null);
  const busy = starting || running(job);
  useSheetSwipe(surface, onClose);
  usePhoneSheetBack(onClose);

  useEffect(() => {
    const controller = new AbortController();
    fetchMachines(controller.signal).then((roster) => {
      setMachines(roster);
      setDestination((current) => current ?? transferTargets(roster, source.machineId)[0]?.id ?? null);
    }, (reason: unknown) => {
      if (controller.signal.aborted) return;
      setRosterError(reason instanceof ApiError ? reason.detail : t("The PCs could not be listed."));
    });
    return () => controller.abort();
  }, [source.machineId]);

  // Escape closes this sheet alone: the Files dialog under it listens on the window too, and would close with it
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || nativeModalOver(surface.current)) return;
      event.stopPropagation();
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  // one read after another while the job runs, never two at once; a page shown again simply asks on its next turn
  useEffect(() => {
    if (!running(job)) return;
    let gone = false;
    const timer = setTimeout(() => {
      fetchTransfer(job!.id).then((next) => { if (!gone) setJob(next); }, (reason: unknown) => {
        if (gone) return;
        if (reason instanceof ApiError && reason.status === 404) setJob({ ...job!, phase: "failed", error: t("The hub no longer has this copy."), error_code: "disconnected" });
        else setJob({ ...job!, elapsed_ms: job!.elapsed_ms + POLL_MS });
      });
    }, POLL_MS);
    return () => { gone = true; clearTimeout(timer); };
  }, [job]);

  const targets = machines === null ? [] : transferTargets(machines, source.machineId);
  const sourceName = source.machineName ?? machines?.find((machine) => machine.id === source.machineId)?.name ?? source.machineId;
  const item = source.path.slice(source.path.lastIndexOf("/") + 1) || source.path;

  const start = async (directory: string, replace: boolean): Promise<void> => {
    if (destination === null || starting) return;
    lastFolder.current = directory;
    setStarting(true);
    setRefusal(null);
    try {
      setJob(await startTransfer({ from: { machine: source.machineId, path: source.path }, to: { machine: destination, directory }, ...(replace ? { replace } : {}) }));
    } catch (reason: unknown) {
      const code = reason instanceof ApiError ? reason.code : null;
      setRefusal(code === "transfer_busy" ? t("Too many copies are running; wait for one to finish.")
        : code === "machine_offline" ? t("That PC is not connected right now.")
        : code === "transfer_unsupported" ? t("Files can be copied to this PC and to PCs connected over SSH.")
        : reason instanceof ApiError ? reason.detail : t("The copy could not be started."));
    } finally {
      setStarting(false);
    }
  };

  const cancel = async (): Promise<void> => {
    if (job === null) return;
    try { setJob(await cancelTransfer(job.id)); }
    catch { /* the next poll says where it stands */ }
  };

  const outcome = (): string | null => {
    if (job === null) return null;
    const vars = { item: job.item, pc: job.to.name, directory: job.to.directory, path: job.from.path, from: job.from.name };
    switch (job.phase) {
      case "starting": return t("Asking both PCs…");
      case "copying": return t("Copying {item} to {pc}…", vars);
      case "done": return t("{item} is now in {directory} on {pc}.", vars);
      case "cancelled": return t("The copy was cancelled.");
      case "failed":
        switch (job.error_code) {
          case "exists": return t("Something called {item} is already in {directory} on {pc}.", vars);
          case "source_missing": return t("Nothing is at {path} on {from} any more.", vars);
          case "destination_missing": return t("There is no folder {directory} on {pc}.", vars);
          default: return job.error ?? t("The copy failed.");
        }
    }
  };

  const picking = job === null || job.phase === "cancelled" || (job.phase === "failed" && job.error_code !== "exists");
  return createPortal(
    <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={surface} className="modal transfer-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} tabIndex={-1} aria-busy={busy}>
        <header className="modal-header">
          <h2 className="modal-title" id={`${id}-title`}>{t("Copy to another PC")}</h2>
        </header>
        <div className="modal-body transfer-body">
          <p className="transfer-line" id={`${id}-body`}>
            {t(source.kind === "directory" ? "The folder {item} on {pc}" : "The file {item} on {pc}", { item, pc: sourceName })}
            <span className="transfer-path" dir="ltr">{source.path}</span>
          </p>
          {rosterError !== null && <p className="transfer-note transfer-error" role="alert">{rosterError}</p>}
          {machines !== null && targets.length === 0 && <p className="transfer-note" role="status">{t("No other PC is connected. Connect one in the sidebar first.")}</p>}
          {targets.length > 0 && (
            <label className="transfer-field">
              <span>{t("To")}</span>
              <select className="select" value={destination ?? ""} disabled={busy || !picking} onChange={(event) => setDestination(event.target.value)}>
                {targets.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
              </select>
            </label>
          )}
          {destination !== null && picking && (
            <MachineContext.Provider value={destination}>
              <DirectoryBrowser key={destination} start="" onPick={(directory) => void start(directory, false)} pickLabel={t("Copy here")} />
            </MachineContext.Provider>
          )}
          {refusal !== null && <p className="transfer-note transfer-error" role="alert">{refusal}</p>}
          {job !== null && (
            <div className="transfer-progress" role="status" aria-live="polite">
              <p className={`transfer-outcome${job.phase === "failed" ? " is-failed" : job.phase === "done" ? " is-done" : ""}`}>{outcome()}</p>
              {(job.phase === "copying" || job.phase === "done") && (
                <p className="transfer-figures">
                  <span>{t("{bytes} sent, compressed", { bytes: formatBytes(job.bytes) })}</span>
                  {job.size !== null && job.size > 0 && <span>{t("{size} of files to read", { size: formatBytes(job.size) })}</span>}
                  {job.rate !== null && job.phase === "copying" && <span>{t("{rate} per second", { rate: formatBytes(job.rate) })}</span>}
                </p>
              )}
              {running(job) && <p className="transfer-note">{t("Closing this keeps the copy going.")}</p>}
            </div>
          )}
        </div>
        <footer className="modal-footer">
          {job !== null && job.phase === "failed" && job.error_code === "exists" && (
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void start(lastFolder.current ?? job.to.directory, true)}>{t("Replace it")}</button>
          )}
          {running(job) && <button type="button" className="btn" onClick={() => void cancel()}>{t("Cancel the copy")}</button>}
          <button type="button" className={`btn${job?.phase === "done" ? " btn-primary" : ""}`} onClick={onClose}>{t("Close")}</button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
