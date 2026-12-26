# DoraHacks submission text — Stellar Hacks: Full Orbit

Paste these into the BUIDL form. Nothing here has been submitted.

## Project name
Netie Attest

## Tagline (one line)
Turn an extracted invoice into a record anyone can check, approve and pay against on Stellar.

## Track
Default Track (the only track)

## Sector / tags
Payments, Real-world business, Audit, Invoicing, Soroban

## Description

### The problem
More and more invoices are read by software before anyone books them. Once the numbers leave the document, nobody downstream can prove they were not changed. A supplier invoice can be edited after approval and paid at the wrong amount. An auditor or lender checking a receivable has to trust a spreadsheet. Buyer and supplier keep separate copies, and disputes turn into email threads.

### The solution
Netie Attest gives every reviewed invoice a fingerprint on Stellar.

1. Upload an invoice (PDF or text, English or Malay). Fields and line items are extracted, and the arithmetic is checked: line maths, line items vs subtotal, subtotal + tax vs total. Any field can be corrected before attesting.
2. The reviewed record is normalised into one canonical form and hashed with SHA-256. The same record always gives the same fingerprint; changing one cent changes it completely.
3. The issuer attests the fingerprint on a Soroban registry contract, together with the invoice number, currency and total. The document itself never goes on-chain.
4. The buyer approves the attested record. Settlement then moves XLM from buyer to supplier through the contract and marks the record settled in the same transaction, so a settled record always has a matching payment.
5. Anyone can verify later: upload the document again, and the app re-extracts, re-hashes and looks it up on-chain. The answer is Verified, Not found (never attested, or changed since), or Revoked. A built-in tamper test shows a changed total failing verification.

### Who it is for
Small and medium businesses that send and receive invoices, accounting firms and auditors, and lenders or invoice-finance providers who buy receivables and need to know an invoice was not altered or financed twice. With e-invoicing becoming mandatory in phases in Malaysia, more invoices are structured data, which makes a cheap public proof of "this is the record that was approved" practical.

### Stellar integration
- Soroban smart contract (Rust) deployed on Stellar testnet: `CBW5JWDF5NHKABLY7YY4F6HMV4KU6COEYJDJ7IBSW3R7Z7ZSZKBRC6LF`
- Contract functions: attest, approve, settle, revoke, get, verify, count. Status flow: attested → approved → settled, or revoked.
- settle() calls the native XLM Stellar Asset Contract to pay the supplier, and updates the record in the same transaction.
- Auth: each write requires the signature of the issuer, buyer or payer (require_auth). Only the original issuer can revoke.
- Events for every state change, keyed by the document fingerprint.
- The web app talks to Soroban RPC and Horizon through the Stellar SDK.

### Tech stack
Rust + soroban-sdk 25.3 (contract), Node.js + Express (API), Stellar SDK for JavaScript 17 (Soroban RPC, Horizon), plain HTML/CSS/JS web app, pdftotext / pdf-parse for PDF text.

### What's finished and what isn't
Finished: extraction and checks for the sample layouts, canonical fingerprinting, the full contract lifecycle on testnet, the web app (Workspace, Verify, Registry), unit tests, contract tests and a 26-check end-to-end testnet run.
Not finished: extraction is rule-based rather than AI in this demo (kept deterministic so it runs with no keys); the three demo roles are signed server-side with testnet keys rather than a browser wallet; settlement is entered in XLM rather than a stablecoin; no hosted live link yet.

## Links
- GitHub: https://github.com/Netie-AI/netie-attest
- Demo video (75 s): https://github.com/Netie-AI/netie-attest/releases/download/v1.0.0/netie_attest_demo.mp4
- Contract: https://stellar.expert/explorer/testnet/contract/CBW5JWDF5NHKABLY7YY4F6HMV4KU6COEYJDJ7IBSW3R7Z7ZSZKBRC6LF

## On-chain proof (testnet)
- Wasm upload: 21947a67099f2ff97fd2f724b22e7d302f383a8b9cdd670637bb8447bd45a44e
- Deploy: 0c0d733a0dea7dae26e2ad2ee29b483c8965367fa990339b18f3172ee0b41cc8
- Attest: dff8155da08a197b45e7a9bf5f92fe3b061b08e3c28192d99f6752da03bfb448
- Approve: 699e986aa55bbde146000fcd0a5c0103a5b85ddcd5fb500e7ce211be0b694657
- Settle: 2c3fb1f0fb8d243e62a13ac8659566388a78445d0e9ec7e0f96889058989565e
- Revoke: 40a85e3f4983de18a24d031d0e38d0febf494fa89a36f11211fe9b5934295c33
