/**
 * `/api/transfers` (shared/transfers.ts): copies between PCs, run by this server (transfers.ts). Only the
 * server that manages PCs has them; a bridge on a PC answers 404, as it does for /api/machines.
 */
import type { TransferRequest } from "../shared/transfers.ts";
import { badRequest, errorResponse, isJsonObject, jsonResponse, setRequestRoute } from "./http.ts";
import type { MachineManager } from "./machines.ts";
import { TransferError, Transfers } from "./transfers.ts";

const TRANSFERS_PATH = /^\/api\/transfers(?:\/([^/]+))?$/;

const registry = new WeakMap<MachineManager, Transfers>();

/** One set of jobs per manager, made when first asked, so the routes carry no state of their own. */
export function transfersFor(manager: MachineManager): Transfers {
  let transfers = registry.get(manager);
  if (transfers === undefined) {
    transfers = new Transfers((id) => manager.transferShell(id));
    registry.set(manager, transfers);
  }
  return transfers;
}

/** Every copy under way stopped with the server; a manager that never had one is left alone. */
export function stopTransfers(manager: MachineManager): void { registry.get(manager)?.stop(); }

function fail(error: TransferError): Response {
  return jsonResponse({ error: { code: error.code, message: error.message } }, error.status);
}

function end(value: unknown): value is { machine: string } & Record<string, unknown> {
  return isJsonObject(value) && typeof value.machine === "string" && value.machine !== "";
}

export async function handleTransferRequest(request: Request, pathname: string, manager: MachineManager | null | undefined): Promise<Response | null> {
  const match = TRANSFERS_PATH.exec(pathname);
  if (match === null) return null;
  const id = match[1];
  setRequestRoute(id === undefined ? "/api/transfers" : "/api/transfers/:id");
  if (manager == null) return jsonResponse({ error: { code: "bridge_only", message: "Copy between PCs from the connection server" } }, 404);
  const transfers = transfersFor(manager);
  try {
    if (id === undefined) {
      if (request.method === "GET") return jsonResponse({ transfers: transfers.list() }, 200, { "cache-control": "no-store" });
      if (request.method !== "POST") return jsonResponse({ error: { code: "method_not_allowed", message: "Use GET or POST" } }, 405);
      const body: unknown = await request.json().catch(() => null);
      if (!isJsonObject(body) || !end(body.from) || !end(body.to) || typeof body.from.path !== "string" || typeof body.to.directory !== "string" || (body.replace !== undefined && typeof body.replace !== "boolean")) {
        return badRequest("invalid_body", "Expected { from: { machine, path }, to: { machine, directory }, replace? }");
      }
      const asked: TransferRequest = { from: { machine: body.from.machine, path: body.from.path }, to: { machine: body.to.machine, directory: body.to.directory }, ...(body.replace === undefined ? {} : { replace: body.replace }) };
      return jsonResponse(transfers.start(asked), 202, { "cache-control": "no-store" });
    }
    if (request.method === "DELETE") {
      const job = transfers.cancel(id);
      return job === undefined ? jsonResponse({ error: { code: "job_not_found", message: "Transfer not found" } }, 404) : jsonResponse(job, 200, { "cache-control": "no-store" });
    }
    if (request.method !== "GET") return jsonResponse({ error: { code: "method_not_allowed", message: "Use GET or DELETE" } }, 405);
    const job = transfers.get(id);
    return job === undefined ? jsonResponse({ error: { code: "job_not_found", message: "Transfer not found" } }, 404) : jsonResponse(job, 200, { "cache-control": "no-store" });
  } catch (error) {
    return error instanceof TransferError ? fail(error) : errorResponse(error);
  }
}
