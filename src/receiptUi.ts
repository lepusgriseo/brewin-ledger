// Receipts in the Ledger's windows: picking a photo or PDF, seeing one, and the ones no entry has.

import { App, Notice, Platform, loadPdfJs, setIcon } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { Attach, baseName, extOf, isPdf } from "./receipts";
import type { Entry } from "./table";
import { niceDate, todayISO } from "./dates";
import { C, LedgerModal, button, iconButton } from "./ui";

/** Enough to read small print, and a tenth of what a phone's camera saves. */
const PIXELS = 4e6;
const PDF_LIMIT = 25e6;
/** What Obsidian Sync's Standard plan carries. */
const SYNC_LIMIT = 5e6;

/** A picture as a JPEG of a sensible size. Drawing it afresh also leaves out where and when it was taken. */
async function toJpeg(file: Blob): Promise<ArrayBuffer> {
  const url = URL.createObjectURL(file);
  try {
    const img = createEl("img");
    img.src = url;
    await img.decode();
    const scale = Math.min(1, Math.sqrt(PIXELS / Math.max(1, img.naturalWidth * img.naturalHeight)));
    const canvas = createEl("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
    if (!blob) throw new Error("no picture");
    return await blob.arrayBuffer();
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function toAttach(file: File): Promise<Attach> {
  const start = new TextDecoder("latin1").decode(await file.slice(0, 1024).arrayBuffer());
  if (start.includes("%PDF-")) {
    if (file.size > PDF_LIMIT) throw new Error(`${file.name} is too big. PDFs can be up to 25 MB.`);
    if (file.size > SYNC_LIMIT) new Notice(`${file.name} is over 5 MB. Obsidian Sync's Standard plan leaves files that big out, so it may stay on this device.`, 10000);
    return { ext: "pdf", data: await file.arrayBuffer() };
  }
  try {
    return { ext: "jpg", data: await toJpeg(file) };
  } catch {
    throw new Error(`${file.name} can't be read here. Use a JPEG or PNG picture, or a PDF.`);
  }
}
const pictureUrl = (data: ArrayBuffer): string => URL.createObjectURL(new Blob([data], { type: "image/jpeg" }));

// ── In the add and edit windows ─────────────────────────────────────────────

interface Item {
  /** A saved receipt's file name; null for one just picked. */
  name: string | null;
  ext: string;
  data?: ArrayBuffer;
  url?: string;
  /** Saved, but its file isn't on this device yet. */
  away?: boolean;
}

/** The receipts of the entry in a window: kept here while the window redraws itself, and saved with the entry. */
export class ReceiptBox {
  private items: Item[];
  private list: HTMLElement | null = null;
  private reading: Promise<void> = Promise.resolve();
  private shut = false;

  /** `entry` gives what the window says now, which is what the files will be called after. */
  constructor(private plugin: BrewinLedgerPlugin, private win: HTMLElement, private entry: () => Pick<Entry, "date" | "what" | "amount">, kept: string[] = [], fresh: Attach[] = []) {
    this.items = [...kept.map((name): Item => ({ name, ext: extOf(name) })), ...fresh.map((a): Item => ({ name: null, ...a }))];
    win.addEventListener("paste", (e) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      this.take(files);
    });
    win.addEventListener("dragover", (e) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    });
    win.addEventListener("drop", (e) => {
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      this.take(files);
    });
    for (const type of ["input", "change"]) win.addEventListener(type, () => this.name());
  }
  get kept(): string[] {
    return this.items.flatMap((i) => (i.name ? [i.name] : []));
  }
  get fresh(): Attach[] {
    return this.items.flatMap((i) => (i.name ? [] : [{ ext: i.ext as Attach["ext"], data: i.data! }]));
  }
  get any(): boolean {
    return this.items.length > 0;
  }
  /** Once everything picked has been read. */
  ready = (): Promise<void> => this.reading;
  /** For the next entry. */
  clear(): void {
    this.close();
    this.shut = false;
    this.items = [];
  }
  close(): void {
    this.shut = true;
    for (const i of this.items) if (i.url) URL.revokeObjectURL(i.url);
  }

  draw(parent: HTMLElement): void {
    // Turned off, an entry that already has receipts still shows them.
    if (!this.plugin.settings.receiptsOn && !this.any) return;
    const box = parent.createDiv({ cls: C("receipts") });
    box.createDiv({ cls: C("field-label"), text: "Receipt or invoice (optional)" });
    this.list = box.createDiv({ cls: C("list") });
    const acts = box.createDiv({ cls: C("chips") });
    const picker = (accept: string, camera: boolean) => {
      const i = box.createEl("input", { cls: "is-hidden", attr: { type: "file", accept, ...(camera ? { capture: "environment" } : { multiple: "true" }) } });
      i.addEventListener("change", (e) => {
        e.stopPropagation();
        this.take(Array.from(i.files ?? []));
        i.value = "";
      });
      return i;
    };
    if (Platform.isMobile) {
      const camera = picker("image/*", true);
      button(acts, "Take a photo", { icon: "camera", on: () => camera.click() });
    }
    const files = picker("image/*,application/pdf,.pdf", false);
    button(acts, Platform.isMobile ? "Choose a file" : "Add a picture or PDF", { icon: "paperclip", on: () => files.click() });
    const { store } = this.plugin;
    const loose = () => (store.isOpen ? store.data().loose.filter((n) => !this.kept.includes(n)) : []);
    if (loose().length) {
      const use = button(acts, `Use one with no entry (${loose().length})`, { on: () => new LooseModal(this.plugin.app, this.plugin, loose(), (name) => {
        this.items.push({ name, ext: extOf(name) });
        use.remove();
        this.show();
      }).open() });
    }
    this.show();
  }
  private take(files: File[]): void {
    this.reading = this.reading.then(async () => {
      for (const f of files) {
        try {
          const a = await toAttach(f);
          if (this.shut) return;
          this.items.push({ name: null, ...a });
        } catch (e) {
          new Notice((e as Error).message);
        }
        this.show();
      }
    });
  }
  /** The names the files will have, as the entry is typed. */
  private name(): void {
    const base = baseName(this.entry());
    const seen: Record<string, number> = {};
    Array.from(this.list?.querySelectorAll(`.${C("receipt-name")}`) ?? []).forEach((el, k) => {
      const i = this.items[k];
      const n = (seen[i.ext] = (seen[i.ext] ?? 0) + 1);
      el.setText(`${base}${n > 1 ? ` (${n})` : ""}.${i.ext}`);
    });
  }
  private show(): void {
    const { list } = this;
    if (!list) return;
    list.empty();
    for (const i of this.items) {
      const r = list.createDiv({ cls: [C("row"), C("receipt")] });
      const see = r.createEl("button", { cls: [C("receipt-see")] });
      see.type = "button";
      const thumb = see.createSpan({ cls: C("receipt-thumb") });
      setIcon(thumb, isPdf(`.${i.ext}`) ? "file-text" : "image");
      const words = see.createSpan({ cls: C("grow") });
      words.createDiv({ cls: C("receipt-name") });
      const state = words.createDiv({ cls: C("muted") });
      see.addEventListener("click", () => {
        if (i.data) new ReceiptModal(this.plugin.app, words.querySelector(`.${C("receipt-name")}`)!.textContent ?? "Receipt", i.ext, i.data).open();
        else if (i.away) new Notice("It isn't on this device yet, or it can't be opened.");
      });
      iconButton(r, "x", "Take off this receipt", () => {
        if (i.url) URL.revokeObjectURL(i.url);
        this.items.splice(this.items.indexOf(i), 1);
        this.show();
      });
      const done = () => {
        if (this.shut) return;
        if (i.data && !isPdf(`.${i.ext}`)) {
          i.url ??= pictureUrl(i.data);
          thumb.empty();
          thumb.createEl("img", { attr: { src: i.url, alt: "" } });
        }
        state.setText(i.away ? "Not on this device yet" : i.name ? "" : "Saved with the entry");
      };
      if (i.data || !i.name) done();
      else void this.plugin.store.readReceipt(i.name).catch(() => null).then((data) => {
        i.data = data ?? undefined;
        i.away = !data;
        done();
      });
    }
    this.name();
  }
}

// ── Looking at one ──────────────────────────────────────────────────────────

interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> };
}
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy(): Promise<void>;
}
interface PdfLib {
  getDocument(o: { data: Uint8Array; isEvalSupported: boolean }): { promise: Promise<PdfDoc> };
}
const PAGES = 30;

export class ReceiptModal extends LedgerModal {
  private url = "";
  private pdf: PdfDoc | null = null;
  private shut = false;

  constructor(app: App, private name: string, private ext: string, private data: ArrayBuffer) {
    super(app, name.replace(/\.[a-z]+$/, ""), "receipt-window");
  }
  onOpen(): void {
    const el = this.contentEl;
    const page = el.createDiv({ cls: C("receipt-page") });
    // Fitted to the window, or at its full size to read the small print.
    page.setAttr("role", "button");
    page.setAttr("tabindex", "0");
    const zoom = () => {
      const big = !page.hasClass("is-big");
      page.toggleClass("is-big", big);
      page.setAttr("aria-label", big ? "Fit to the window" : "Show at full size");
    };
    page.setAttr("aria-label", "Show at full size");
    page.addEventListener("click", zoom);
    page.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      zoom();
    });
    if (isPdf(`.${this.ext}`)) void this.drawPdf(page);
    else {
      this.url = pictureUrl(this.data);
      page.createEl("img", { attr: { src: this.url, alt: this.name } });
    }
    const foot = el.createDiv({ cls: C("foot") });
    const share = this.shareable();
    if (share || !Platform.isMobile) button(foot, "Save a copy", { icon: "download", on: () => void this.copy(share) });
    foot.createDiv({ cls: C("grow") });
    button(foot, "Done", { cta: true, cls: C("save"), on: () => this.close() });
  }
  onClose(): void {
    super.onClose();
    this.shut = true;
    if (this.url) URL.revokeObjectURL(this.url);
    void this.pdf?.destroy();
  }
  private async drawPdf(page: HTMLElement): Promise<void> {
    const state = page.createDiv({ cls: C("muted"), text: "Opening…" });
    try {
      const lib = (await loadPdfJs()) as PdfLib;
      // A copy: the reader takes over the bytes it's given.
      const doc = await lib.getDocument({ data: new Uint8Array(this.data.slice(0)), isEvalSupported: false }).promise;
      this.pdf = doc;
      state.remove();
      for (let n = 1; n <= Math.min(doc.numPages, PAGES) && !this.shut; n++) {
        const p = await doc.getPage(n);
        const at = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({ scale: Math.min(3, 1500 / at.width) });
        const canvas = page.createEl("canvas", { attr: { role: "img", "aria-label": `Page ${n} of ${doc.numPages}` } });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await p.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
      }
      if (doc.numPages > PAGES) page.createDiv({ cls: C("muted"), text: `The first ${PAGES} of ${doc.numPages} pages. Save a copy to see the rest.` });
    } catch (e) {
      if (this.shut) return;
      console.error("Brewin Ledger: couldn't show a PDF", e);
      state.setText("This PDF can't be shown here. Save a copy to open it in another app.");
      page.appendChild(state);
    }
  }
  private file = (): File => new File([this.data], this.name, { type: isPdf(`.${this.ext}`) ? "application/pdf" : "image/jpeg" });
  private shareable(): boolean {
    return Platform.isMobile && !!navigator.canShare?.({ files: [this.file()] });
  }
  /** A copy outside the Ledger, under the name that matches the entry: not encrypted. */
  private async copy(share: boolean): Promise<void> {
    if (share) return void (await navigator.share({ files: [this.file()] }).catch(() => undefined));
    const url = URL.createObjectURL(this.file());
    createEl("a", { attr: { href: url, download: this.name } }).click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

// ── The ones no entry has ───────────────────────────────────────────────────

export class LooseModal extends LedgerModal {
  /** With `pick`, one is chosen for the entry being edited. Otherwise each can start an entry of its own. */
  constructor(app: App, private plugin: BrewinLedgerPlugin, private names: string[], private pick?: (name: string) => void) {
    super(app, "Receipts with no entry", "loose-window");
  }
  onOpen(): void {
    const { store } = this.plugin;
    const el = this.contentEl;
    el.empty();
    const list = el.createDiv({ cls: C("list") });
    for (const name of this.names) {
      const time = store.receiptTime(name);
      const label = `${isPdf(name) ? "PDF" : "Picture"}${time ? `, ${niceDate(todayISO(new Date(time)))}` : ""}`;
      const r = list.createDiv({ cls: [C("row"), C("receipt")] });
      r.createDiv({ cls: C("grow"), text: label });
      button(r, "See it", { label: `See ${label}`, on: () => void store.readReceipt(name).catch(() => null).then((data) => {
        if (data) new ReceiptModal(this.app, `${label}.${extOf(name)}`, extOf(name), data).open();
        else new Notice("It can't be opened.");
      }) });
      button(r, this.pick ? "Use" : "Add an entry", { cta: true, on: () => {
        this.close();
        if (this.pick) this.pick(name);
        else this.plugin.quickAdd({ receipts: [name] });
      } });
      let sure = false;
      if (!this.pick) iconButton(r, "trash-2", `Delete ${label}`, () => {
        if (!sure) {
          sure = true;
          return void new Notice("Press it again to delete this receipt.");
        }
        void store.dropLoose(name).then(() => {
          this.names = this.names.filter((n) => n !== name);
          if (this.names.length) this.onOpen();
          else this.close();
        });
      });
    }
  }
}
