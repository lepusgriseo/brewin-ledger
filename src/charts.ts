// One chart: a line of money over months, with the axis, the figure under the pointer, and a zero
// line when it goes below. Drawn at the pane's own width, so nothing is stretched.

import { Box, axisTicks, innerBox, linePath, mapPoints, scaleLinear, yDomainFor } from "./chartGeometry";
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
