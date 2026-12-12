import { test } from "node:test";
import assert from "node:assert/strict";
import { yearReport, yearSpan } from "../src/year";
import { CATS, IX, row } from "./helpers";

test("year: calendar and tax spans, months, averages, the year before", () => {
  assert.deepEqual(yearSpan("tax", "2026-12-11").months.slice(0, 2), ["2026-04", "2026-05"]);
  assert.equal(yearSpan("tax", "2026-12-11").label, "Tax year 2026/27");
  assert.equal(yearSpan("calendar", "2026-12-11").months[11], "2026-12");
  const rows = [
    row("2026-01-10", -10000), row("2026-02-10", -20000), row("2026-02-12", 300000, { category: "Pay" }),
    // Last year counts over the same months only: June is left out.
    row("2025-01-10", -5000), row("2025-06-10", -99999),
  ];
  const r = yearReport(yearSpan("calendar", "2026-02-20"), "2026-02-20", "mine", rows, IX, () => CATS);
  // Logging began in February: the average is over February alone.
  const late = yearReport(yearSpan("calendar", "2026-02-20"), "2026-02-20", "mine", rows.filter((x) => x.date >= "2026-02-01"), IX, () => CATS);
  assert.equal(late.categories.find((c) => c.name === "Food")!.average, 20000);
  assert.equal(r.gone, 2);
  const food = r.categories.find((c) => c.name === "Food")!;
  assert.deepEqual([food.total, food.average, food.lastYear, food.byMonth.slice(0, 3)], [30000, 15000, 5000, [10000, 20000, 0]]);
  assert.deepEqual(r.totals, { income: 300000, spent: 30000, kept: 270000 });
  assert.deepEqual(r.lastYear, { income: 0, spent: 5000, kept: -5000 });
});
