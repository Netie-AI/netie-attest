// Canonical record + SHA-256 digest.
//
// The digest is what goes on-chain. The same document fields must always give
// the same digest, so the record is normalised (trimmed, upper-cased codes,
// integer minor units) and serialised with sorted keys and no whitespace.
import crypto from "node:crypto";

export const SCHEMA = "netie.attest.invoice.v1";

function s(v) {
  if (v == null) return null;
  const t = String(v).normalize("NFC").replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
}

function int(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** Build the canonical record from (possibly user-corrected) fields. */
export function canonicalRecord(fields, items = []) {
  const f = (k) => (fields[k] && typeof fields[k] === "object" && "value" in fields[k] ? fields[k].value : fields[k]);
  return {
    schema: SCHEMA,
    supplier: s(f("supplier")),
    buyer: s(f("buyer")),
    invoice_no: s(f("invoice_no")),
    invoice_date: s(f("invoice_date")),
    due_date: s(f("due_date")),
    currency: s(f("currency"))?.toUpperCase() ?? null,
    subtotal_minor: int(f("subtotal_minor")),
    tax_minor: int(f("tax_minor")),
    total_minor: int(f("total_minor")),
    line_items: (items || []).map((it) => ({
      description: s(it.description),
      quantity: Number(it.quantity),
      unit_price_minor: int(it.unit_price_minor),
      amount_minor: int(it.amount_minor),
    })),
  };
}

/** Deterministic JSON: object keys sorted recursively, no whitespace. */
export function stableStringify(value) {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

export function digestHex(record) {
  return crypto.createHash("sha256").update(stableStringify(record), "utf8").digest("hex");
}

export function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}
