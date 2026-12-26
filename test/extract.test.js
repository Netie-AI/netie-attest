import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { extractInvoice, toMinor, minorToDecimal } from "../src/extract.js";
import { canonicalRecord, digestHex, stableStringify } from "../src/canonical.js";

const samples = path.resolve("samples");
const read = (f) => fs.readFileSync(path.join(samples, f), "utf8");

test("money parsing", () => {
  assert.equal(toMinor("3,257.28"), 325728);
  assert.equal(toMinor("RM 1,128.60"), 112860);
  assert.equal(toMinor("0.00"), 0);
  assert.equal(toMinor("abc"), null);
  assert.equal(minorToDecimal(5), "0.05");
});

test("English Malaysian tax invoice", () => {
  const r = extractInvoice(read("invoice_my_en.txt"));
  const v = (k) => r.fields[k].value;
  assert.equal(v("supplier"), "PENANG PRECISION SUPPLIES SDN. BHD.");
  assert.equal(v("buyer"), "NETIE TRADING SDN. BHD.");
  assert.equal(v("invoice_no"), "INV-2026-0042");
  assert.equal(v("invoice_date"), "2026-12-18");
  assert.equal(v("due_date"), "2027-01-17");
  assert.equal(v("currency"), "MYR");
  assert.equal(v("subtotal_minor"), 301600);
  assert.equal(v("tax_minor"), 24128);
  assert.equal(v("total_minor"), 325728);
  assert.equal(r.line_items.length, 3);
  assert.ok(r.checks.every((c) => c.ok), JSON.stringify(r.checks));
});

test("Malay invoice (Bahasa Melayu labels)", () => {
  const r = extractInvoice(read("invois_my_bm.txt"));
  const v = (k) => r.fields[k].value;
  assert.equal(v("invoice_no"), "IM-1187");
  assert.equal(v("invoice_date"), "2026-12-20");
  assert.equal(v("buyer"), "SYARIKAT NETIE ENTERPRISE");
  assert.equal(v("total_minor"), 112860);
  assert.equal(r.line_items.length, 2);
  assert.ok(r.checks.every((c) => c.ok));
});

test("USD services invoice", () => {
  const r = extractInvoice(read("invoice_services_usd.txt"));
  assert.equal(r.fields.currency.value, "USD");
  assert.equal(r.fields.total_minor.value, 215000);
  assert.ok(r.checks.every((c) => c.ok));
});

test("arithmetic check fails when a total is wrong", () => {
  const bad = read("invoice_my_en.txt").replace("3,257.28", "3,527.28");
  const r = extractInvoice(bad);
  const total = r.checks.find((c) => c.id === "total_math");
  assert.equal(total.ok, false);
});

test("canonical digest is stable across key order and whitespace", () => {
  const r = extractInvoice(read("invoice_my_en.txt"));
  const rec = canonicalRecord(r.fields, r.line_items);
  const shuffled = Object.fromEntries(Object.entries(rec).reverse());
  assert.equal(stableStringify(rec), stableStringify(shuffled));
  const spaced = extractInvoice(read("invoice_my_en.txt").replace("PENANG PRECISION SUPPLIES", "PENANG  PRECISION   SUPPLIES"));
  assert.equal(digestHex(canonicalRecord(spaced.fields, spaced.line_items)), digestHex(rec));
});

test("changing the total changes the digest", () => {
  const r = extractInvoice(read("invoice_my_en.txt"));
  const rec = canonicalRecord(r.fields, r.line_items);
  const tampered = { ...rec, total_minor: rec.total_minor + 600000 };
  assert.notEqual(digestHex(tampered), digestHex(rec));
});

test("plain field values and extracted field objects hash the same", () => {
  const r = extractInvoice(read("invoice_my_en.txt"));
  const rec = canonicalRecord(r.fields, r.line_items);
  assert.equal(digestHex(canonicalRecord(rec, rec.line_items)), digestHex(rec));
});
