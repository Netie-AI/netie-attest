// Netie Attest — local demo server.
// Serves the web app and exposes a small JSON API that talks to Stellar testnet.
import fs from "node:fs";
import path from "node:path";
import express from "express";
import multer from "multer";
import { execFile } from "node:child_process";
import { PDFParse } from "pdf-parse";
import { extractInvoice, runChecks } from "./src/extract.js";
import { canonicalRecord, digestHex, sha256Hex, stableStringify } from "./src/canonical.js";
import * as S from "./src/stellar.js";

const PORT = Number(process.env.PORT || 8787);
const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(S.ROOT, "public")));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const LEDGER_FILE = path.join(S.ROOT, ".data", "ledger.json");
function loadLedger() {
  try {
    return JSON.parse(fs.readFileSync(LEDGER_FILE, "utf8"));
  } catch {
    return [];
  }
}
function saveLedger(rows) {
  fs.mkdirSync(path.dirname(LEDGER_FILE), { recursive: true });
  fs.writeFileSync(LEDGER_FILE, JSON.stringify(rows, null, 2));
}
function remember(entry) {
  const rows = loadLedger();
  const i = rows.findIndex((r) => r.doc_hash === entry.doc_hash);
  if (i >= 0) rows[i] = { ...rows[i], ...entry };
  else rows.unshift(entry);
  saveLedger(rows.slice(0, 200));
}
function rememberTx(doc_hash, step, info) {
  const rows = loadLedger();
  const row = rows.find((r) => r.doc_hash === doc_hash);
  if (!row) return;
  row.history = row.history || [];
  row.history.push({ step, tx_hash: info.tx_hash, ledger: info.ledger, explorer: info.explorer, at: new Date().toISOString() });
  saveLedger(rows);
}

let accountsPromise = null;
function accounts() {
  if (!accountsPromise) accountsPromise = S.loadDemoAccounts().catch((e) => { accountsPromise = null; throw e; });
  return accountsPromise;
}

// pdftotext -layout keeps column spacing, which the line-item parser relies on.
function pdftotextLayout(buf) {
  return new Promise((resolve, reject) => {
    const child = execFile("pdftotext", ["-layout", "-", "-"], { maxBuffer: 20 * 1024 * 1024 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(buf);
  });
}

async function pdfToText(buf) {
  try {
    const t = await pdftotextLayout(buf);
    if (t && t.trim()) return t;
  } catch {
    // poppler not installed: fall back to pdf-parse (fields still extract, line items may not).
  }
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  try {
    const r = await parser.getText();
    return r.text;
  } finally {
    await parser.destroy?.();
  }
}

function buildExtraction(text, fileHash, filename) {
  const ex = extractInvoice(text);
  const record = canonicalRecord(ex.fields, ex.line_items);
  return {
    filename,
    file_sha256: fileHash,
    text,
    fields: ex.fields,
    line_items: ex.line_items,
    checks: ex.checks,
    record,
    canonical_json: stableStringify(record),
    doc_hash: digestHex(record),
  };
}

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e);
  res.status(500).json({ error: friendlyError(e) });
});

function friendlyError(e) {
  const m = String(e?.message || e);
  const map = {
    "#1": "This document digest is already attested on-chain.",
    "#2": "No attestation found for this digest.",
    "#3": "Amount must be greater than zero.",
    "#4": "That action is not allowed in the record's current status.",
    "#5": "Only the issuer can revoke this record.",
  };
  for (const [k, v] of Object.entries(map)) if (m.includes("Error(Contract, " + k + ")")) return v;
  return m.slice(0, 400);
}

app.get("/api/status", wrap(async (_req, res) => {
  const [health, count] = await Promise.all([S.server.getHealth(), S.registryCount()]);
  const accts = await accounts();
  const roles = {};
  for (const role of S.ROLES) {
    roles[role] = { public_key: accts[role].publicKey(), xlm: await S.xlmBalance(accts[role].publicKey()), explorer: S.explorerAccount(accts[role].publicKey()) };
  }
  res.json({
    network: "testnet",
    rpc_status: health.status,
    latest_ledger: health.latestLedger,
    contract_id: S.CONTRACT_ID,
    contract_explorer: S.explorerContract(),
    native_sac: S.NATIVE_SAC,
    attestations_on_chain: count,
    accounts: roles,
  });
}));

app.get("/api/samples", (_req, res) => {
  const dir = path.join(S.ROOT, "samples");
  const files = fs.readdirSync(dir).filter((f) => /\.(pdf|txt)$/.test(f)).sort();
  res.json(files.map((f) => ({ name: f, kind: f.endsWith(".pdf") ? "pdf" : "text" })));
});

app.post("/api/extract", upload.single("file"), wrap(async (req, res) => {
  let buf, filename;
  if (req.file) {
    buf = req.file.buffer;
    filename = req.file.originalname;
  } else if (req.body?.sample) {
    const name = path.basename(String(req.body.sample));
    const p = path.join(S.ROOT, "samples", name);
    if (!fs.existsSync(p)) return res.status(404).json({ error: "Unknown sample" });
    buf = fs.readFileSync(p);
    filename = name;
  } else if (typeof req.body?.text === "string") {
    buf = Buffer.from(req.body.text, "utf8");
    filename = "pasted-text.txt";
  } else {
    return res.status(400).json({ error: "Send a file, a sample name, or text." });
  }
  const text = filename.toLowerCase().endsWith(".pdf") ? await pdfToText(buf) : buf.toString("utf8");
  const out = buildExtraction(text, sha256Hex(buf), filename);
  out.on_chain = await S.getAttestation(out.doc_hash);
  res.json(out);
}));

// Recompute the digest after the user edits fields. Nothing is written on-chain here.
app.post("/api/digest", wrap(async (req, res) => {
  const { fields, line_items } = req.body || {};
  if (!fields) return res.status(400).json({ error: "fields required" });
  const record = canonicalRecord(fields, line_items || []);
  const doc_hash = digestHex(record);
  res.json({ record, canonical_json: stableStringify(record), doc_hash, checks: runChecks(fields, line_items || []), on_chain: await S.getAttestation(doc_hash) });
}));

function requireHash(req, res) {
  const h = String(req.body?.doc_hash || req.query?.doc_hash || "").toLowerCase();
  if (!S.isHex32(h)) {
    res.status(400).json({ error: "doc_hash must be 64 hex characters" });
    return null;
  }
  return h;
}

app.post("/api/attest", wrap(async (req, res) => {
  const doc_hash = requireHash(req, res);
  if (!doc_hash) return;
  const { record, filename, file_sha256 } = req.body;
  if (!record || digestHex(canonicalRecord(record, record.line_items)) !== doc_hash) {
    return res.status(400).json({ error: "doc_hash does not match the record" });
  }
  if (!record.invoice_no || !record.currency || !(record.total_minor > 0)) {
    return res.status(400).json({ error: "Invoice number, currency and a positive total are required" });
  }
  const existing = await S.getAttestation(doc_hash);
  if (existing) return res.status(409).json({ error: "This document digest is already attested on-chain.", on_chain: existing });
  const accts = await accounts();
  const info = await S.attest({ issuer: accts.issuer, docHashHex: doc_hash, invoiceNo: record.invoice_no, currency: record.currency, amountMinor: record.total_minor });
  remember({
    doc_hash,
    invoice_no: record.invoice_no,
    supplier: record.supplier,
    buyer: record.buyer,
    currency: record.currency,
    total_minor: record.total_minor,
    filename: filename || null,
    file_sha256: file_sha256 || null,
    record,
    history: [{ step: "attest", tx_hash: info.tx_hash, ledger: info.ledger, explorer: info.explorer, at: new Date().toISOString() }],
  });
  res.json({ ...info, on_chain: await S.getAttestation(doc_hash) });
}));

app.post("/api/approve", wrap(async (req, res) => {
  const doc_hash = requireHash(req, res);
  if (!doc_hash) return;
  const accts = await accounts();
  const info = await S.approve({ approver: accts.buyer, docHashHex: doc_hash });
  rememberTx(doc_hash, "approve", info);
  res.json({ ...info, on_chain: await S.getAttestation(doc_hash) });
}));

app.post("/api/settle", wrap(async (req, res) => {
  const doc_hash = requireHash(req, res);
  if (!doc_hash) return;
  const xlm = Number(req.body?.amount_xlm ?? 1);
  if (!(xlm > 0) || xlm > 1000) return res.status(400).json({ error: "amount_xlm must be between 0 and 1000" });
  const stroops = BigInt(Math.round(xlm * 1e7));
  const accts = await accounts();
  const info = await S.settle({ payer: accts.buyer, payee: accts.supplier, docHashHex: doc_hash, stroops });
  rememberTx(doc_hash, "settle", info);
  res.json({ ...info, amount_xlm: xlm, on_chain: await S.getAttestation(doc_hash) });
}));

app.post("/api/revoke", wrap(async (req, res) => {
  const doc_hash = requireHash(req, res);
  if (!doc_hash) return;
  const accts = await accounts();
  const info = await S.revoke({ issuer: accts.issuer, docHashHex: doc_hash });
  rememberTx(doc_hash, "revoke", info);
  res.json({ ...info, on_chain: await S.getAttestation(doc_hash) });
}));

// Verify: recompute the digest from the supplied record and compare with the ledger.
app.post("/api/verify", wrap(async (req, res) => {
  const { record, doc_hash } = req.body || {};
  let computed = null;
  if (record) computed = digestHex(canonicalRecord(record, record.line_items || []));
  const lookup = (doc_hash || computed || "").toLowerCase();
  if (!S.isHex32(lookup)) return res.status(400).json({ error: "Provide a record or a 64-hex doc_hash" });
  const on_chain = await S.getAttestation(lookup);
  const local = loadLedger().find((r) => r.doc_hash === lookup) || null;
  let verdict;
  if (!on_chain) verdict = "not_found";
  else if (on_chain.status === "revoked") verdict = "revoked";
  else verdict = "verified";
  res.json({
    lookup_hash: lookup,
    computed_hash: computed,
    verdict,
    on_chain,
    local,
    contract_id: S.CONTRACT_ID,
    contract_explorer: S.explorerContract(),
  });
}));

app.get("/api/ledger", wrap(async (_req, res) => {
  const rows = loadLedger();
  const out = [];
  for (const r of rows) out.push({ ...r, on_chain: await S.getAttestation(r.doc_hash) });
  res.json(out);
}));

app.listen(PORT, async () => {
  console.log("Netie Attest running at http://localhost:" + PORT);
  console.log("Contract " + S.CONTRACT_ID + " on Stellar testnet");
  try {
    await accounts();
  } catch (e) {
    console.warn("Demo accounts not ready yet:", e.message);
  }
});
