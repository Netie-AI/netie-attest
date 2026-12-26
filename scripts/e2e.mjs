#!/usr/bin/env node
// End-to-end test against Stellar TESTNET through the running demo server.
// Usage: npm start   (in another terminal)   then   npm run e2e
//
// Each run builds a fresh invoice (unique invoice number), so the digest has
// never been attested before. It then walks the full lifecycle and checks the
// contract state after every step. Results are written to deployments/e2e-latest.json.
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:8787";
const results = [];
let failures = 0;

function check(name, cond, detail = "") {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? "PASS " : "FAIL ") + name + (detail ? "  — " + detail : ""));
  if (!cond) failures++;
}

async function call(method, url, body, isForm = false) {
  const opts = { method };
  if (body && isForm) opts.body = body;
  else if (body) {
    opts.headers = { "content-type": "application/json" };
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(BASE + url, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const status = await call("GET", "/api/status");
check("server and Stellar testnet RPC reachable", status.status === 200 && status.data.rpc_status === "healthy", "ledger " + status.data.latest_ledger);
const contractId = status.data.contract_id;

// 1. Fresh invoice
const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
const invoiceNo = "E2E-" + stamp;
const text = fs.readFileSync(path.resolve("samples/invoice_my_en.txt"), "utf8").replace("INV-2026-0042", invoiceNo);
let r = await call("POST", "/api/extract", { text });
check("extract fields from invoice text", r.status === 200 && r.data.record.invoice_no === invoiceNo && r.data.record.total_minor === 325728, "invoice " + invoiceNo);
check("arithmetic checks pass", r.data.checks.every((c) => c.ok));
const docHash = r.data.doc_hash;
const record = r.data.record;
check("digest is 64 hex chars", /^[0-9a-f]{64}$/.test(docHash), docHash);
check("fresh digest is not on-chain yet", r.data.on_chain === null);

// 2. PDF upload path gives the same digest as text for the same content
const pdf = fs.readFileSync(path.resolve("samples/invoice_my_en.pdf"));
const form = new FormData();
form.append("file", new Blob([pdf], { type: "application/pdf" }), "invoice_my_en.pdf");
const pdfRes = await call("POST", "/api/extract", form, true);
const txtRes = await call("POST", "/api/extract", { sample: "invoice_my_en.txt" });
check("PDF and text versions of the same invoice give the same digest", pdfRes.data.doc_hash === txtRes.data.doc_hash, pdfRes.data.doc_hash);

// 3. Server refuses a digest that does not match the record
r = await call("POST", "/api/attest", { doc_hash: "ab".repeat(32), record });
check("attest rejects a digest that does not match the record", r.status === 400, r.data.error);

// 4. Attest
r = await call("POST", "/api/attest", { doc_hash: docHash, record, filename: "e2e.txt" });
check("attest transaction confirmed", r.status === 200 && !!r.data.tx_hash, r.data.tx_hash);
check("on-chain status is attested", r.data.on_chain?.status === "attested");
const attestTx = r.data.tx_hash;

// 5. Duplicate attest rejected
r = await call("POST", "/api/attest", { doc_hash: docHash, record });
check("duplicate attestation rejected", r.status === 409, r.data.error);

// 6. Settle before approval rejected
r = await call("POST", "/api/settle", { doc_hash: docHash, amount_xlm: 5 });
check("settle before approval rejected", r.status >= 400, r.data.error);

// 7. Approve
r = await call("POST", "/api/approve", { doc_hash: docHash });
check("approve transaction confirmed", r.status === 200 && !!r.data.tx_hash, r.data.tx_hash);
check("on-chain status is approved", r.data.on_chain?.status === "approved");
const approveTx = r.data.tx_hash;

// 8. Settle
const supplierBefore = Number((await call("GET", "/api/status")).data.accounts.supplier.xlm);
r = await call("POST", "/api/settle", { doc_hash: docHash, amount_xlm: 5 });
check("settle transaction confirmed", r.status === 200 && !!r.data.tx_hash, r.data.tx_hash);
check("on-chain status is settled", r.data.on_chain?.status === "settled");
check("settled amount recorded as 5 XLM", r.data.on_chain?.settled_amount_stroops === "50000000");
const settleTx = r.data.tx_hash;
const supplierAfter = Number((await call("GET", "/api/status")).data.accounts.supplier.xlm);
check("supplier balance increased by 5 XLM", Math.abs(supplierAfter - supplierBefore - 5) < 0.0001, supplierBefore + " -> " + supplierAfter);

// 9. Double settle rejected
r = await call("POST", "/api/settle", { doc_hash: docHash, amount_xlm: 5 });
check("second settlement rejected", r.status >= 400, r.data.error);

// 10. Verify original record
r = await call("POST", "/api/verify", { record });
check("original record verifies", r.data.verdict === "verified" && r.data.on_chain?.status === "settled");

// 11. Tampered record does not verify
r = await call("POST", "/api/verify", { record: { ...record, total_minor: record.total_minor + 600000 } });
check("record with altered total is NOT found on-chain", r.data.verdict === "not_found", r.data.lookup_hash);

// 12. Revoke path on a second fresh invoice
const text2 = text.replace(invoiceNo, invoiceNo + "-R");
const ex2 = await call("POST", "/api/extract", { text: text2 });
await call("POST", "/api/attest", { doc_hash: ex2.data.doc_hash, record: ex2.data.record, filename: "e2e-revoke.txt" });
r = await call("POST", "/api/revoke", { doc_hash: ex2.data.doc_hash });
check("revoke transaction confirmed", r.status === 200 && r.data.on_chain?.status === "revoked", r.data.tx_hash);
const revokeTx = r.data.tx_hash;
r = await call("POST", "/api/verify", { record: ex2.data.record });
check("revoked record reports revoked", r.data.verdict === "revoked");

// 13. Explorer confirms the transactions succeeded
for (const [label, h] of [["attest", attestTx], ["approve", approveTx], ["settle", settleTx], ["revoke", revokeTx]]) {
  const tx = await fetch("https://horizon-testnet.stellar.org/transactions/" + h).then((x) => x.json()).catch(() => ({}));
  check("Horizon shows " + label + " tx successful", tx.successful === true, "ledger " + tx.ledger);
}

const out = {
  ran_at: new Date().toISOString(),
  network: "testnet",
  contract_id: contractId,
  invoice_no: invoiceNo,
  doc_hash: docHash,
  transactions: { attest: attestTx, approve: approveTx, settle: settleTx, revoke: revokeTx },
  revoke_demo_doc_hash: ex2.data.doc_hash,
  passed: results.filter((x) => x.ok).length,
  failed: failures,
  checks: results,
};
fs.mkdirSync(path.resolve("deployments"), { recursive: true });
fs.writeFileSync(path.resolve("deployments/e2e-latest.json"), JSON.stringify(out, null, 2) + "\n");
console.log("\n" + out.passed + " passed, " + failures + " failed. Written to deployments/e2e-latest.json");
process.exit(failures ? 1 : 0);
