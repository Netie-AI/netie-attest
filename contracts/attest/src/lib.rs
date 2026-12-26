#![no_std]
//! Netie Attest — on-chain audit registry for AI-extracted invoices and documents.
//!
//! A document is reduced to a canonical record off-chain (see ../../src/canonical.js).
//! Only its SHA-256 digest, plus a few non-sensitive summary fields, is written here.
//! Anyone can later recompute the digest from the document and check it against the ledger.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN, Env,
    String,
};

/// ~30 days of ledgers (5 s per ledger).
const TTL_THRESHOLD: u32 = 17_280 * 7;
const TTL_EXTEND: u32 = 17_280 * 30;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// Attestation keyed by document digest.
    Doc(BytesN<32>),
    /// Total number of attestations written.
    Count,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    /// Digest recorded by the issuer.
    Attested = 0,
    /// Buyer approved the attested record.
    Approved = 1,
    /// Payment released to the supplier through this contract.
    Settled = 2,
    /// Issuer withdrew the attestation.
    Revoked = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Attestation {
    pub issuer: Address,
    pub doc_hash: BytesN<32>,
    /// Human invoice number, e.g. "INV-2026-0042".
    pub invoice_no: String,
    /// ISO 4217 currency of the invoice, e.g. "MYR".
    pub currency: String,
    /// Invoice total in minor units (cents / sen).
    pub amount_minor: i128,
    /// Ledger sequence when the digest was first recorded.
    pub attested_ledger: u32,
    /// Ledger close time (unix seconds) when the digest was first recorded.
    pub attested_at: u64,
    pub status: Status,
    pub approver: Option<Address>,
    pub payer: Option<Address>,
    pub payee: Option<Address>,
    pub token: Option<Address>,
    /// Amount moved on settlement, in the token's smallest unit (stroops for XLM).
    pub settled_amount: i128,
    pub settled_ledger: u32,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyAttested = 1,
    NotFound = 2,
    InvalidAmount = 3,
    WrongStatus = 4,
    NotIssuer = 5,
}

#[contractevent]
pub struct Attested {
    #[topic]
    pub doc_hash: BytesN<32>,
    pub issuer: Address,
    pub invoice_no: String,
}

#[contractevent]
pub struct Approved {
    #[topic]
    pub doc_hash: BytesN<32>,
    pub approver: Address,
}

#[contractevent]
pub struct Settled {
    #[topic]
    pub doc_hash: BytesN<32>,
    pub payer: Address,
    pub payee: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Revoked {
    #[topic]
    pub doc_hash: BytesN<32>,
    pub issuer: Address,
}

fn load(env: &Env, doc_hash: &BytesN<32>) -> Result<Attestation, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Doc(doc_hash.clone()))
        .ok_or(Error::NotFound)
}

fn save(env: &Env, a: &Attestation) {
    let key = DataKey::Doc(a.doc_hash.clone());
    env.storage().persistent().set(&key, a);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
}

#[contract]
pub struct AttestRegistry;

#[contractimpl]
impl AttestRegistry {
    /// Record the digest of an extracted document. Fails if the same digest was already recorded.
    pub fn attest(
        env: Env,
        issuer: Address,
        doc_hash: BytesN<32>,
        invoice_no: String,
        currency: String,
        amount_minor: i128,
    ) -> Result<Attestation, Error> {
        issuer.require_auth();
        if amount_minor <= 0 {
            return Err(Error::InvalidAmount);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::Doc(doc_hash.clone()))
        {
            return Err(Error::AlreadyAttested);
        }
        let a = Attestation {
            issuer: issuer.clone(),
            doc_hash: doc_hash.clone(),
            invoice_no: invoice_no.clone(),
            currency,
            amount_minor,
            attested_ledger: env.ledger().sequence(),
            attested_at: env.ledger().timestamp(),
            status: Status::Attested,
            approver: None,
            payer: None,
            payee: None,
            token: None,
            settled_amount: 0,
            settled_ledger: 0,
        };
        save(&env, &a);
        let count: u32 = env.storage().instance().get(&DataKey::Count).unwrap_or(0);
        env.storage().instance().set(&DataKey::Count, &(count + 1));
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        Attested {
            doc_hash,
            issuer,
            invoice_no,
        }
        .publish(&env);
        Ok(a)
    }

    /// Buyer signs off on an attested record before payment.
    pub fn approve(env: Env, approver: Address, doc_hash: BytesN<32>) -> Result<Attestation, Error> {
        approver.require_auth();
        let mut a = load(&env, &doc_hash)?;
        if a.status != Status::Attested {
            return Err(Error::WrongStatus);
        }
        a.status = Status::Approved;
        a.approver = Some(approver.clone());
        save(&env, &a);
        Approved { doc_hash, approver }.publish(&env);
        Ok(a)
    }

    /// Release payment for an approved record. The transfer and the status change
    /// happen in the same transaction, so a settled record always has a matching payment.
    pub fn settle(
        env: Env,
        payer: Address,
        payee: Address,
        doc_hash: BytesN<32>,
        token: Address,
        amount: i128,
    ) -> Result<Attestation, Error> {
        payer.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut a = load(&env, &doc_hash)?;
        if a.status != Status::Approved {
            return Err(Error::WrongStatus);
        }
        token::Client::new(&env, &token).transfer(&payer, &payee, &amount);
        a.status = Status::Settled;
        a.payer = Some(payer.clone());
        a.payee = Some(payee.clone());
        a.token = Some(token);
        a.settled_amount = amount;
        a.settled_ledger = env.ledger().sequence();
        save(&env, &a);
        Settled {
            doc_hash,
            payer,
            payee,
            amount,
        }
        .publish(&env);
        Ok(a)
    }

    /// Issuer withdraws a record that has not been settled.
    pub fn revoke(env: Env, issuer: Address, doc_hash: BytesN<32>) -> Result<Attestation, Error> {
        issuer.require_auth();
        let mut a = load(&env, &doc_hash)?;
        if a.issuer != issuer {
            return Err(Error::NotIssuer);
        }
        if a.status == Status::Settled || a.status == Status::Revoked {
            return Err(Error::WrongStatus);
        }
        a.status = Status::Revoked;
        save(&env, &a);
        Revoked { doc_hash, issuer }.publish(&env);
        Ok(a)
    }

    /// Read one attestation. Returns NotFound if the digest was never recorded.
    pub fn get(env: Env, doc_hash: BytesN<32>) -> Result<Attestation, Error> {
        load(&env, &doc_hash)
    }

    /// True when the digest is recorded and not revoked.
    pub fn verify(env: Env, doc_hash: BytesN<32>) -> bool {
        match load(&env, &doc_hash) {
            Ok(a) => a.status != Status::Revoked,
            Err(_) => false,
        }
    }

    /// Number of attestations ever written.
    pub fn count(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Count).unwrap_or(0)
    }
}

#[cfg(test)]
mod test;
