import { test } from "node:test";
import assert from "node:assert/strict";
import { UndoStack, undoAction } from "../src/undo";

test("a deleted note comes back on undo, unless a new one has its name", () => {
  const e = { path: "L/Bills/Phone.md", before: "---\namount: 10\n---\n", after: null, label: "delete Phone" };
  assert.deepEqual(undoAction(e, null), { kind: "restore", text: e.before });
  assert.equal(undoAction(e, "---\nother\n---\n").kind, "skip");
});
test("made and deleted in one step leaves nothing to undo", () => {
  const s = new UndoStack();
  s.record({ path: "L/Goals/G.md", before: null, after: null, label: "x" }, 0);
  assert.equal(s.size, 0);
});
test("an edit then a delete within a moment is one step that brings back the first text", () => {
  const s = new UndoStack();
  s.record({ path: "L/Accounts/A.md", before: "one", after: "two", label: "edit A" }, 0);
  s.record({ path: "L/Accounts/A.md", before: "two", after: null, label: "delete A" }, 500);
  const step = s.pop()!;
  assert.equal(step.entries.length, 1);
  assert.deepEqual(undoAction(step.entries[0], null), { kind: "restore", text: "one" });
});
