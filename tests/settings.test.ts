import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, cleanSettings } from "../src/settingsData";

test("settings: feature switches default on (What you own off), and junk is ignored", () => {
  const s = cleanSettings({ goalsOn: false, paceOn: "no", payslipsOn: false });
  assert.equal(s.goalsOn, false);
  assert.equal(s.paceOn, true);
  assert.equal(s.payslipsOn, false);
  assert.equal(s.receiptsOn, true);
  assert.equal(cleanSettings({}).inventoryLine, false);
  assert.deepEqual(cleanSettings(undefined), DEFAULT_SETTINGS);
});
