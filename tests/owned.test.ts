import { test } from "node:test";
import assert from "node:assert/strict";
import { inventoryItems, ownedValue } from "../src/owned";

test("owned: what was paid, sold and gone left out; read from Inventory's store safely", () => {
  const items = [
    { quantity: 2, price: 12.5, soldDate: null, soldPrice: null, active: null },
    { quantity: 1, price: null, soldDate: null, soldPrice: null, active: true },
    { quantity: 1, price: 300, soldDate: "2026-01-01", soldPrice: 100, active: null },
    { quantity: 1, price: 50, soldDate: null, soldPrice: null, active: false },
  ];
  assert.deepEqual(ownedValue(items), { items: 2, paid: 2500, unpriced: 1 });
  assert.equal(inventoryItems({ plugins: {} }), null);
  assert.equal(inventoryItems(undefined), null);
  assert.deepEqual(inventoryItems({ plugins: { "brewin-inventory": { store: { items: () => [{ quantity: 1, price: 9.99, extra: "x" }, null] } } } }), [{ quantity: 1, price: 9.99, soldDate: null, soldPrice: null, active: null }]);
});
