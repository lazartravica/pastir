import type { SplitPaneDirection } from "../../shared/protocol.ts";
import type { ZoomMode } from "./layoutMap.ts";
import type { Machine } from "../../shared/machines.ts";
import type { TelemetryAction, TelemetryActionSource, TelemetryViewSource } from "../../shared/telemetry.ts";
import type { HeldModifiers } from "./recentSwitcher.ts";

/** `sessions`: the palette as a session picker — panes only, the recent ones first, and rows that make a workspace or worktree of a name no session has */
export type PaletteMode = "all" | "sessions";
/** what the New workspace dialog opens with, from a name typed into the palette */
export interface NewSessionPrefill { name?: string | null; cwd?: string | null }
/** what the worktree dialog opens with: a branch (and the branch it starts from) typed into the palette */
export interface WorktreeOptions { branch?: string; base?: string }

/** `machine_id`: the PC saved here at that address, which the add reaches again rather than saving a second one */
export interface AddPcPreset { destination: string; name?: string; machine_id?: string }

export type PaneView = "chat" | "terminal";

export interface PaneControls {
  focusInput: () => void;
  scrollPage: (direction: -1 | 1) => void;
}

export interface AppActions {
  selectPane: (paneId: string) => void;
  selectAdjacentPane: (direction: -1 | 1) => void;
  selectAdjacentTab: (direction: -1 | 1) => void;
  selectTabNumber: (number: number) => void;
  selectAdjacentWorkspace: (direction: -1 | 1) => void;
  setView: (view: PaneView, source: TelemetryViewSource | null) => void;
  toggleView: (source: TelemetryViewSource) => void;
  counted?: (action: TelemetryAction, source: TelemetryActionSource) => void;
  focusInput: () => void;
  scrollPage: (direction: -1 | 1) => void;
  openNewSession: (prefill?: NewSessionPrefill) => void;
  openNewTab: (target?: { machineId: string; workspaceId: string }) => void;
  renameTab: () => void;
  openTerminalTab: (target?: { machineId: string; workspaceId: string }) => Promise<void>;
  /** Pastir: a shell at the home folder on a PC, from its sidebar header or menu: no dialog, the pane selected as it lands */
  openHomeShell?: (machineId: string) => Promise<void>;
  moveTabToWorkspace: (target: { machineId: string; tabId: string; workspaceId: string; notice?: boolean }) => Promise<void>;
  openSessionHistory: (target?: { machineId: string; workspaceId: string; agent?: string | null; scope?: "pane" | "workspace"; paneId?: string }) => void;
  openWorktree?: (mode: "create" | "open", options?: WorktreeOptions) => void;
  openPalette: (query?: string, mode?: PaletteMode) => void;
  /**
   * The recent sessions switcher's shortcut (lib/recentSwitcher.ts): the first press opens the walk over the sessions
   * this device went to, every press after moves it, and the modifier's keyup lands; `held` says what the press held
   */
  switchRecent: (direction: -1 | 1, held?: HeldModifiers) => void;
  agentStarted: (machineId: string, paneId: string) => void;
  openFind: () => void;
  openSettings: () => void;
  openAddPc: (preset?: AddPcPreset) => void;
  /** a PC's setup (`update`: its bridge's update), or a paired PC selected */
  connectPc: (machine: Machine, update?: boolean) => void;
  toggleSidebar: () => void;
  openSidebarFilter: () => void;
  /** the keyboard into the sidebar tree (lib/treeNav.ts): opens the sidebar when it is away, the cursor on the session shown */
  focusTree: () => void;
  /**
   * Sort workspaces by name: herdr's own workspace order on the PC rewritten once, A to Z with the pinned ones first
   * (lib/workspaceOrder.ts nameSortedOrder), so herdr's sidebar shows it too. null on a watching device; the caller
   * offers it only where the PC's layout lets Pastir arrange workspaces (LayoutOffer `arrange`)
   */
  sortWorkspacesByName: ((machineId: string) => void) | null;
  toggleTheme: () => void;
  /** Sign out of token/device authentication; null for automatic local/Tailscale access. */
  lock: (() => Promise<void>) | null;
  enableNotifications: (() => void) | null;
  refresh: () => void;
  openFiles: (() => void) | null;
  reopenPanel?: (() => void) | null;
  openLocalPage: ((url: string) => void) | null;
  searchConversation: (() => void) | null;
  /**
   * herdr's split beside the selected pane (its prefix+v and prefix+-), null without a pane. The
   * selection stays on this pane, as herdr's --no-focus keeps its focus, unless `focus` asks for
   * the new pane: then herdr focuses it and the app opens it.
   */
  splitPane: ((direction: SplitPaneDirection, focus?: boolean) => void) | null;
  zoomPane: ((mode: ZoomMode) => void) | null;
  toggleZoom: (() => void) | null;
  /**
   * The Close pane shortcut and palette row: the selected pane's own menu's Close (PaneCanvas), with
   * its confirmation for a busy pane or a workspace's last one, and nothing for a locked pane. null
   * without a pane and on a watching device
   */
  closePane: (() => void) | null;
  /**
   * The Close tab shortcut and palette row: the open tab's own Close, as its row's menu has it (TabStrip), or the
   * pane's menu where the tab has no row (PaneCanvas), with the same confirmation, and nothing for a tab holding a
   * locked pane. null without a pane and on a watching device
   */
  closeTab: (() => void) | null;
  /**
   * A sidebar agent row's Rename tab and Close tab: they select the row's pane, then ask its tab row (or the pane's
   * menu where the tab has no row) as the palette's Rename tab and Close tab do, with the same inline rename,
   * confirmation and lock check. null where that cannot be asked: a watching device or during the setup guide
   */
  renameTabOf: ((target: { machineId: string; paneId: string }) => void) | null;
  closeTabOf: ((target: { machineId: string; paneId: string }) => void) | null;
  /** Pastir: a sidebar session row's Close pane: the one pane, not its tab, closed outright; null where closing cannot be asked */
  closePaneOf?: ((target: { machineId: string; paneId: string }) => void) | null;
  /** Pastir: the sessions marked in the sidebar (lib/sessionMarks.ts) closed together: whole tabs as tabs, the rest as panes, no question asked */
  closeSessionsOf?: ((target: { machineId: string; tabIds: readonly string[]; paneIds: readonly string[] }) => void) | null;
}
