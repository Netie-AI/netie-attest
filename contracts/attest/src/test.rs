use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, String,
};

fn setup() -> (Env, AttestRegistryClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(AttestRegistry, ());
    let client = AttestRegistryClient::new(&env, &id);
    let issuer = Address::generate(&env);
    (env, client, issuer)
}

fn hash(env: &Env, b: u8) -> BytesN<32> {
    BytesN::from_array(env, &[b; 32])
}

fn attest(env: &Env, c: &AttestRegistryClient, issuer: &Address, h: &BytesN<32>) -> Attestation {
    c.attest(
        issuer,
        h,
        &String::from_str(env, "INV-2026-0042"),
        &String::from_str(env, "MYR"),
        &12_345_00,
    )
}

#[test]
fn attest_records_digest_and_counts() {
    let (env, c, issuer) = setup();
    env.ledger().set_sequence_number(100);
    let h = hash(&env, 1);
    let a = attest(&env, &c, &issuer, &h);
    assert_eq!(a.status, Status::Attested);
    assert_eq!(a.attested_ledger, 100);
    assert_eq!(a.amount_minor, 1_234_500);
    assert!(c.verify(&h));
    assert_eq!(c.count(), 1);
    assert_eq!(c.get(&h), a);
}

#[test]
fn unknown_digest_does_not_verify() {
    let (env, c, _) = setup();
    let h = hash(&env, 9);
    assert!(!c.verify(&h));
    assert_eq!(c.try_get(&h), Err(Ok(Error::NotFound)));
}

#[test]
fn duplicate_digest_is_rejected() {
    let (env, c, issuer) = setup();
    let h = hash(&env, 2);
    attest(&env, &c, &issuer, &h);
    let again = c.try_attest(
        &issuer,
        &h,
        &String::from_str(&env, "INV-2026-0042"),
        &String::from_str(&env, "MYR"),
        &1,
    );
    assert_eq!(again, Err(Ok(Error::AlreadyAttested)));
    assert_eq!(c.count(), 1);
}

#[test]
fn zero_amount_is_rejected() {
    let (env, c, issuer) = setup();
    let r = c.try_attest(
        &issuer,
        &hash(&env, 3),
        &String::from_str(&env, "X"),
        &String::from_str(&env, "MYR"),
        &0,
    );
    assert_eq!(r, Err(Ok(Error::InvalidAmount)));
}

#[test]
fn settle_requires_approval_then_moves_funds() {
    let (env, c, issuer) = setup();
    let h = hash(&env, 4);
    attest(&env, &c, &issuer, &h);

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token = sac.address();
    let payer = Address::generate(&env);
    let payee = Address::generate(&env);
    StellarAssetClient::new(&env, &token).mint(&payer, &1_000_0000000);

    // Not approved yet.
    assert_eq!(
        c.try_settle(&payer, &payee, &h, &token, &50_0000000),
        Err(Ok(Error::WrongStatus))
    );

    let buyer = Address::generate(&env);
    let a = c.approve(&buyer, &h);
    assert_eq!(a.status, Status::Approved);
    assert_eq!(a.approver, Some(buyer));

    let s = c.settle(&payer, &payee, &h, &token, &50_0000000);
    assert_eq!(s.status, Status::Settled);
    assert_eq!(s.settled_amount, 50_0000000);
    let tok = TokenClient::new(&env, &token);
    assert_eq!(tok.balance(&payee), 50_0000000);
    assert_eq!(tok.balance(&payer), 950_0000000);

    // Cannot settle twice.
    assert_eq!(
        c.try_settle(&payer, &payee, &h, &token, &1),
        Err(Ok(Error::WrongStatus))
    );
}

#[test]
fn only_issuer_can_revoke_and_revoked_fails_verify() {
    let (env, c, issuer) = setup();
    let h = hash(&env, 5);
    attest(&env, &c, &issuer, &h);
    let stranger = Address::generate(&env);
    assert_eq!(c.try_revoke(&stranger, &h), Err(Ok(Error::NotIssuer)));
    let r = c.revoke(&issuer, &h);
    assert_eq!(r.status, Status::Revoked);
    assert!(!c.verify(&h));
    // A revoked record cannot be approved.
    assert_eq!(
        c.try_approve(&Address::generate(&env), &h),
        Err(Ok(Error::WrongStatus))
    );
}
