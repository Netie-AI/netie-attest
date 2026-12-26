// Stellar testnet access for the Netie Attest registry.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as StellarSdk from "@stellar/stellar-sdk";

const { Keypair, Networks, TransactionBuilder, Operation, Address, rpc, Horizon, nativeToScVal, scValToNative, Asset } = StellarSdk;

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const RPC_URL = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
export const HORIZON_URL = process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const FRIENDBOT = "https://friendbot.stellar.org";

const deployment = JSON.parse(fs.readFileSync(path.join(ROOT, "deployments", "testnet.json"), "utf8"));
export const CONTRACT_ID = process.env.ATTEST_CONTRACT_ID || deployment.contract_id;
export const NATIVE_SAC = Asset.native().contractId(NETWORK_PASSPHRASE);

export const server = new rpc.Server(RPC_URL);
export const horizon = new Horizon.Server(HORIZON_URL);

export const STATUS = ["attested", "approved", "settled", "revoked"];

const DATA_DIR = path.join(ROOT, ".data");
const KEYS_FILE = path.join(DATA_DIR, "demo-keys.json");
export const ROLES = ["issuer", "buyer", "supplier"];

export function explorerTx(hash) {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
export function explorerContract(id = CONTRACT_ID) {
  return `https://stellar.expert/explorer/testnet/contract/${id}`;
}
export function explorerAccount(id) {
  return `https://stellar.expert/explorer/testnet/account/${id}`;
}

async function friendbot(pub) {
  const res = await fetch(`${FRIENDBOT}?addr=${encodeURIComponent(pub)}`);
  if (!res.ok && res.status !== 400) throw new Error(`friendbot failed: ${res.status}`);
}

async function accountExists(pub) {
  try {
    await horizon.loadAccount(pub);
    return true;
  } catch {
    return false;
  }
}

/**
 * Demo identities (issuer, buyer, supplier). Keys are generated on first run and
 * kept in .data/ (git-ignored). They are testnet-only throwaway keys.
 * Set ISSUER_SECRET / BUYER_SECRET / SUPPLIER_SECRET to use your own.
 */
export async function loadDemoAccounts() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let stored = {};
  if (fs.existsSync(KEYS_FILE)) stored = JSON.parse(fs.readFileSync(KEYS_FILE, "utf8"));
  const out = {};
  let changed = false;
  for (const role of ROLES) {
    const envSecret = process.env[`${role.toUpperCase()}_SECRET`];
    let secret = envSecret || stored[role];
    if (!secret) {
      secret = Keypair.random().secret();
      stored[role] = secret;
      changed = true;
    }
    const kp = Keypair.fromSecret(secret);
    if (!(await accountExists(kp.publicKey()))) await friendbot(kp.publicKey());
    out[role] = kp;
  }
  if (changed) fs.writeFileSync(KEYS_FILE, JSON.stringify(stored, null, 2), { mode: 0o600 });
  return out;
}

export async function xlmBalance(pub) {
  try {
    const acc = await horizon.loadAccount(pub);
    const b = acc.balances.find((x) => x.asset_type === "native");
    return b ? b.balance : "0";
  } catch {
    return null;
  }
}

let clientPromise = null;
async function baseClient() {
  if (!clientPromise) {
    clientPromise = StellarSdk.contract.Client.from({
      contractId: CONTRACT_ID,
      rpcUrl: RPC_URL,
      networkPassphrase: NETWORK_PASSPHRASE,
    });
  }
  return clientPromise;
}

/** Read-only simulation of a contract call. */
export async function readCall(method, args = {}) {
  const client = await baseClient();
  const tx = await client[method](args);
  return tx.result;
}

function decodeAttestation(a) {
  if (!a) return null;
  const n = scValToNative(a) ?? a;
  const statusIdx = typeof n.status === "number" ? n.status : Number(n.status);
  return {
    issuer: n.issuer,
    doc_hash: Buffer.from(n.doc_hash).toString("hex"),
    invoice_no: n.invoice_no,
    currency: n.currency,
    amount_minor: Number(n.amount_minor),
    attested_ledger: Number(n.attested_ledger),
    attested_at: Number(n.attested_at),
    status: STATUS[statusIdx] ?? String(n.status),
    approver: n.approver ?? null,
    payer: n.payer ?? null,
    payee: n.payee ?? null,
    token: n.token ?? null,
    settled_amount_stroops: n.settled_amount != null ? n.settled_amount.toString() : "0",
    settled_ledger: Number(n.settled_ledger ?? 0),
  };
}

export async function getAttestation(docHashHex) {
  const r = await readCall("get", { doc_hash: Buffer.from(docHashHex, "hex") });
  // Contract returns Result<Attestation, Error>; the SDK wraps it in Ok/Err.
  if (r && typeof r.isErr === "function") return r.isErr() ? null : decodeAttestation(r.unwrap());
  return decodeAttestation(r);
}

export async function registryCount() {
  const r = await readCall("count", {});
  return Number(r);
}

function txInfo(sent) {
  const hash = sent.sendTransactionResponse?.hash || sent.getTransactionResponse?.txHash || null;
  const ledger = sent.getTransactionResponse?.ledger ?? null;
  return { tx_hash: hash, ledger, explorer: hash ? explorerTx(hash) : null };
}

/** Invoke a state-changing contract method signed by `signer`. */
export async function writeCall(method, args, signer) {
  const client = await StellarSdk.contract.Client.from({
    contractId: CONTRACT_ID,
    rpcUrl: RPC_URL,
    networkPassphrase: NETWORK_PASSPHRASE,
    publicKey: signer.publicKey(),
    signTransaction: async (xdr) => {
      const tx = TransactionBuilder.fromXDR(xdr, NETWORK_PASSPHRASE);
      tx.sign(signer);
      return { signedTxXdr: tx.toXDR(), signerAddress: signer.publicKey() };
    },
  });
  const tx = await client[method](args);
  const sent = await tx.signAndSend();
  let result = sent.result;
  if (result && typeof result === "object" && "unwrap" in result && typeof result.unwrap === "function") result = result.unwrap();
  return { ...txInfo(sent), attestation: decodeAttestation(result) };
}

export async function attest({ issuer, docHashHex, invoiceNo, currency, amountMinor }) {
  return writeCall(
    "attest",
    {
      issuer: issuer.publicKey(),
      doc_hash: Buffer.from(docHashHex, "hex"),
      invoice_no: invoiceNo,
      currency,
      amount_minor: BigInt(amountMinor),
    },
    issuer,
  );
}

export async function approve({ approver, docHashHex }) {
  return writeCall("approve", { approver: approver.publicKey(), doc_hash: Buffer.from(docHashHex, "hex") }, approver);
}

export async function settle({ payer, payee, docHashHex, stroops }) {
  return writeCall(
    "settle",
    {
      payer: payer.publicKey(),
      payee: payee.publicKey(),
      doc_hash: Buffer.from(docHashHex, "hex"),
      token: NATIVE_SAC,
      amount: BigInt(stroops),
    },
    payer,
  );
}

export async function revoke({ issuer, docHashHex }) {
  return writeCall("revoke", { issuer: issuer.publicKey(), doc_hash: Buffer.from(docHashHex, "hex") }, issuer);
}

export function isHex32(s) {
  return typeof s === "string" && /^[0-9a-f]{64}$/i.test(s);
}

export { Keypair, Address, nativeToScVal };
