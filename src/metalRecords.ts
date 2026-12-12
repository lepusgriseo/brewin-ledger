// Lot and sale notes for precious metals: their properties to records and back. Each note makes sense
// on its own, read without the plugin: a sale names its lot by id (which never changes) and by a link
// to the lot's note (for reading). Pure.

import { isISO } from "./dates";
import { asNumber, toPence } from "./money";
import { FM, plain } from "./records";
import { Disposal, FORMS, Form, Lot, METALS, Metal, UNITS, WeightUnit, checkLot } from "./metals";

export const LOT_TYPE = "ledger-metal-lot";
export const SALE_TYPE = "ledger-metal-sale";

const iso = (v: unknown): string => {
  const s = typeof v === "string" ? v.trim().slice(0, 10) : "";
  return isISO(s) ? s : "";
};
const text = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v).trim() : "");
/** A number as written; NaN when it's missing or isn't one, so checking can say so rather than guess. */
const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.trim()) : NaN);
const yes = (v: unknown): boolean => v === true || /^(true|yes)$/i.test(text(v));
const pence = (v: unknown): number => toPence(v) ?? NaN;
const names = (v: unknown): string[] => (Array.isArray(v) ? (v as unknown[]) : v ? [v] : []).map((x) => plain(x)).filter(Boolean);

// Lots

export function lotFrom(path: string, fm: FM): { lot: Lot | null; why: string | null } {
  const metal = text(fm.metal).toLowerCase() as Metal;
  const form = text(fm.form).toLowerCase() as Form;
  const unit = text(fm["weight unit"]).toLowerCase() as WeightUnit;
  const year = text(fm.year);
  const lot: Lot = {
    path,
    id: text(fm.id),
    date: iso(fm.date),
    metal,
    form,
    product: text(fm.product),
    year: year ? num(year) : null,
    quantity: num(fm.quantity),
    grossWeight: num(fm.weight),
    weightUnit: unit,
    fineness: num(fm.fineness),
    pricePaidTotal: pence(fm.paid),
    currency: text(fm.currency).toUpperCase() || "GBP",
    vatPaid: fm.vat === null || fm.vat === undefined || fm.vat === "" ? 0 : pence(fm.vat),
    spotAtPurchase: fm["spot at purchase"] === null || fm["spot at purchase"] === undefined || fm["spot at purchase"] === "" ? null : pence(fm["spot at purchase"]),
    dealer: text(fm.dealer),
    orderRef: text(fm["order ref"]),
    serial: text(fm.serial),
    storage: text(fm.storage),
    cgtExempt: yes(fm["cgt exempt"]),
    cgtGuessed: yes(fm["cgt guessed"]),
    notes: text(fm.notes),
    invoices: names(fm.invoices),
    payment: text(fm.payment) || null,
  };
  if (!lot.id) return { lot: null, why: "a lot needs its id" };
  // Not read is better than read wrong: a lot that doesn't add up is reported, and left out of every sum.
  const p = checkLot(lot, "9999-12-31");
  const first = Object.entries(p)[0];
  return first ? { lot: null, why: `this lot can't be read: ${first[0]}: ${first[1]}` } : { lot, why: null };
}

export const lotFm = (l: Omit<Lot, "path">): FM => ({
  type: LOT_TYPE,
  id: l.id,
  date: l.date,
  metal: l.metal,
  form: l.form,
  product: l.product,
  year: l.year,
  quantity: l.quantity,
  weight: l.grossWeight,
  "weight unit": l.weightUnit,
  fineness: l.fineness,
  paid: asNumber(l.pricePaidTotal),
  currency: l.currency,
  vat: asNumber(l.vatPaid),
  "spot at purchase": l.spotAtPurchase === null ? null : asNumber(l.spotAtPurchase),
  dealer: l.dealer || null,
  "order ref": l.orderRef || null,
  serial: l.serial || null,
  storage: l.storage || null,
  "cgt exempt": l.cgtExempt,
  // Null rather than left out, so confirming a guess clears it from a note that had it.
  "cgt guessed": l.cgtGuessed ? true : null,
  notes: l.notes || null,
  invoices: l.invoices.length ? l.invoices.map((n) => `[[${n}]]`) : null,
  payment: l.payment,
});

/** What a lot's invoice files are named after: "2023-06-26 Gold Britannia 1oz invoice 1600.00.pdf". A long name is cut first, so "invoice" stays. */
export const invoiceNamed = (l: Pick<Lot, "date" | "product" | "pricePaidTotal">): { date: string; what: string; amount: number } => ({ date: l.date, what: `${Array.from(l.product).slice(0, 50).join("").trim()} invoice`, amount: l.pricePaidTotal });

/** A lot's note name: the date and product, which is how it's found by eye. */
export const lotName = (l: Pick<Lot, "date" | "product">): string => `${l.date} ${l.product}`;

// Sales: one note per lot a sale draws from

export function disposalFrom(path: string, fm: FM): { disposal: Disposal | null; why: string | null } {
  const d: Disposal = {
    path,
    id: text(fm.id),
    sale: text(fm.sale) || text(fm.id),
    date: iso(fm.date),
    lotId: text(fm["lot id"]),
    quantity: num(fm.quantity),
    proceedsTotal: pence(fm.received),
    fees: fm.fees === null || fm.fees === undefined || fm.fees === "" ? 0 : pence(fm.fees),
    buyer: text(fm.buyer),
    notes: text(fm.notes),
    payment: text(fm.payment) || null,
  };
  if (!d.id || !d.lotId) return { disposal: null, why: "a sale needs its id and the id of the lot it's from" };
  if (!d.date) return { disposal: null, why: "a sale needs its date" };
  if (!Number.isInteger(d.quantity) || d.quantity < 1) return { disposal: null, why: "a sale needs how many were sold, 1 or more" };
  if (!Number.isInteger(d.proceedsTotal) || d.proceedsTotal < 0) return { disposal: null, why: "a sale needs what was received" };
  if (!Number.isInteger(d.fees) || d.fees < 0) return { disposal: null, why: "a sale's fees must be 0 or more" };
  return { disposal: d, why: null };
}

/** `lotNote`: the name of the lot's note, for the link a reader follows. */
export const disposalFm = (d: Omit<Disposal, "path">, lotNote: string): FM => ({
  type: SALE_TYPE,
  id: d.id,
  sale: d.sale,
  date: d.date,
  "lot id": d.lotId,
  lot: `[[${lotNote}]]`,
  quantity: d.quantity,
  received: asNumber(d.proceedsTotal),
  fees: asNumber(d.fees),
  buyer: d.buyer || null,
  notes: d.notes || null,
  payment: d.payment,
});

export const disposalName = (d: Pick<Disposal, "date" | "quantity">, lot: Pick<Lot, "date" | "product">): string => `${d.date} sold ${d.quantity} ${lot.product} from ${lot.date}`;

export const isMetal = (v: string): v is Metal => (METALS as readonly string[]).includes(v);
export const isForm = (v: string): v is Form => (FORMS as readonly string[]).includes(v);
export const isUnit = (v: string): v is WeightUnit => (UNITS as readonly string[]).includes(v);
