# Demo video brief — Netie Attest (Stellar Hacks: Full Orbit)

For: Content Studio
Length: 75 seconds (keep between 60 and 90)
Format: 1920×1080, 30 fps, screen recording of the real app, optional light captions
App: http://localhost:8787 (run `npm start` in `/workspace/money/stellar_hacks_netie`)
Reference screenshots: `docs/screens/`

## Before recording

1. Start the app: `npm start`. Check the green "Stellar testnet" dot top right.
2. Use a **fresh invoice** so the attest button is live. `samples/invoice_demo_video.pdf` (invoice INV-2026-0107) is prepared for this; upload it with **browse**. If a record was already attested, the app shows the existing on-chain record and disables Attest, which is correct behaviour but a weaker shot. If the demo video sample has already been attested in a rehearsal, make a new one by copying `samples/invoice_my_en.txt`, changing the invoice number, and converting it with `soffice --headless --convert-to pdf <file>`.
3. Browser zoom 100%, hide bookmarks bar, full screen.
4. Have these tabs ready: the app, and the contract page https://stellar.expert/explorer/testnet/contract/CBW5JWDF5NHKABLY7YY4F6HMV4KU6COEYJDJ7IBSW3R7Z7ZSZKBRC6LF

Do not show: terminal windows with keys, the `.data/` folder, any employer name or logo.

## Script and shot list

| Time | Screen / UI state | Action on screen | Voiceover |
|---|---|---|---|
| 0:00–0:06 | Title card: "Netie Attest" + "Verifiable invoice records on Stellar" | Logo animates in | "An invoice gets read by software, approved, and paid. But once the numbers leave the page, who can prove they weren't changed?" |
| 0:06–0:12 | `01_home`: Workspace, empty state, sample buttons | Cursor moves to sample buttons | "Netie Attest puts a fingerprint of every reviewed invoice on Stellar." |
| 0:12–0:22 | `02_extracted`: document on the left, extracted fields, line items, green arithmetic checks | Click **Malaysian tax invoice** (fresh copy). Slow pan down the extracted record: fields with confidence, line items, checks all green | "Upload the invoice. The fields and line items are extracted, and the maths is checked: lines add up to the subtotal, subtotal plus tax equals the total." |
| 0:22–0:28 | Same screen, canonical record and green Record SHA-256 | Highlight the fingerprint | "The reviewed record becomes one fingerprint. Change one cent, and the fingerprint changes completely." |
| 0:28–0:38 | `03_attested`: On-chain record card, status pill "Attested", flow step 1 lit, attest tx in history | Click **Attest on Stellar testnet**. Wait for confirmation. Click the attest tx link, show stellar.expert for 2 seconds, cut back | "One click attests it on Stellar testnet. Only the fingerprint and a short summary go on-chain. The document stays private." |
| 0:38–0:48 | `04_approved` then `05_settled`: status "Approved", then "Settled", all three flow steps lit, Paid by / Paid to / Settled amount rows, three tx links | Click **Approve as buyer**. Then **Settle to supplier** (25 XLM) | "The buyer approves. Then settlement pays the supplier and marks the record settled in the same transaction, so a settled invoice always has a matching payment." |
| 0:48–0:56 | `06_verify_ok`: Verify tab, green "Verified" banner | Open **Verify**, choose the same invoice | "Later, anyone can check it. Upload the document again, and it matches what's on the ledger." |
| 0:56–1:04 | `07_verify_tampered`: Tamper test, total changed to 9,257.28, red "Not found on-chain" | In **Tamper test**, change total 3,257.28 → 9,257.28, click **Verify altered record** | "Change the total, and verification fails. The altered record simply isn't on-chain." |
| 1:04–1:10 | `08_registry`: Registry table with statuses, then contract page on stellar.expert | Open **Registry**, then cut to the contract on stellar.expert | "Every record, its status, and every transaction can be checked publicly." |
| 1:10–1:15 | End card: "Netie Attest" · contract ID `CBW5JWDF…C6LF` · "Built on Stellar" | Hold | "Netie Attest. Invoices you can prove, approve and pay on Stellar." |

## On-screen captions (optional, short)
- "Extract + check"
- "SHA-256 fingerprint"
- "Attested on Stellar testnet"
- "Approve → Settle in one transaction"
- "Verified"
- "Tampered → Not found"

## Style notes
- Let the real UI carry it. No mockups.
- Cursor movements slow and deliberate; pause ~1 second on each confirmation.
- Transactions take a few seconds to confirm; trim the wait but keep the status change visible.
- Music: calm, low, no lyrics. Captions large enough to read on a phone.
- Plain business language. Don't mention any employer.

## Facts to keep accurate
- Network is **Stellar testnet**.
- Contract ID: `CBW5JWDF5NHKABLY7YY4F6HMV4KU6COEYJDJ7IBSW3R7Z7ZSZKBRC6LF`
- Extraction in this demo is rule-based. Don't call it "AI" in the voiceover; "extracted" is accurate.
- Settlement in the demo is in test XLM.
