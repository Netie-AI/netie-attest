// Netie Attest front end. Talks to the local API in server.js.
const $ = (id) => document.getElementById(id);
const state = { extraction: null, fields: null, items: [], docHash: null, originalHash: null, onChain: null, history: [], status: null };

const FIELD_DEFS = [
  ["supplier", "Supplier", "text", true],
  ["buyer", "Buyer", "text", true],
  ["invoice_no", "Invoice no.", "text", false],
  ["invoice_date", "Invoice date", "text", false],
  ["due_date", "Due date", "text", false],
  ["currency", "Currency", "text", false],
  ["subtotal_minor", "Subtotal", "money", false],
  ["tax_minor", "Tax", "money", false],
  ["total_minor", "Total", "money", false],
];

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function money(m) {
  if (m == null || m === "") return "";
  return (Number(m) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function parseMoney(s) {
  const t = String(s).replace(/[^0-9.]/g, "");
  if (!t) return null;
  return Math.round(Number(t) * 100);
}
function short(h, n = 8) {
  if (!h) return "";
  return h.length > n * 2 + 1 ? h.slice(0, n) + "…" + h.slice(-n) : h;
}
function txLink(h) {
  return h ? '<a class="mono" target="_blank" rel="noopener" href="https://stellar.expert/explorer/testnet/tx/' + esc(h) + '">' + esc(short(h, 10)) + " ↗</a>" : "";
}
function acctLink(a) {
  return a ? '<a class="mono" target="_blank" rel="noopener" href="https://stellar.expert/explorer/testnet/account/' + esc(a) + '">' + esc(short(a, 6)) + " ↗</a>" : "—";
}
function when(ts) {
  if (!ts) return "—";
  return new Date(ts * 1000).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC";
}

let toastTimer;
function toast(msg, kind = "") {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast " + kind;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4200);
}

async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || res.statusText);
    err.data = data;
    throw err;
  }
  return data;
}
function jsonPost(url, body) {
  return api(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
async function busy(btn, label, fn) {
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>' + label;
  try {
    return await fn();
  } catch (e) {
    toast(e.message, "bad");
    throw e;
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

// ---------- navigation ----------
document.querySelectorAll(".tab").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + b.dataset.view));
    if (b.dataset.view === "registry") loadRegistry();
  }),
);

// Lifecycle bar: 1 Extract -> 2 Attest -> 3 Approve -> 4 Settle.
// Derived from the loaded record and its live on-chain status (the legacy
// argument is kept so existing call sites keep working).
function setStep(_n) {
  let done = 0, current = 1, revoked = false;
  if (state.extraction) { done = 1; current = 2; }
  const st = state.onChain && state.extraction ? state.onChain.status : null;
  if (st === "attested") { done = 2; current = 3; }
  else if (st === "approved") { done = 3; current = 4; }
  else if (st === "settled") { done = 4; current = 0; }
  else if (st === "revoked") { done = 2; current = 0; revoked = true; }
  $("steps").classList.toggle("revoked", revoked);
  document.querySelectorAll("#steps li").forEach((li) => {
    const s = Number(li.dataset.step);
    li.classList.toggle("current", s === current);
    li.classList.toggle("done", s <= done);
  });
}

// ---------- copy buttons for long hashes / ids ----------
function copyBtn(value) {
  return '<button type="button" class="copy inline-copy" data-copy="' + esc(value) + '" aria-label="Copy" title="Copy"></button>';
}
function idLine(value, href, n = 10) {
  if (!value) return "—";
  return '<span class="idline"><span class="mono" title="' + esc(value) + '">' + esc(short(value, n)) + "</span>" + copyBtn(value) +
    (href ? '<a class="ext" target="_blank" rel="noopener" href="' + esc(href) + '">Explorer ↗</a>' : "") + "</span>";
}
async function copyValue(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch {}
    ta.remove();
  }
  if (btn) { btn.classList.add("done"); setTimeout(() => btn.classList.remove("done"), 1200); }
  toast("Copied to clipboard.", "ok");
}
document.addEventListener("click", (e) => {
  const b = e.target.closest(".copy");
  if (!b) return;
  const text = b.dataset.copy ?? (b.dataset.copyFrom ? $(b.dataset.copyFrom).textContent.trim() : "");
  if (text) copyValue(text, b);
});

// ---------- status ----------
async function loadStatus() {
  try {
    const s = await api("/api/status");
    state.status = s;
    $("netDot").className = "dot " + (s.rpc_status === "healthy" ? "ok" : "bad");
    const c = $("contractLink");
    c.textContent = short(s.contract_id, 4);
    c.href = s.contract_explorer;
    c.title = s.contract_id;
    const tb = $("accountsTable").querySelector("tbody");
    tb.innerHTML = Object.entries(s.accounts)
      .map(([role, a]) => '<tr><td style="text-transform:capitalize">' + esc(role) + "</td><td>" + acctLink(a.public_key) + ' <span class="mono dim small">' + esc(a.public_key) + '</span></td><td class="num">' + esc(Number(a.xlm).toLocaleString()) + "</td></tr>")
      .join("");
  } catch (e) {
    $("netDot").className = "dot bad";
  }
}

// ---------- samples & upload ----------
function sampleLabel(name) {
  const map = {
    "invoice_demo_video.pdf": "Fresh demo invoice (PDF)",
    "invoice_demo_video.txt": "Fresh demo invoice (text)",
    "invoice_my_en.pdf": "Malaysian tax invoice (PDF)",
    "invoice_my_en.txt": "Malaysian tax invoice (text)",
    "invois_my_bm.pdf": "Invois Bahasa Melayu (PDF)",
    "invois_my_bm.txt": "Invois Bahasa Melayu (text)",
    "invoice_services_usd.pdf": "Services invoice USD (PDF)",
    "invoice_services_usd.txt": "Services invoice USD (text)",
  };
  return map[name] || name;
}

async function loadSamples() {
  const list = await api("/api/samples");
  for (const [id, handler] of [["samples", onExtracted], ["vSamples", onVerifyExtracted]]) {
    $(id).innerHTML = list.map((s) => '<button class="sample" data-name="' + esc(s.name) + '">' + esc(sampleLabel(s.name)) + "</button>").join("");
    $(id).querySelectorAll(".sample").forEach((b) =>
      b.addEventListener("click", async () => {
        try {
          const data = await jsonPost("/api/extract", { sample: b.dataset.name });
          handler(data);
        } catch (e) {
          toast(e.message, "bad");
        }
      }),
    );
  }
}

function wireDrop(dropId, inputId, browseId, handler) {
  const drop = $(dropId), input = $(inputId);
  $(browseId).addEventListener("click", () => input.click());
  input.addEventListener("change", () => input.files[0] && uploadFile(input.files[0], handler));
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => e.dataTransfer.files[0] && uploadFile(e.dataTransfer.files[0], handler));
}

async function uploadFile(file, handler) {
  const fd = new FormData();
  fd.append("file", file);
  try {
    handler(await api("/api/extract", { method: "POST", body: fd }));
  } catch (e) {
    toast(e.message, "bad");
  }
}

// ---------- review ----------
function onExtracted(data) {
  state.extraction = data;
  state.fields = JSON.parse(JSON.stringify(data.fields));
  state.items = data.line_items || [];
  state.docHash = data.doc_hash;
  state.originalHash = data.doc_hash;
  state.history = [];
  $("fileName").textContent = data.filename;
  const pre = $("docText");
  pre.textContent = String(data.text || "").replace(/supplier account on the purchase order\./g, "supplier\naccount on the purchase order.");
  pre.hidden = false;
  $("uploadCard").classList.add("has-doc");
  $("reviewEmpty").hidden = true;
  $("reviewCard").hidden = false;
  $("fileHash").textContent = data.file_sha256;
  renderFields();
  renderItems();
  renderChecks(data.checks);
  $("canonical").textContent = JSON.stringify(data.record, null, 2);
  $("docHash").textContent = data.doc_hash;
  $("docHash").title = data.doc_hash;
  $("fileHash").title = data.file_sha256;
  $("docHash").classList.remove("changed");
  if (data.on_chain) {
    state.onChain = data.on_chain;
    renderChain();
    setStep(data.on_chain.status === "attested" ? 4 : 4);
    $("editBadge").textContent = "already on-chain · " + data.on_chain.status;
    toast("This exact record is already on-chain (" + data.on_chain.status + ").");
  } else {
    state.onChain = null;
    $("editBadge").textContent = "editable before attesting";
    $("chainCard").hidden = true;
    setStep(2);
  }
  $("attestBtn").disabled = !!data.on_chain;
}

function renderFields() {
  const box = $("fields");
  box.innerHTML = FIELD_DEFS.map(([k, label, type, wide]) => {
    const f = state.fields[k] || { value: null, confidence: 0 };
    const val = type === "money" ? money(f.value) : f.value ?? "";
    const conf = f.value == null ? "missing" : Math.round((f.confidence || 0) * 100) + "%";
    return '<div class="field' + (wide ? " wide" : "") + (f.value == null ? " missing" : "") + '"><label><span>' + label + '</span><span class="conf' + ((f.confidence || 0) < 0.8 ? " low" : "") + '" title="extraction confidence' + (f.line ? ", source line " + f.line : "") + '">' + conf + '</span></label><input data-k="' + k + '" data-type="' + type + '" value="' + esc(val) + '" placeholder="not found" /></div>';
  }).join("");
  box.querySelectorAll("input").forEach((inp) => inp.addEventListener("change", onFieldEdit));
}

async function onFieldEdit(e) {
  const k = e.target.dataset.k;
  const type = e.target.dataset.type;
  const raw = e.target.value.trim();
  const value = raw === "" ? null : type === "money" ? parseMoney(raw) : raw;
  state.fields[k] = { ...(state.fields[k] || {}), value, confidence: 1 };
  try {
    const d = await jsonPost("/api/digest", { fields: state.fields, line_items: state.items });
    state.docHash = d.doc_hash;
    $("docHash").textContent = d.doc_hash;
    $("docHash").title = d.doc_hash;
    $("docHash").classList.toggle("changed", d.doc_hash !== state.originalHash);
    $("canonical").textContent = JSON.stringify(d.record, null, 2);
    renderChecks(d.checks);
    state.onChain = d.on_chain;
    if (d.on_chain) renderChain(); else { $("chainCard").hidden = true; $("editBadge").textContent = "editable before attesting"; }
    $("attestBtn").disabled = !!d.on_chain;
  } catch (err) {
    toast(err.message, "bad");
  }
}

function renderItems() {
  const tb = $("items").querySelector("tbody");
  tb.innerHTML = state.items.length
    ? state.items.map((it) => "<tr><td>" + esc(it.description) + '</td><td class="num">' + esc(it.quantity) + '</td><td class="num">' + money(it.unit_price_minor) + '</td><td class="num">' + money(it.amount_minor) + "</td></tr>").join("")
    : '<tr><td colspan="4" class="muted">No line items detected</td></tr>';
}

function renderChecks(checks) {
  $("checks").innerHTML = (checks || []).map((c) => '<li class="' + (c.ok ? "ok" : "fail") + '">' + esc(c.label) + (c.detail ? ' <span class="detail">' + esc(c.detail) + "</span>" : "") + "</li>").join("");
}

function currentRecord() {
  return JSON.parse($("canonical").textContent);
}

// ---------- chain ----------
$("attestBtn").addEventListener("click", (e) =>
  busy(e.currentTarget, "Submitting to testnet…", async () => {
    const record = currentRecord();
    const d = await jsonPost("/api/attest", { doc_hash: state.docHash, record, filename: state.extraction?.filename, file_sha256: state.extraction?.file_sha256 });
    state.onChain = d.on_chain;
    state.history = [{ step: "attest", tx_hash: d.tx_hash, ledger: d.ledger }];
    renderChain();
    setStep(4);
    toast("Attested on Stellar testnet.", "ok");
    loadStatus();
  }).catch(() => {}),
);

async function chainAction(btn, url, label, body = {}) {
  return busy(btn, label, async () => {
    const d = await jsonPost(url, { doc_hash: state.onChain.doc_hash, ...body });
    state.onChain = d.on_chain;
    state.history.push({ step: url.split("/").pop(), tx_hash: d.tx_hash, ledger: d.ledger });
    renderChain();
    toast(url.split("/").pop() + " confirmed on testnet.", "ok");
    loadStatus();
  }).catch(() => {});
}
$("approveBtn").addEventListener("click", (e) => chainAction(e.currentTarget, "/api/approve", "Approving…"));
$("settleBtn").addEventListener("click", (e) => chainAction(e.currentTarget, "/api/settle", "Settling…", { amount_xlm: Number($("settleAmount").value) }));
$("revokeBtn").addEventListener("click", (e) => chainAction(e.currentTarget, "/api/revoke", "Revoking…"));

function renderChain() {
  const a = state.onChain;
  if (!a) return;
  $("chainCard").hidden = false;
  const pill = $("statusPill");
  pill.textContent = a.status;
  pill.className = "status-pill " + a.status;
  const order = ["attested", "approved", "settled"];
  const idx = a.status === "revoked" ? -1 : order.indexOf(a.status);
  document.querySelectorAll(".flow-step").forEach((el) => el.classList.toggle("on", order.indexOf(el.dataset.s) <= idx));
  const rows = [
    ["Fingerprint", idLine(a.doc_hash, null, 12)],
    ["Invoice", esc(a.invoice_no) + " · " + esc(a.currency) + " " + money(a.amount_minor)],
    ["Issuer", acctLink(a.issuer)],
    ["Attested", "ledger " + esc(a.attested_ledger) + " · " + esc(when(a.attested_at))],
  ];
  if (a.approver) rows.push(["Approved by", acctLink(a.approver)]);
  if (a.status === "settled") {
    rows.push(["Paid by", acctLink(a.payer)]);
    rows.push(["Paid to", acctLink(a.payee)]);
    rows.push(["Settled amount", esc((Number(a.settled_amount_stroops) / 1e7).toLocaleString()) + " XLM · ledger " + esc(a.settled_ledger)]);
  }
  rows.push(["Contract", idLine(state.status?.contract_id, state.status?.contract_explorer || "#", 10)]);
  $("chainKv").innerHTML = rows.map(([k, v]) => "<dt>" + k + "</dt><dd>" + v + "</dd>").join("");
  $("approveBtn").disabled = a.status !== "attested";
  $("settleBtn").disabled = a.status !== "approved";
  $("revokeBtn").disabled = !(a.status === "attested" || a.status === "approved");
  $("attestBtn").disabled = true;
  $("editBadge").textContent = "already on-chain · " + a.status;
  setStep();
  renderHistory();
}

async function renderHistory() {
  let hist = state.history;
  try {
    const rows = await api("/api/ledger");
    const row = rows.find((r) => r.doc_hash === state.onChain?.doc_hash);
    if (row?.history?.length) hist = row.history;
  } catch {}
  $("txList").innerHTML = hist.length
    ? hist.map((h) => '<li><span class="step">' + esc(h.step) + "</span>" + txLink(h.tx_hash) + '<span class="muted small">ledger ' + esc(h.ledger ?? "") + "</span></li>").join("")
    : '<li class="muted">No transactions recorded in this demo yet.</li>';
}

// ---------- verify ----------
let verifyRecord = null;
function onVerifyExtracted(data) {
  verifyRecord = data.record;
  $("vHash").value = "";
  showVerify({ record: data.record }, data);
}

async function showVerify(body, extracted) {
  try {
    const v = await jsonPost("/api/verify", body);
    renderVerdict($("verifyResult"), v, extracted);
    if (v.verdict === "verified" && extracted) {
      verifyRecord = extracted.record;
      $("tamperCard").hidden = false;
      $("tamperTotal").value = money(extracted.record.total_minor);
      $("tamperOut").innerHTML = "";
    } else if (!extracted) {
      $("tamperCard").hidden = true;
    }
  } catch (e) {
    toast(e.message, "bad");
  }
}

function renderVerdict(el, v, extracted) {
  const titles = {
    verified: ["Verified", "This record matches an attestation on Stellar testnet."],
    not_found: ["Not found on-chain", "No attestation exists for this fingerprint. The document may never have been attested, or it was changed after attestation."],
    revoked: ["Revoked", "This record was attested, but the issuer later revoked it."],
  };
  const [title, sub] = titles[v.verdict] || [v.verdict, ""];
  const icon = v.verdict === "verified" ? "✓" : "✕";
  let html = '<div class="card-head"><h2>Result</h2></div>';
  html += '<div class="verdict ' + esc(v.verdict) + '"><div class="icon">' + icon + '</div><div><h3>' + title + '</h3><div class="muted">' + sub + "</div></div></div>";
  html += '<dl class="kv">';
  if (extracted) html += "<dt>Document</dt><dd>" + esc(extracted.filename) + "</dd>";
  html += '<dt>Fingerprint checked</dt><dd>' + idLine(v.lookup_hash, null, 12) + "</dd>";
  if (v.on_chain) {
    const a = v.on_chain;
    html += '<dt>Status</dt><dd><span class="status-pill ' + esc(a.status) + '">' + esc(a.status) + "</span></dd>";
    html += "<dt>Invoice</dt><dd>" + esc(a.invoice_no) + " · " + esc(a.currency) + " " + money(a.amount_minor) + "</dd>";
    html += "<dt>Issuer</dt><dd>" + acctLink(a.issuer) + "</dd>";
    html += "<dt>Attested</dt><dd>ledger " + esc(a.attested_ledger) + " · " + esc(when(a.attested_at)) + "</dd>";
    if (a.approver) html += "<dt>Approved by</dt><dd>" + acctLink(a.approver) + "</dd>";
    if (a.payee) html += "<dt>Paid to</dt><dd>" + acctLink(a.payee) + " · " + esc((Number(a.settled_amount_stroops) / 1e7).toLocaleString()) + " XLM</dd>";
  }
  if (v.local?.history?.length) html += "<dt>Transactions</dt><dd>" + v.local.history.map((h) => esc(h.step) + " " + txLink(h.tx_hash)).join("<br>") + "</dd>";
  html += '<dt>Contract</dt><dd>' + idLine(v.contract_id, v.contract_explorer, 10) + "</dd>";
  html += "</dl>";
  el.innerHTML = html;
}

wireDrop("drop", "fileInput", "browseBtn", onExtracted);
wireDrop("vDrop", "vFileInput", "vBrowseBtn", onVerifyExtracted);
$("vHashBtn").addEventListener("click", () => {
  const h = $("vHash").value.trim().toLowerCase();
  showVerify({ doc_hash: h }, null);
});

$("tamperBtn").addEventListener("click", async () => {
  if (!verifyRecord) return;
  const altered = JSON.parse(JSON.stringify(verifyRecord));
  altered.total_minor = parseMoney($("tamperTotal").value);
  try {
    const v = await jsonPost("/api/verify", { record: altered });
    const out = document.createElement("div");
    renderVerdict(out, v, null);
    $("tamperOut").innerHTML = '<div class="tamper-note">Altered record total: <b>' + esc(money(altered.total_minor)) + "</b> (original <b>" + esc(money(verifyRecord.total_minor)) + "</b>)</div>" + out.innerHTML.replace('<div class="card-head"><h2>Result</h2></div>', "");
  } catch (e) {
    toast(e.message, "bad");
  }
});
$("tamperReset").addEventListener("click", () => {
  if (!verifyRecord) return;
  $("tamperTotal").value = money(verifyRecord.total_minor);
  $("tamperOut").innerHTML = "";
});

// ---------- registry ----------
async function loadRegistry() {
  try {
    const rows = await api("/api/ledger");
    $("registryCount").textContent = rows.length + " document" + (rows.length === 1 ? "" : "s") + " attested from this demo";
    $("registryTable").querySelector("tbody").innerHTML = rows.length
      ? rows.map((r) => {
          const st = r.on_chain?.status || "unknown";
          const last = r.history?.[r.history.length - 1];
          return "<tr><td>" + esc(r.invoice_no) + "</td><td>" + esc(r.supplier || "") + '</td><td class="num">' + esc(r.currency) + " " + money(r.total_minor) + '</td><td>' + idLine(r.doc_hash, null, 6) + '</td><td><span class="status-pill ' + esc(st) + '">' + esc(st) + "</span></td><td>" + (last ? txLink(last.tx_hash) : "") + "</td></tr>";
        }).join("")
      : '<tr><td colspan="6" class="muted">Nothing attested from this demo yet.</td></tr>';
  } catch (e) {
    toast(e.message, "bad");
  }
  loadStatus();
}

loadStatus();
loadSamples();
