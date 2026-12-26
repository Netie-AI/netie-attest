// Invoice field extraction.
//
// Deterministic, rule-based parser for text invoices in English and Malay.
// It is intentionally simple and explainable: every field carries the source
// line it came from and a confidence, and the user can correct any field
// before the record is hashed and attested. An LLM extractor can be dropped in
// behind the same output shape (see README "Extraction").

const MONTHS = {};

function clean(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

/** Parse "3,257.28", "3257.28", "1.128,60" (not supported), "RM 3,257.28" into minor units. */
export function toMinor(raw) {
  if (raw == null) return null;
  let s = String(raw).replace(/[^0-9.,-]/g, "");
  if (!s) return null;
  // Treat comma as thousands separator when followed by exactly 3 digits.
  s = s.replace(/,(?=\d{3}(\D|$))/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
}

export function minorToDecimal(m) {
  if (m == null) return null;
  const sign = m < 0 ? "-" : "";
  const a = Math.abs(m);
  return sign + Math.floor(a / 100) + "." + String(a % 100).padStart(2, "0");
}

function normDate(raw) {
  const s = clean(raw);
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return s || null;
}

const LABELS = {
  invoice_no: [
    /(?:invoice|inv)\s*(?:no|number|#)\.?\s*[:#-]?\s*([A-Z0-9][A-Z0-9\/_-]{2,})/i,
    /no\.?\s*invois\s*[:#-]?\s*([A-Z0-9][A-Z0-9\/_-]{2,})/i,
    /invois\s*(?:no)?\.?\s*[:#-]\s*([A-Z0-9][A-Z0-9\/_-]{2,})/i,
  ],
  invoice_date: [
    /(?:invoice\s*date|date\s*of\s*invoice|tarikh\s*invois|^\s*date|^\s*tarikh)\s*[:#-]?\s*([0-9]{1,4}[\/.\-][0-9]{1,2}[\/.\-][0-9]{1,4})/i,
  ],
  due_date: [/(?:due\s*date|tarikh\s*akhir)\s*[:#-]?\s*([0-9]{1,4}[\/.\-][0-9]{1,2}[\/.\-][0-9]{1,4})/i],
  currency: [/(?:currency|mata\s*wang)\s*[:#-]?\s*([A-Z]{3})/i],
};

const AMOUNT_TAIL = /(-?(?:RM|MYR|USD|SGD)?\s*[0-9][0-9,]*(?:\.\d{1,2})?)\s*$/i;

function findLabel(lines, patterns) {
  for (const re of patterns) {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(re);
      if (m) return { value: clean(m[1]), line: i + 1, source: clean(lines[i]) };
    }
  }
  return null;
}

function findAmount(lines, labelRe, excludeRe) {
  // Search bottom-up: totals sit at the bottom of an invoice.
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!labelRe.test(l)) continue;
    if (excludeRe && excludeRe.test(l)) continue;
    const m = l.match(AMOUNT_TAIL);
    if (m) return { value: toMinor(m[1]), line: i + 1, source: clean(l) };
  }
  return null;
}

function detectCurrency(lines, text) {
  const labelled = findLabel(lines, LABELS.currency);
  if (labelled) return { ...labelled, value: labelled.value.toUpperCase(), confidence: 0.95 };
  const codes = ["MYR", "USD", "SGD", "EUR", "GBP", "IDR", "CNY"];
  for (const c of codes) {
    const i = lines.findIndex((l) => new RegExp(`\\b${c}\\b`).test(l));
    if (i >= 0) return { value: c, line: i + 1, source: clean(lines[i]), confidence: 0.8 };
  }
  if (/\bRM\s*\d/.test(text)) {
    const i = lines.findIndex((l) => /\bRM\s*\d/.test(l));
    return { value: "MYR", line: i + 1, source: clean(lines[i]), confidence: 0.75 };
  }
  return { value: null, line: null, source: null, confidence: 0 };
}

function partyAfter(lines, headerRe) {
  for (let i = 0; i < lines.length; i++) {
    if (headerRe.test(lines[i].trim())) {
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trim()) return { value: clean(lines[j]), line: j + 1, source: clean(lines[j]) };
      }
    }
  }
  return null;
}

const ITEM_RE = /^\s*(.+?)\s{2,}(\d+(?:\.\d+)?)\s+([0-9][0-9,]*\.\d{2})\s+([0-9][0-9,]*\.\d{2})\s*$/;
const STOP_RE = /(subtotal|jumlah\s*kecil|\bsst\b|\btax\b|\bcukai\b|total|jumlah\s*besar|amount\s*due)/i;

function lineItems(lines) {
  const items = [];
  let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!inTable && /(description|perkara|item)/i.test(l) && /(qty|quantity|kuantiti)/i.test(l)) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    if (STOP_RE.test(l)) break;
    const m = l.match(ITEM_RE);
    if (m) {
      items.push({
        description: clean(m[1]),
        quantity: Number(m[2]),
        unit_price_minor: toMinor(m[3]),
        amount_minor: toMinor(m[4]),
        line: i + 1,
      });
    }
  }
  return items;
}

function field(hit, confidence) {
  if (!hit || hit.value == null || hit.value === "") return { value: null, confidence: 0, line: null, source: null };
  return { value: hit.value, confidence: hit.confidence ?? confidence, line: hit.line, source: hit.source };
}

/** Extract invoice fields from plain text. */
export function extractInvoice(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const nonEmpty = lines.map((l, i) => [l, i]).filter(([l]) => l.trim());

  const supplierHit = nonEmpty.length ? { value: clean(nonEmpty[0][0]), line: nonEmpty[0][1] + 1, source: clean(nonEmpty[0][0]) } : null;
  const buyerHit = partyAfter(lines, /^(bill\s*to|billed\s*to|kepada|customer|sold\s*to)\s*:?\s*$/i)
    || (() => {
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^\s*(?:bill\s*to|kepada)\s*:\s*(\S.*)$/i);
        if (m) return { value: clean(m[1]), line: i + 1, source: clean(lines[i]) };
      }
      return null;
    })();

  const dateHit = findLabel(lines, LABELS.invoice_date);
  if (dateHit) dateHit.value = normDate(dateHit.value);
  const dueHit = findLabel(lines, LABELS.due_date);
  if (dueHit) dueHit.value = normDate(dueHit.value);

  const total = findAmount(lines, /(total|jumlah\s*besar|amount\s*due|grand\s*total|jumlah\s*perlu\s*dibayar)/i, /(subtotal|sub-total|jumlah\s*kecil)/i);
  const subtotal = findAmount(lines, /(subtotal|sub-total|jumlah\s*kecil)/i);
  const tax = findAmount(lines, /(\bsst\b|\bgst\b|\btax\b|\bcukai\b|\bvat\b)/i, /(sst\s*no|tax\s*invoice|no\.\s*sst|registration)/i);

  const items = lineItems(lines);
  const fields = {
    supplier: field(supplierHit, 0.7),
    buyer: field(buyerHit, 0.85),
    invoice_no: field(findLabel(lines, LABELS.invoice_no), 0.95),
    invoice_date: field(dateHit, 0.9),
    due_date: field(dueHit, 0.9),
    currency: detectCurrency(lines, text),
    subtotal_minor: field(subtotal, 0.9),
    tax_minor: field(tax, 0.85),
    total_minor: field(total, 0.92),
  };

  const checks = runChecks(fields, items);
  return { fields, line_items: items, checks, text_lines: lines.length };
}

/** Arithmetic checks an auditor would do by hand. */
export function runChecks(fields, items) {
  const checks = [];
  const v = (k) => fields[k]?.value ?? null;
  const sub = v("subtotal_minor"), tax = v("tax_minor"), total = v("total_minor");

  if (items.length) {
    const sum = items.reduce((a, it) => a + (it.amount_minor || 0), 0);
    const lineMath = items.every((it) => Math.abs(Math.round(it.quantity * it.unit_price_minor) - it.amount_minor) <= 1);
    checks.push({ id: "line_math", label: "Each line: qty × unit price = amount", ok: lineMath });
    if (sub != null) checks.push({ id: "items_sum", label: "Line amounts add up to the subtotal", ok: sum === sub, detail: `${minorToDecimal(sum)} vs ${minorToDecimal(sub)}` });
  }
  if (sub != null && total != null) {
    const expect = sub + (tax || 0);
    checks.push({ id: "total_math", label: "Subtotal + tax = total", ok: expect === total, detail: `${minorToDecimal(expect)} vs ${minorToDecimal(total)}` });
  }
  for (const k of ["invoice_no", "supplier", "currency", "total_minor"]) {
    checks.push({ id: "has_" + k, label: `Required field present: ${k.replace("_minor", "")}`, ok: v(k) != null });
  }
  return checks;
}
