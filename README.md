# Netie Attest — verifiable invoice records on Stellar

**Turn an extracted invoice into a record anyone can check, approve and pay against on Stellar.**

Netie Attest takes an invoice (PDF or text, English or Malay), extracts the fields, runs the arithmetic checks an auditor would do by hand, and reduces the result to one canonical record. The SHA-256 fingerprint of that record is written to a Soroban contract on Stellar testnet. From there the buyer approves it, payment is released to the supplier in the same transaction that marks it settled, and anyone holding the document can later re-hash it and see whether it still matches what was attested.

Built by Netie for **Stellar Hacks: Full Orbit**.

![Workspace after settlement](docs/screens/05_settled.png)

**Demo video (75 s, 1080p):** [watch or download `netie_attest_demo.mp4` from the v1.0.0 release](https://github.com/Netie-AI/netie-attest/releases/download/v1.0.0/netie_attest_demo.mp4) · [release page](https://github.com/Netie-AI/netie-attest/releases/tag/v1.0.0)

**Live Stellar testnet contract:** [`CBW5JWDF5NHKABLY7YY4F6HMV4KU6COEYJDJ7IBSW3R7Z7ZSZKBRC6LF`](https://stellar.expert/explorer/testnet/contract/CBW5JWDF5NHKABLY7YY4F6HMV4KU6COEYJDJ7IBSW3R7Z7ZSZKBRC6LF)

## The problem

Finance teams increasingly let software read invoices and key the numbers into their books. Once the numbers leave the document, nobody downstream can prove they were not changed:

- A supplier's invoice can be edited after approval, and the payment goes to the wrong amount.
- An auditor or lender checking a receivable has to trust a spreadsheet export.
- Buyers and suppliers keep separate copies, and disputes turn into email archaeology.

## The solution

1. **Extract.** Upload a PDF or text invoice. Fields (supplier, buyer, invoice number, dates, currency, subtotal, tax, total) and line items are extracted, each with a confidence and the source line.
2. **Check.** Line maths, line items vs subtotal, and subtotal + tax vs total are checked. Any field can be corrected before attesting.
3. **Fingerprint.** The reviewed record is normalised and hashed with SHA-256. The same record always gives the same fingerprint; changing one cent changes it completely.
4. **Attest.** The issuer writes the fingerprint, invoice number, currency and total to the Soroban registry. The document itself never goes on-chain.
5. **Approve and settle.** The buyer approves the attested record. Settlement moves XLM from buyer to supplier through the contract and marks the record settled in one transaction, so a settled record always has a matching payment.
6. **Verify.** Anyone uploads the document again. It is re-extracted, re-hashed and looked up on-chain: *Verified*, *Not found* (never attested, or changed since), or *Revoked*.

## Who it is for

- Small and medium businesses that send and receive invoices and want proof of what was agreed.
- Accounting firms and auditors who need to confirm that a booked invoice matches the original.
- Lenders and invoice-finance providers who buy receivables and need to know the invoice was not altered or financed twice.

Malaysia is rolling out mandatory e-invoicing in phases, so more invoices are becoming structured data. That makes a cheap, public proof of "this is the record that was approved" useful.

## Stellar integration

| Item | Value |
|---|---|
| Network | Stellar testnet |
| Soroban contract ID | `CBW5JWDF5NHKABLY7YY4F6HMV4KU6COEYJDJ7IBSW3R7Z7ZSZKBRC6LF` |
| Contract on explorer | https://stellar.expert/explorer/testnet/contract/CBW5JWDF5NHKABLY7YY4F6HMV4KU6COEYJDJ7IBSW3R7Z7ZSZKBRC6LF |
| Wasm hash | `ca9ccba949c09975653bc3e9c4313f4102a688cd6daa543b6470117667dea7bb` |
| Wasm upload tx | [`21947a67…a44e`](https://stellar.expert/explorer/testnet/tx/21947a67099f2ff97fd2f724b22e7d302f383a8b9cdd670637bb8447bd45a44e) |
| Contract deploy tx | [`0c0d733a…cc8`](https://stellar.expert/explorer/testnet/tx/0c0d733a0dea7dae26e2ad2ee29b483c8965367fa990339b18f3172ee0b41cc8) |
| Deployer | `GAL4XTEQBYOO7X4AMUUBYHCMZTXTZS3MZ7WIFZYH6POBVVC6UZAJ6SP4` |

Full deployment record: [`deployments/testnet.json`](deployments/testnet.json).

### Contract (`contracts/attest`)

Soroban, Rust, `soroban-sdk` 25.3. One attestation per document fingerprint, stored in persistent storage.

| Function | Who signs | What it does |
|---|---|---|
| `attest(issuer, doc_hash, invoice_no, currency, amount_minor)` | issuer | Records the fingerprint. Rejects duplicates and non-positive amounts. |
| `approve(approver, doc_hash)` | buyer | Moves an attested record to approved. |
| `settle(payer, payee, doc_hash, token, amount)` | payer | Requires approved status, transfers the token from payer to payee, marks settled. |
| `revoke(issuer, doc_hash)` | issuer | Withdraws a record that is not settled. Only the original issuer can. |
| `get(doc_hash)` | anyone (read) | Returns the attestation. |
| `verify(doc_hash)` | anyone (read) | True if recorded and not revoked. |
| `count()` | anyone (read) | Number of attestations written. |

Each state change emits an event (`Attested`, `Approved`, `Settled`, `Revoked`) with the fingerprint as topic. Settlement uses the native XLM Stellar Asset Contract.

### Live testnet transactions

From the end-to-end run on 26 Dec 2026, 12:25 UTC (invoice `E2E-20261226122502`, fingerprint `d1d3acc2…0bc4`). Full log: [`deployments/e2e-latest.json`](deployments/e2e-latest.json).

| Step | Transaction | Ledger |
|---|---|---|
| Attest | [`dff8155da08a197b45e7a9bf5f92fe3b061b08e3c28192d99f6752da03bfb448`](https://stellar.expert/explorer/testnet/tx/dff8155da08a197b45e7a9bf5f92fe3b061b08e3c28192d99f6752da03bfb448) | 6452849 |
| Approve | [`699e986aa55bbde146000fcd0a5c0103a5b85ddcd5fb500e7ce211be0b694657`](https://stellar.expert/explorer/testnet/tx/699e986aa55bbde146000fcd0a5c0103a5b85ddcd5fb500e7ce211be0b694657) | 6452850 |
| Settle (5 XLM buyer → supplier) | [`2c3fb1f0fb8d243e62a13ac8659566388a78445d0e9ec7e0f96889058989565e`](https://stellar.expert/explorer/testnet/tx/2c3fb1f0fb8d243e62a13ac8659566388a78445d0e9ec7e0f96889058989565e) | 6452852 |
| Revoke (second invoice) | [`40a85e3f4983de18a24d031d0e38d0febf494fa89a36f11211fe9b5934295c33`](https://stellar.expert/explorer/testnet/tx/40a85e3f4983de18a24d031d0e38d0febf494fa89a36f11211fe9b5934295c33) | 6452855 |

Demo video run, invoice `INV-2026-0110` (MYR 3,257.28), recorded in the Liquid Glass UI:

| Step | Transaction |
|---|---|
| Attest | [`ccd0602fd8f9f675896692598ab564aa18e7cf10e6c4fedd9dee93b9824ce771`](https://stellar.expert/explorer/testnet/tx/ccd0602fd8f9f675896692598ab564aa18e7cf10e6c4fedd9dee93b9824ce771) |
| Approve | [`bdd4e5f9898b6e14be6ecb559dc79e32e63eced62f9e245c9753341ee9cfe400`](https://stellar.expert/explorer/testnet/tx/bdd4e5f9898b6e14be6ecb559dc79e32e63eced62f9e245c9753341ee9cfe400) |
| Settle | [`ea6b0768e9803f00c4c4f34066673702cf5b0815ad0677f694ee10ce0215dcf8`](https://stellar.expert/explorer/testnet/tx/ea6b0768e9803f00c4c4f34066673702cf5b0815ad0677f694ee10ce0215dcf8) |

Demo invoice `INV-2026-0042` (fingerprint `175b50dfaddac27a3084be8ed2bec92a976fb3b97b43763a61be02e513bf894f`), driven from the web UI:

| Step | Transaction |
|---|---|
| Attest | [`33a50940f96b162de7bbfdbf6f82effe4b0dbb708e9a7df226696d0b703327ac`](https://stellar.expert/explorer/testnet/tx/33a50940f96b162de7bbfdbf6f82effe4b0dbb708e9a7df226696d0b703327ac) |
| Approve | [`04850a6fd9a61fbd2a7f9a621d79afe411f1d6f72c93a99c1dd61cffb94c6e17`](https://stellar.expert/explorer/testnet/tx/04850a6fd9a61fbd2a7f9a621d79afe411f1d6f72c93a99c1dd61cffb94c6e17) |
| Settle (25 XLM) | [`2aa995fa2f4e662d60398ed454841ba14fcb5067d54bc977f9f8c78f4709e22f`](https://stellar.expert/explorer/testnet/tx/2aa995fa2f4e662d60398ed454841ba14fcb5067d54bc977f9f8c78f4709e22f) |

## Screens

Liquid Glass UI. All screenshots are from the running app against Stellar testnet.

| Start | Settled | Tamper test fails verification |
|---|---|---|
| ![Home](docs/screens/01_home.png) | ![Settled](docs/screens/05_settled.png) | ![Tampered record not found](docs/screens/07_verify_tampered.png) |

More screens (extracted, attested, approved, verified, registry) are in [`docs/screens/`](docs/screens/).

## Architecture

![Architecture](docs/architecture.png)

```
 Invoice (PDF/text)
      │  pdftotext -layout (PDF) or raw text
      ▼
 Extraction + arithmetic checks        src/extract.js
      │
      ▼
 Canonical record (normalised, sorted keys) ──► SHA-256 fingerprint     src/canonical.js
      │
      ▼
 Web app  ◄──►  Local API server (Express)  ──►  Soroban RPC  ──►  Netie Attest contract (testnet)
                     demo signers: issuer / buyer / supplier                │
                                                                            └─► XLM transfer on settle
```

| Path | Purpose |
|---|---|
| `contracts/attest/src/lib.rs` | Soroban registry contract |
| `contracts/attest/src/test.rs` | Contract unit tests (6) |
| `contracts/wasm/netie_attest.wasm` | Built contract (hash matches the deployed wasm) |
| `src/extract.js` | Invoice field and line-item extraction, arithmetic checks |
| `src/canonical.js` | Canonical record and SHA-256 fingerprint |
| `src/stellar.js` | Testnet RPC/Horizon access, contract calls, demo accounts |
| `server.js` | Express API + static web app |
| `public/` | Web app (Workspace, Verify, Registry) |
| `samples/` | Sample invoices: Malaysian tax invoice, Bahasa Melayu invoice, USD services invoice (PDF + text) |
| `scripts/e2e.mjs` | End-to-end testnet test |
| `deployments/` | Deployment record and latest e2e results |

## How to run

Requirements: Node.js 20 or newer and internet access to Stellar testnet. `pdftotext` (poppler-utils) is recommended for PDFs; without it the app falls back to `pdf-parse`, which still extracts fields but may miss line items. No API keys or secrets are needed.

```bash
npm install
npm start
```

Then open http://localhost:8787.

On first start the server creates three testnet demo accounts (issuer, buyer, supplier), funds them with Friendbot, and stores them in `.data/demo-keys.json` (git-ignored). To use your own testnet keys, set `ISSUER_SECRET`, `BUYER_SECRET`, `SUPPLIER_SECRET`. Other optional variables: `PORT` (default 8787), `ATTEST_CONTRACT_ID`, `STELLAR_RPC_URL`, `STELLAR_HORIZON_URL`.

Try it:
1. Click **Malaysian tax invoice (PDF)**. Review the extracted fields and checks.
2. Click **Attest on Stellar testnet** (if this exact record was attested before, the app shows the existing on-chain record instead).
3. Click **Approve as buyer**, then **Settle to supplier**.
4. Open **Verify**, pick the same sample: *Verified*. In **Tamper test**, change the total: *Not found on-chain*.

### Tests

```bash
npm test          # 8 unit tests: extraction, checks, canonical digest
npm run e2e       # 26 checks against Stellar testnet (server must be running)
```

Contract tests (needs Rust 1.91+ with the `wasm32v1-none` target):

```bash
npm run contract:test    # 6 tests
npm run contract:build   # rebuild contracts/wasm/netie_attest.wasm
```

Deploy your own copy:

```bash
stellar keys generate my-deployer --network testnet --fund
stellar contract deploy --wasm contracts/wasm/netie_attest.wasm --source my-deployer --network testnet
# then start with ATTEST_CONTRACT_ID=<new id>
```

## What is finished and what is not

Finished and working on testnet:
- PDF and text extraction for the sample invoice layouts, with checks and editable fields.
- Canonical fingerprint, identical for the PDF and text versions of the same invoice.
- Soroban contract with attest, approve, settle (with XLM transfer), revoke, get, verify, count.
- Web app with Workspace, Verify (including tamper test) and Registry views.
- Unit tests, contract tests and a testnet end-to-end run.

Not done yet, stated plainly:
- **Extraction is rule-based, not an LLM.** It handles labelled invoices in English and Malay with common layouts. Netie's document products do AI extraction; this demo keeps extraction deterministic so judges can run it with no keys. The output shape is designed so an AI extractor can replace it.
- **Demo signing is server-side.** The three roles are testnet accounts held by the local server. Wallet signing (for example with a browser wallet) is not wired in yet.
- **Settlement amount is entered in XLM** for the demo. It is not converted from the invoice currency, and no stablecoin is used yet.
- **No public hosted link yet.** Run it locally with the steps above.
- Scanned (image-only) PDFs are not supported; the PDF needs a text layer.

## License

MIT. See [LICENSE](LICENSE).
