import { contextBridge, ipcRenderer } from "electron";
import { linkHold } from "./openLink.ts";

// the update the app has downloaded (main.ts UpdateLine, or null), for the connection screen and the
// server's pages alike: main answers only those
contextBridge.exposeInMainWorld("pastirUpdate", {
  current: (): Promise<unknown> => ipcRenderer.invoke("pastir:update"),
  onChange: (listener: (update: unknown) => void): (() => void) => {
    const heard = (_event: unknown, update: unknown) => listener(update);
    ipcRenderer.on("pastir:update", heard);
    return () => { ipcRenderer.removeListener("pastir:update", heard); };
  },
  /** Restart to Update; settles only when Pastir keeps running after it (a .deb's password prompt cancelled) */
  install: (): Promise<void> => ipcRenderer.invoke("pastir:update-install"),
  close: (version: string): void => ipcRenderer.send("pastir:update-close", version),
  // Settings → About: the app's version and its own check (main.ts appUpdate, updates.ts AppUpdateState)
  state: (): Promise<unknown> => ipcRenderer.invoke("pastir:update-state"),
  onState: (listener: (state: unknown) => void): (() => void) => {
    const heard = (_event: unknown, state: unknown) => listener(state);
    ipcRenderer.on("pastir:update-state", heard);
    return () => { ipcRenderer.removeListener("pastir:update-state", heard); };
  },
  /** checks now, and downloads what it finds: what follows comes through onState */
  check: (): Promise<void> => ipcRenderer.invoke("pastir:update-check"),
  /** Get beta updates: "beta" or "stable", then a check on that channel; the state's channel follows */
  setChannel: (channel: string): Promise<void> => ipcRenderer.invoke("pastir:update-channel", channel),
});

// only the app's own connection screen gets the bridge, never a page the server serves
const isConnectionScreen = location.protocol === "file:";
if (isConnectionScreen) {
  contextBridge.exposeInMainWorld("pastirDesktop", {
    status: () => ipcRenderer.invoke("pastir:status"),
    onStatus: (listener: (status: unknown) => void) => {
      ipcRenderer.on("pastir:status", (_event, status: unknown) => listener(status));
    },
    retry: () => ipcRenderer.send("pastir:retry"),
    showLogs: () => ipcRenderer.send("pastir:logs"),
  });
} else {
  // the pane an pastir:// link names (main.ts openLink, openLink.ts), as a query of the deep link's
  // names: main tells only its own server's page, as soon as it has loaded, so the one link that
  // came before the page listens is held for it (openLink.ts linkHold)
  const links = linkHold();
  ipcRenderer.on("pastir:open-link", (_event, query: unknown) => links.receive(query));
  contextBridge.exposeInMainWorld("pastirLink", {
    onOpen: (listener: (query: string) => void): void => links.onOpen(listener),
  });
  // Settings → Browser for links (src/lib/externalLink.ts): a page names a browser main found by its id, never a program
  contextBridge.exposeInMainWorld("pastirBrowsers", {
    list: (): Promise<unknown> => ipcRenderer.invoke("pastir:browsers"),
    choose: (id: string | null): Promise<void> => ipcRenderer.invoke("pastir:browser-choose", id),
    open: (url: string): void => ipcRenderer.send("pastir:browser-open", url),
    canForward: (): boolean => ipcRenderer.sendSync("pastir:browser-can-forward") === true,
    openForwarded: (url: string): Promise<boolean> => ipcRenderer.invoke("pastir:browser-open-forwarded", url),
  });
  // Settings → About → Terminal command (main.ts, terminalCommand.ts): where the `pastir` command is, and adding it
  contextBridge.exposeInMainWorld("pastirCommand", {
    state: (): Promise<unknown> => ipcRenderer.invoke("pastir:command"),
    install: (): Promise<unknown> => ipcRenderer.invoke("pastir:command-install"),
  });
  // the built-in browser's tabs (main.ts, browserTabs.ts): main answers only its own server's page, and
  // null while the setting is off. The page keeps the place a tab is drawn in and steers its own tabs
  contextBridge.exposeInMainWorld("pastirBrowser", {
    // whether an agent can be given the built-in browser: not on Windows yet
    agentTools: process.platform !== "win32",
    current: (): Promise<unknown> => ipcRenderer.invoke("pastir:tabs"),
    onChange: (listener: (browser: unknown) => void): (() => void) => {
      const heard = (_event: unknown, browser: unknown) => listener(browser);
      ipcRenderer.on("pastir:tabs", heard);
      return () => { ipcRenderer.removeListener("pastir:tabs", heard); };
    },
    // whether the page can show a tab now, so main opens a clicked link there only when it will be seen
    showable: (showable: boolean): void => ipcRenderer.send("pastir:tabs-showable", showable),
    // a web link main opened in a tab of the person's own (Settings → Browser for links), for the page to show
    onOpened: (listener: (id: unknown) => void): (() => void) => {
      const heard = (_event: unknown, id: unknown) => listener(id);
      ipcRenderer.on("pastir:tabs-opened", heard);
      return () => { ipcRenderer.removeListener("pastir:tabs-opened", heard); };
    },
    open: (url: string): Promise<number | null> => ipcRenderer.invoke("pastir:tabs-open", url),
    show: (id: number, bounds: { x: number; y: number; width: number; height: number }): void => ipcRenderer.send("pastir:tabs-show", id, bounds),
    hide: (): void => ipcRenderer.send("pastir:tabs-hide"),
    freeze: (id: number): Promise<string | null> => ipcRenderer.invoke("pastir:tabs-freeze", id),
    // the panes whose agents were given it and hold it now, each with its agent
    agentPanes: (): Promise<unknown> => ipcRenderer.invoke("pastir:tabs-agent-panes"),
    thumbnail: (id: number): Promise<string | null> => ipcRenderer.invoke("pastir:tabs-thumbnail", id),
    reveal: (id: string): void => ipcRenderer.send("pastir:tabs-reveal", id),
    close: (id: number): void => ipcRenderer.send("pastir:tabs-close", id),
    navigate: (id: number, url: string): Promise<boolean> => ipcRenderer.invoke("pastir:tabs-navigate", id, url),
    go: (id: number, step: "back" | "forward" | "reload" | "stop"): void => ipcRenderer.send("pastir:tabs-go", id, step),
    hold: (id: number, held: boolean): void => ipcRenderer.send("pastir:tabs-hold", id, held),
    pick: (id: number): Promise<unknown> => ipcRenderer.invoke("pastir:tabs-pick", id),
    cancelPick: (id?: number): void => ipcRenderer.send("pastir:tabs-pick-cancel", id),
  });
  // the server's pages sign in to the account through the system browser (src/accountSignIn.ts);
  // main answers only its own server's pages, and only while an account service is named
  const named = ipcRenderer.sendSync("pastir:account-service") as { service?: unknown; providers?: unknown } | null;
  if (typeof named?.service === "string") {
    contextBridge.exposeInMainWorld("pastirAccount", {
      service: named.service,
      providers: Array.isArray(named.providers) ? named.providers.filter((name): name is string => typeof name === "string") : [],
      start: (): Promise<string> => ipcRenderer.invoke("pastir:account-start"),
      open: (url: string): Promise<string> => ipcRenderer.invoke("pastir:account-open", url),
    });
  }
}
