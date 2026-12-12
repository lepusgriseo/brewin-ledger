// When an unlocked Ledger locks itself, and covering it while Obsidian isn't in front. The time is read
// off the clock rather than counted, so a phone or laptop that has been asleep still locks on waking.

import { Platform } from "obsidian";
import type BrewinLedgerPlugin from "./main";

const COVERED = "brewin-ledger-covered";
const OURS = ".brewin-ledger, .brewin-ledger-window";

export class LockWatch {
  private last = Date.now();
  private docs = new Set<Document>();

  constructor(private plugin: BrewinLedgerPlugin) {}

  start(): void {
    const { plugin } = this;
    this.listen(activeDocument);
    plugin.registerEvent(plugin.app.workspace.on("window-open", (_, win) => this.listen(win.document)));
    plugin.registerEvent(plugin.app.workspace.on("window-close", (_, win) => void this.docs.delete(win.document)));
    plugin.registerInterval(window.setInterval(() => this.check(), 10000));
    plugin.register(() => this.docs.forEach((d) => d.body.removeClass(COVERED)));
  }
  /** The Ledger has just been used. */
  touch(): void {
    this.last = Date.now();
  }
  private check(): void {
    if (this.plugin.store.mode === "open" && Date.now() - this.last >= this.plugin.settings.lockAfter * 60000) this.plugin.lock();
  }

  private listen(doc: Document): void {
    if (this.docs.has(doc)) return;
    this.docs.add(doc);
    const { plugin } = this;
    const used = (e: Event) => {
      // Before anything else: time may have run out while the screen was off.
      this.check();
      this.cover();
      // By shape rather than instanceof: the target may come from another window.
      const t = e.target as Partial<Element> | null;
      if (typeof t?.closest === "function" && t.closest(OURS)) this.touch();
    };
    for (const type of ["pointerdown", "keydown", "wheel", "touchmove"] as const) plugin.registerDomEvent(doc, type, used, { capture: true, passive: true });
    const look = () => {
      this.check();
      this.cover();
    };
    plugin.registerDomEvent(doc, "visibilitychange", look);
    const win = doc.defaultView;
    if (win && !Platform.isMobile) {
      plugin.registerDomEvent(win, "focus", look);
      // A moment later, when it's known whether another of Obsidian's windows has taken the focus.
      plugin.registerDomEvent(win, "blur", () => void window.setTimeout(look, 50));
    }
  }
  private cover(): void {
    const docs = [...this.docs];
    const away = docs.every((d) => d.hidden) || (!Platform.isMobile && !docs.some((d) => d.hasFocus()));
    const on = away && this.plugin.store.mode === "open";
    for (const d of docs) d.body.toggleClass(COVERED, on);
  }
}
