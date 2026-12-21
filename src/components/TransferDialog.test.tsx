import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { act } from "react";
import { openPage, type Page } from "../lib/page.fixture.ts";

import type { Machine } from "../../shared/machines.ts";
import type { TransferJob } from "../../shared/transfers.ts";
import { SettingsProvider } from "../lib/settings.ts";
import { transferTargets } from "../lib/transferTargets.ts";
import { TransferDialog } from "./TransferDialog.tsx";

const machine = (id: string, name: string, kind: Machine["kind"], state: Machine["state"] = "connected"): Machine => ({ id, name, kind, enabled: true, state, error: null, snapshot: null });

describe("transferTargets", () => {
  it("offers this PC and the connected SSH PCs, never the source", () => {
    const roster = [machine("local", "hub", "local"), machine("a", "curvy", "ssh"), machine("b", "umbra", "ssh", "disconnected"), machine("c", "phone", "relay")];
    expect(transferTargets(roster, "a").map((row) => row.id)).toEqual(["local"]);
    expect(transferTargets(roster, "local").map((row) => row.id)).toEqual(["a"]);
  });
});

describe("TransferDialog", () => {
  let page: Page;
  const HTMLElementBefore = Object.getOwnPropertyDescriptor(globalThis, "HTMLElement");
  const posted: unknown[] = [];
  let polls = 0;
  const job = (phase: TransferJob["phase"], more: Partial<TransferJob> = {}): TransferJob => ({
    id: "job1", from: { machine: "a", name: "curvy", path: "/home/dev/project" }, to: { machine: "local", name: "hub", directory: "/home/dev" },
    item: "project", kind: "directory", phase, bytes: 2048, size: 300_000, rate: 1024, elapsed_ms: 2000, error: null, error_code: null, ...more,
  });

  beforeEach(() => {
    page = openPage("http://pastir.test/");
    Object.defineProperty(globalThis, "HTMLElement", { configurable: true, value: page.window.HTMLElement });
    posted.length = 0;
    polls = 0;
    spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/api/machines")) return Response.json({ machines: [machine("local", "hub", "local"), machine("a", "curvy", "ssh"), machine("b", "umbra", "ssh", "disconnected")] });
      if (url.includes("/api/workspace/directories")) return Response.json({ path: "/home/dev", parent: "/home", home: "/home/dev", directories: ["work"], truncated: false });
      if (url.endsWith("/api/transfers") && init?.method === "POST") { posted.push(JSON.parse(String(init.body))); return Response.json(job("starting", { bytes: 0, rate: null }), { status: 202 }); }
      if (url.includes("/api/transfers/job1")) { polls++; return Response.json(polls === 1 ? job("copying") : job("done", { bytes: 4096 })); }
      return new Response("not found", { status: 404 });
    }, { preconnect: globalThis.fetch.preconnect }));
  });

  afterEach(async () => {
    await page.close();
    mock.restore();
    if (HTMLElementBefore) Object.defineProperty(globalThis, "HTMLElement", HTMLElementBefore);
    else Reflect.deleteProperty(globalThis, "HTMLElement");
  });

  const settle = async (turns = 4) => { for (let i = 0; i < turns; i++) await act(async () => { await Promise.resolve(); }); };
  const until = async (shown: () => boolean): Promise<void> => {
    for (let turn = 0; turn < 400 && !shown(); turn++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect(shown()).toBe(true);
  };

  it("lists the PCs a copy can land on, posts the copy for the folder picked and follows it to the end", async () => {
    await page.render(<SettingsProvider><TransferDialog source={{ machineId: "a", machineName: "curvy", path: "/home/dev/project", kind: "directory" }} onClose={() => undefined} /></SettingsProvider>);
    await settle();
    const document = page.window.document;
    expect(document.body.textContent).toContain("The folder project on curvy");
    const options = [...document.querySelectorAll("select option")].map((option) => option.textContent);
    expect(options).toEqual(["hub"]);
    const copyHere = [...document.querySelectorAll("button")].find((button) => button.textContent === "Copy here");
    expect(copyHere).toBeDefined();
    expect(copyHere!.hasAttribute("disabled")).toBe(false);
    await act(async () => { copyHere!.click(); await Promise.resolve(); });
    await settle();
    expect(posted).toEqual([{ from: { machine: "a", path: "/home/dev/project" }, to: { machine: "local", directory: "~" } }]);
    expect(document.body.textContent).toContain("Asking both PCs");
    // the picker gives way to the progress; two polls later the job is done
    expect(document.querySelector(".dir-browser")).toBeNull();
    await until(() => document.body.textContent?.includes("Copying project to hub") === true);
    expect(document.body.textContent).toContain("2 KB sent, compressed");
    await until(() => document.body.textContent?.includes("project is now in /home/dev on hub.") === true);
    expect(document.body.textContent).toContain("4 KB sent, compressed");
    expect(polls).toBe(2);
  });

  it("offers Replace when something of the name is already there, and posts the copy again with replace", async () => {
    let answers = 0;
    spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/api/machines")) return Response.json({ machines: [machine("local", "hub", "local"), machine("a", "curvy", "ssh")] });
      if (url.includes("/api/workspace/directories")) return Response.json({ path: "/home/dev", parent: "/home", home: "/home/dev", directories: [], truncated: false });
      if (url.endsWith("/api/transfers") && init?.method === "POST") { posted.push(JSON.parse(String(init.body))); return Response.json(job(++answers === 1 ? "failed" : "done", answers === 1 ? { error_code: "exists", error: "project is already in /home/dev on hub", bytes: 0 } : {}), { status: 202 }); }
      return new Response("not found", { status: 404 });
    }, { preconnect: globalThis.fetch.preconnect }));
    await page.render(<SettingsProvider><TransferDialog source={{ machineId: "a", path: "/home/dev/project", kind: "directory" }} onClose={() => undefined} /></SettingsProvider>);
    await settle();
    const document = page.window.document;
    const copyHere = [...document.querySelectorAll("button")].find((button) => button.textContent === "Copy here")!;
    await act(async () => { copyHere.click(); await Promise.resolve(); });
    await settle();
    expect(document.body.textContent).toContain("Something called project is already in /home/dev on hub.");
    const replace = [...document.querySelectorAll("button")].find((button) => button.textContent === "Replace it")!;
    await act(async () => { replace.click(); await Promise.resolve(); });
    await settle();
    expect(posted).toEqual([
      { from: { machine: "a", path: "/home/dev/project" }, to: { machine: "local", directory: "~" } },
      { from: { machine: "a", path: "/home/dev/project" }, to: { machine: "local", directory: "~" }, replace: true },
    ]);
    expect(document.body.textContent).toContain("project is now in /home/dev on hub.");
  });

  it("says so when no other PC is connected", async () => {
    spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ machines: [machine("local", "hub", "local"), machine("a", "curvy", "ssh", "disconnected")] }), { preconnect: globalThis.fetch.preconnect }));
    await page.render(<SettingsProvider><TransferDialog source={{ machineId: "local", path: "/srv/x", kind: "file" }} onClose={() => undefined} /></SettingsProvider>);
    await settle();
    expect(page.window.document.body.textContent).toContain("No other PC is connected.");
    expect(page.window.document.querySelector("select")).toBeNull();
  });
});
