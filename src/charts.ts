// One chart: a line of money over months, with the axis, the figure under the pointer, and a zero
// line when it goes below. Drawn at the pane's own width, so nothing is stretched.

import { Box, axisTicks, dayNumber, innerBox, linePath, mapPoints, scaleLinear, stepPath, yDomainFor } from "./chartGeometry";
import { C } from "./ui";

export interface Point {
  label: string;
  /** Pence. */
  value: number;
}

const NS = "http://www.w3.org/2000/svg";
let drawn = 0;
function el(parent: Element, name: string, attrs: Record<string, string | number>, cls?: string): SVGElement {
  const n = activeDocument.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (cls) n.setAttribute("class", cls);
  parent.appendChild(n);
  return n;
}

/** How many even steps split the axis into round numbers (500, 1,000, 2,500…). */
function roundSteps([lo, hi]: [number, number]): number {
  for (const n of [4, 3, 5, 6, 2]) {
    const step = (hi - lo) / n;
    const lead = step / Math.pow(10, Math.floor(Math.log10(step)));
    if ([1, 2, 2.5, 5, 10].some((x) => Math.abs(lead - x) < 1e-6)) return n;
  }
  return 4;
}

export function lineChart(parent: HTMLElement, pts: Point[], title: string, fmt: (p: number) => string, axis: (p: number) => string): void {
  const wrap = parent.createDiv({ cls: C("chart") });
  const head = wrap.createDiv({ cls: C("chart-head") });
  head.createSpan({ text: title });
  const read = head.createSpan({ cls: C("chart-read") });
  if (pts.length < 2) {
    wrap.createDiv({ cls: C("muted"), text: "The line starts once there are two months to join." });
    return;
  }
  const width = Math.max(240, Math.round(wrap.getBoundingClientRect().width) || 640);
  const height = 170;
  const box: Box = { width, height, margin: { top: 10, right: 12, bottom: 24, left: 52 } };
  const ib = innerBox(box);
  const ys = pts.map((p) => p.value);
  // Net worth or a balance: the shape matters, so the axis fits the line rather than starting at zero.
  const dom = yDomainFor(ys, Math.min(...ys) < 0);
  const id = `${C("chart")}-${++drawn}`;
  const svg = el(wrap, "svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-labelledby": id });
  // Not an aria-label: Obsidian shows those as tooltips, and fails on an SVG.
  el(svg, "desc", { id }).textContent = `${title}: ${pts.map((p) => `${p.label} ${fmt(p.value)}`).join(", ")}`;
  const y = scaleLinear(dom, [ib.y1, ib.y0]);
  for (const t of axisTicks(dom, roundSteps(dom))) {
    el(svg, "line", { x1: ib.x0, x2: ib.x1, y1: y(t), y2: y(t) }, C("chart-grid"));
    el(svg, "text", { x: ib.x0 - 6, y: y(t) + 3, "text-anchor": "end" }, C("chart-label")).textContent = axis(t);
  }
  if (dom[0] < 0) el(svg, "line", { x1: ib.x0, x2: ib.x1, y1: y(0), y2: y(0) }, C("chart-zero"));
  const m = mapPoints(pts.map((p, i) => ({ x: i, y: p.value })), box, [0, pts.length - 1], dom);
  el(svg, "path", { d: linePath(m) }, C("chart-line"));
  // As many month names as fit, always with the last.
  const step = Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor(ib.w / 52))));
  pts.forEach((p, i) => {
    if ((pts.length - 1 - i) % step) return;
    el(svg, "text", { x: m[i].x, y: height - 6, "text-anchor": i === pts.length - 1 ? "end" : i === 0 ? "start" : "middle" }, C("chart-label")).textContent = p.label;
  });
  const cross = el(svg, "line", { y1: ib.y0, y2: ib.y1, x1: 0, x2: 0 }, C("chart-cross"));
  const dot = el(svg, "circle", { r: 4.5, cx: 0, cy: 0 }, C("chart-dot"));
  const show = (i: number, pointing: boolean) => {
    dot.setAttribute("cx", String(m[i].x));
    dot.setAttribute("cy", String(m[i].y));
    cross.setAttribute("x1", String(m[i].x));
    cross.setAttribute("x2", String(m[i].x));
    cross.classList.toggle("is-on", pointing);
    read.textContent = `${pts[i].label} · ${fmt(pts[i].value)}`;
  };
  show(pts.length - 1, false);
  svg.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * width;
    show(Math.max(0, Math.min(pts.length - 1, Math.round(((x - ib.x0) / ib.w) * (pts.length - 1)))), true);
  });
  svg.addEventListener("pointerleave", () => show(pts.length - 1, false));
}

/**
 * A total that changes on given days, as steps over real time (a gap of two years looks like two
 * years). `mark`: one more figure at the end, drawn as a ring and named under the chart, such as a
 * value today beside what it cost.
 */
export function stepChart(parent: HTMLElement, pts: { date: string; value: number }[], o: { title: string; line: string; fmt: (p: number) => string; axis: (p: number) => string; dateWords: (iso: string) => string; mark?: { label: string; value: number } }): void {
  const wrap = parent.createDiv({ cls: C("chart") });
  const head = wrap.createDiv({ cls: C("chart-head") });
  head.createSpan({ text: o.title });
  const read = head.createSpan({ cls: C("chart-read") });
  if (pts.length < 2) {
    wrap.createDiv({ cls: C("muted"), text: "The line starts once there are two days to join." });
    return;
  }
  const width = Math.max(240, Math.round(wrap.getBoundingClientRect().width) || 640);
  const height = 170;
  const box: Box = { width, height, margin: { top: 10, right: 14, bottom: 24, left: 52 } };
  const ib = innerBox(box);
  // From zero: this is an amount paid, and the size of each step is the point.
  const dom = yDomainFor([...pts.map((p) => p.value), ...(o.mark ? [o.mark.value] : [])], true);
  const xs: [number, number] = [dayNumber(pts[0].date), dayNumber(pts[pts.length - 1].date)];
  if (xs[0] === xs[1]) xs[0] -= 1;
  const id = `${C("chart")}-${++drawn}`;
  const svg = el(wrap, "svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-labelledby": id });
  el(svg, "desc", { id }).textContent = `${o.title}: ${pts.map((p) => `${o.dateWords(p.date)} ${o.fmt(p.value)}`).join(", ")}${o.mark ? `. ${o.mark.label}: ${o.fmt(o.mark.value)}` : ""}`;
  const y = scaleLinear(dom, [ib.y1, ib.y0]);
  for (const t of axisTicks(dom, roundSteps(dom))) {
    el(svg, "line", { x1: ib.x0, x2: ib.x1, y1: y(t), y2: y(t) }, C("chart-grid"));
    el(svg, "text", { x: ib.x0 - 6, y: y(t) + 3, "text-anchor": "end" }, C("chart-label")).textContent = o.axis(t);
  }
  const m = mapPoints(pts.map((p) => ({ x: dayNumber(p.date), y: p.value })), box, xs, dom);
  el(svg, "path", { d: stepPath(m) }, C("chart-line"));
  // Years along the bottom, as many as fit, between the first day and the last.
  const first = Number(pts[0].date.slice(0, 4));
  const last = Number(pts[pts.length - 1].date.slice(0, 4));
  const years = [];
  for (let yr = first + 1; yr <= last; yr++) years.push(yr);
  const every = Math.max(1, Math.ceil(years.length / Math.max(1, Math.floor(ib.w / 48))));
  const xAt = scaleLinear(xs, [ib.x0, ib.x1]);
  years.forEach((yr, i) => {
    if ((years.length - 1 - i) % every) return;
    const x = xAt(dayNumber(`${yr}-01-01`));
    if (x < ib.x0 + 16 || x > ib.x1 - 16) return;
    el(svg, "line", { x1: x, x2: x, y1: ib.y1, y2: ib.y1 + 4 }, C("chart-grid"));
    el(svg, "text", { x, y: height - 6, "text-anchor": "middle" }, C("chart-label")).textContent = String(yr);
  });
  if (o.mark) {
    const mk = el(svg, "circle", { r: 5, cx: m[m.length - 1].x, cy: y(o.mark.value) }, C("chart-mark"));
    el(mk, "title", {}).textContent = `${o.mark.label}: ${o.fmt(o.mark.value)}`;
  }
  const cross = el(svg, "line", { y1: ib.y0, y2: ib.y1, x1: 0, x2: 0 }, C("chart-cross"));
  const dot = el(svg, "circle", { r: 4.5, cx: 0, cy: 0 }, C("chart-dot"));
  const show = (i: number, pointing: boolean) => {
    dot.setAttribute("cx", String(m[i].x));
    dot.setAttribute("cy", String(m[i].y));
    cross.setAttribute("x1", String(m[i].x));
    cross.setAttribute("x2", String(m[i].x));
    cross.classList.toggle("is-on", pointing);
    read.textContent = `${i === pts.length - 1 ? "Now" : `From ${o.dateWords(pts[i].date)}`} · ${o.fmt(pts[i].value)}`;
  };
  show(pts.length - 1, false);
  // The step in force where the pointer is: the last change on or before it.
  svg.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * width;
    let i = 0;
    while (i + 1 < m.length && m[i + 1].x <= x) i++;
    show(i, true);
  });
  svg.addEventListener("pointerleave", () => show(pts.length - 1, false));
  const key = wrap.createDiv({ cls: C("chart-key") });
  const item = (swatch: string, text: string) => {
    const i = key.createSpan({ cls: C("chart-key-item") });
    i.createSpan({ cls: C(swatch) });
    i.createSpan({ text });
  };
  item("chart-key-line", o.line);
  if (o.mark) item("chart-key-ring", `${o.mark.label} ${o.fmt(o.mark.value)}`);
}

/**
 * Parts of a whole as one horizontal bar, each part in its own colour with a gap between, and under it
 * every part named with its figure and share: the names carry it, so colour is never the only key.
 */
export function stackBar(parent: HTMLElement, parts: { name: string; value: number; share: number; cls: string }[], title: string, fmt: (p: number) => string): void {
  const wrap = parent.createDiv({ cls: C("chart") });
  wrap.createDiv({ cls: C("chart-head") }).createSpan({ text: title });
  const bar = wrap.createDiv({ cls: C("stack") });
  bar.setAttr("role", "img");
  bar.setAttr("aria-label", `${title}: ${parts.map((p) => `${p.name} ${Math.round(p.share * 100)}%`).join(", ")}`);
  const list = wrap.createDiv({ cls: C("stack-key") });
  for (const p of parts) {
    if (p.share <= 0) continue;
    const seg = bar.createDiv({ cls: [C("stack-part"), p.cls] });
    seg.style.flexGrow = String(p.share);
    const row = list.createDiv({ cls: C("stack-row") });
    row.createSpan({ cls: [C("stack-swatch"), p.cls] });
    row.createSpan({ cls: C("grow"), text: p.name });
    row.createSpan({ cls: C("num"), text: `${fmt(p.value)} · ${Math.round(p.share * 100)}%` });
    // Pointing at a part picks out its line below, and the other way round.
    const hot = (on: boolean) => {
      wrap.toggleClass("is-hot", on);
      seg.toggleClass("is-hot", on);
      row.toggleClass("is-hot", on);
    };
    for (const e of [seg, row]) {
      e.addEventListener("pointerenter", () => hot(true));
      e.addEventListener("pointerleave", () => hot(false));
    }
  }
}
