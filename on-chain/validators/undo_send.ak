use aiken/collection/dict
use aiken/fuzz
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto
use aiken/interval
use aiken/math
use aiken/primitive/bytearray
use cardano/address.{Address, Credential, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Spend, Transaction,
}
use contracts_library/authorization.{is_authorized}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use protocol_settings.{UndoParams, UndoSettings}
use us/types.{Cancel, Claim, Create, MintRedeemer, Refund, SendDatum, SendRedeemer,
  Settle}

// One script is both the escrow (spend) and the token policy (mint), so the
// policy id is the script hash. It mints two kinds of token:
//
//   "send"             one per send UTxO, only with the sender's authorization.
//                      It proves the datum's `sender` really created the send.
//   28-byte receipts   "this recipient claimed from this sender", minted when
//                      an untrusted send carrying a "send" tag is claimed.
//
// Without the tag anyone could create a send naming a victim as sender, claim
// it, and plant a trust receipt for their own address in the victim's wallet.

pub const send_tag = "send"

// Ceilings the Settings owner cannot exceed, so that changing Settings can
// never drain sends already locked.
pub const max_fee_bps = 100

pub const max_fee_min_lovelace = 2_000_000

pub const max_keeper_tip = 1_000_000

validator undo_send(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  spend(
    datum: Option<Data>,
    redeemer: SendRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(raw) = datum
    expect d: SendDatum = raw
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    let own_cred = own.output.address.payment_credential
    expect Script(own_hash) = own_cred
    // One send per transaction: no output can satisfy two spends.
    expect [_] =
      list.filter(
        tx.inputs,
        fn(i) { i.output.address.payment_credential == own_cred },
      )
    // The tag is burned, never carried out to authenticate another UTxO.
    let tags = assets.quantity_of(own.output.value, own_hash, send_tag)
    expect assets.quantity_of(tx.mint, own_hash, send_tag) == 0 - tags
    let locked = assets.add(own.output.value, own_hash, send_tag, 0 - tags)

    when redeemer is {
      Claim { out_ix } -> {
        let p =
          protocol_settings.read(tx, settings_policy, settings_token_name)
        let fee = fee_value(locked, p)
        and {
          !p.pause_new_claims,
          is_authorized(d.recipient, tx.extra_signatories, tx.withdrawals),
          d.recipient_addr.payment_credential == d.recipient,
          interval.is_entirely_after(tx.validity_range, d.claim_opens_at),
          interval.is_entirely_before(tx.validity_range, d.expires_at),
          !d.trusted || has_receipt(tx.reference_inputs, own_hash, d),
          pays(tx, out_ix, d.recipient_addr, d.send_id, minus(locked, fee)),
          // The fee goes to other outputs than the recipient's, even if the
          // treasury is the recipient.
          covers(paid_to(without(tx.outputs, out_ix), p.treasury, d.send_id), fee),
        }
      }
      Cancel { out_ix } -> {
        expect is_authorized(d.sender, tx.extra_signatories, tx.withdrawals)
        pays(tx, out_ix, d.sender_addr, d.send_id, locked)
      }
      Refund { out_ix } -> {
        let p =
          protocol_settings.read(tx, settings_policy, settings_token_name)
        let tip = math.clamp(p.keeper_tip_lovelace, 0, max_keeper_tip)
        and {
          interval.is_entirely_after(tx.validity_range, d.expires_at),
          pays(
            tx,
            out_ix,
            d.sender_addr,
            d.send_id,
            assets.add(locked, assets.ada_policy_id, assets.ada_asset_name, 0 - tip),
          ),
        }
      }
    }
  }

  mint(redeemer: MintRedeemer, policy_id: PolicyId, tx: Transaction) {
    let minted = dict.to_pairs(assets.tokens(tx.mint, policy_id))
    when redeemer is {
      Create -> {
        expect [Pair(name, count)] = minted
        let tagged =
          list.filter(
            tx.outputs,
            fn(o) { assets.quantity_of(o.value, policy_id, send_tag) > 0 },
          )
        and {
          name == send_tag,
          count > 0,
          list.length(tagged) == count,
          list.all(tagged, fn(o) { valid_send(o, policy_id, tx) }),
        }
      }
      Settle ->
        list.all(
          minted,
          fn(pair) {
            let Pair(name, quantity) = pair
            if name == send_tag {
              quantity < 0
            } else {
              quantity < 0 || quantity == 1 && earned(name, policy_id, tx)
            }
          },
        )
    }
  }

  else(_) {
    fail
  }
}

pub fn receipt_name(sender: Credential, recipient: Credential) -> AssetName {
  crypto.blake2b_224(
    bytearray.concat(credential_hash(sender), credential_hash(recipient)),
  )
}

fn credential_hash(credential: Credential) -> ByteArray {
  when credential is {
    VerificationKey(hash) -> hash
    Script(hash) -> hash
  }
}

/// A new send output: one tag, a well-formed datum, authorized by its sender.
fn valid_send(o: Output, policy_id: PolicyId, tx: Transaction) -> Bool {
  expect InlineDatum(raw) = o.datum
  expect d: SendDatum = raw
  and {
    o.address.payment_credential == Script(policy_id),
    assets.quantity_of(o.value, policy_id, send_tag) == 1,
    d.sender_addr.payment_credential == d.sender,
    d.recipient_addr.payment_credential == d.recipient,
    is_authorized(d.sender, tx.extra_signatories, tx.withdrawals),
  }
}

/// Is receipt `name` earned by a claim of an untrusted, tagged send here, and
/// delivered to that send's sender?
fn earned(name: AssetName, policy_id: PolicyId, tx: Transaction) -> Bool {
  list.any(
    tx.inputs,
    fn(i) {
      if i.output.address.payment_credential != Script(policy_id) || assets.quantity_of(
        i.output.value,
        policy_id,
        send_tag,
      ) != 1 {
        False
      } else {
        expect InlineDatum(raw) = i.output.datum
        expect d: SendDatum = raw
        expect Some(data) =
          pairs.get_first(tx.redeemers, Spend(i.output_reference))
        expect redeemer: SendRedeemer = data
        let claimed =
          when redeemer is {
            Claim { .. } -> True
            _ -> False
          }
        and {
          claimed,
          !d.trusted,
          name == receipt_name(d.sender, d.recipient),
          list.any(
            tx.outputs,
            fn(o) {
              o.address == d.sender_addr && assets.quantity_of(
                o.value,
                policy_id,
                name,
              ) == 1
            },
          ),
        }
      }
    },
  )
}

/// The sender still holds the receipt for this recipient.
fn has_receipt(
  reference_inputs: List<Input>,
  policy_id: PolicyId,
  d: SendDatum,
) -> Bool {
  let name = receipt_name(d.sender, d.recipient)
  list.any(
    reference_inputs,
    fn(i) {
      i.output.address.payment_credential == d.sender && assets.quantity_of(
        i.output.value,
        policy_id,
        name,
      ) > 0
    },
  )
}

/// ADA-only sends pay the fee in ADA, rounded up. Sends carrying tokens pay it
/// in each token, rounded down, so an NFT is never taken and the min-ADA is
/// left untouched.
fn fee_value(locked: Assets, p: UndoParams) -> Assets {
  let bps = math.clamp(p.fee_bps, 0, max_fee_bps)
  let tokens =
    list.filter(
      assets.flatten(locked),
      fn(t) { t.1st != assets.ada_policy_id },
    )
  when tokens is {
    [] -> {
      let amount = assets.lovelace_of(locked)
      let floor = math.clamp(p.fee_min_lovelace, 0, max_fee_min_lovelace)
      assets.from_lovelace(
        math.min(amount, math.max(floor, ( amount * bps + 9999 ) / 10000)),
      )
    }
    _ ->
      list.foldl(
        tokens,
        assets.zero,
        fn(t, acc) { assets.add(acc, t.1st, t.2nd, t.3rd * bps / 10000) },
      )
  }
}

fn minus(a: Assets, b: Assets) -> Assets {
  assets.merge(a, assets.negate(b))
}

fn covers(have: Assets, need: Assets) -> Bool {
  list.all(
    assets.flatten(need),
    fn(t) { assets.quantity_of(have, t.1st, t.2nd) >= t.3rd },
  )
}

fn tagged_with(o: Output, send_id: ByteArray) -> Bool {
  let tag: Data = send_id
  o.datum == InlineDatum(tag)
}

fn pays(
  tx: Transaction,
  out_ix: Int,
  address: Address,
  send_id: ByteArray,
  need: Assets,
) -> Bool {
  expect Some(o) = list.at(tx.outputs, out_ix)
  and {
    o.address == address,
    tagged_with(o, send_id),
    covers(o.value, need),
  }
}

fn without(outputs: List<Output>, index: Int) -> List<Output> {
  list.concat(list.take(outputs, index), list.drop(outputs, index + 1))
}

fn paid_to(
  outputs: List<Output>,
  address: Address,
  send_id: ByteArray,
) -> Assets {
  list.foldl(
    outputs,
    assets.zero,
    fn(o, acc) {
      if o.address == address && tagged_with(o, send_id) {
        assets.merge(acc, o.value)
      } else {
        acc
      }
    },
  )
}

// ---------------------------------- TESTS ------------------------------------
//
// Each test runs the compiled handlers on a full transaction. A `fail_` test
// changes exactly one thing from the passing transaction above it.

const test_settings_policy =
  #"11111111111111111111111111111111111111111111111111111111"

const own = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const sender_hash = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const recipient_hash =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const stranger_hash =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const treasury_hash =
  #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

const nft_policy = #"99999999999999999999999999999999999999999999999999999999"

const opens = 1000

const expires = 5000

fn addr(hash: ByteArray) -> Address {
  address.from_verification_key(hash)
}

fn params() -> UndoParams {
  UndoParams {
    pause_new_claims: False,
    min_untrusted_delay_ms: 600_000,
    max_expiry_ms: 2_592_000_000,
    min_expiry_ms: 3_600_000,
    fee_bps: 10,
    fee_min_lovelace: 0,
    treasury: addr(treasury_hash),
    keeper_tip_lovelace: 200_000,
  }
}

fn datum() -> SendDatum {
  SendDatum {
    sender: VerificationKey(sender_hash),
    sender_addr: addr(sender_hash),
    recipient: VerificationKey(recipient_hash),
    recipient_addr: addr(recipient_hash),
    claim_opens_at: opens,
    expires_at: expires,
    trusted: False,
    memo_hash: None,
    send_id: "send-1",
  }
}

fn ref(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: index,
  }
}

fn utxo(index: Int, address: Address, value: Assets, d: Option<Data>) -> Input {
  Input {
    output_reference: ref(index),
    output: Output {
      address,
      value,
      datum: when d is {
        Some(data) -> InlineDatum(data)
        None -> transaction.NoDatum
      },
      reference_script: None,
    },
  }
}

fn ada(amount: Int) -> Assets {
  assets.from_lovelace(amount)
}

fn with_tag(value: Assets) -> Assets {
  assets.add(value, own, send_tag, 1)
}

fn send_input(d: SendDatum, value: Assets) -> Input {
  let data: Data = d
  utxo(0, address.from_script(own), with_tag(value), Some(data))
}

fn settings_input(p: UndoParams) -> Input {
  let current: Data = UndoSettings { params: p }
  let data: Data =
    SettingsDatum {
      current,
      next: None,
      next_apply: None,
    }
  utxo(
    9,
    address.from_script(test_settings_policy),
    ada(2_000_000) |> assets.add(test_settings_policy, "settings", 1),
    Some(data),
  )
}

fn paid(address: Address, value: Assets, send_id: ByteArray) -> Output {
  let tag: Data = send_id
  Output { address, value, datum: InlineDatum(tag), reference_script: None }
}

/// The ledger's shape: lower bound inclusive, upper bound exclusive.
fn during(from: Int, to: Int) -> interval.Interval {
  interval.Interval {
    lower_bound: interval.IntervalBound {
      bound_type: interval.Finite(from),
      is_inclusive: True,
    },
    upper_bound: interval.IntervalBound {
      bound_type: interval.Finite(to),
      is_inclusive: False,
    },
  }
}

fn run(d: SendDatum, redeemer: SendRedeemer, tx: Transaction) -> Bool {
  let data: Data = d
  undo_send.spend(
    test_settings_policy,
    "settings",
    Some(data),
    redeemer,
    ref(0),
    tx,
  )
}

fn run_mint(redeemer: MintRedeemer, tx: Transaction) -> Bool {
  undo_send.mint(test_settings_policy, "settings", redeemer, own, tx)
}

const burn_tag = -1

// ---- claim

/// 100 ADA to a first-time recipient at 10 bps: 0.1 ADA fee.
fn claim_tx(d: SendDatum, p: UndoParams) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [send_input(d, ada(100_000_000))],
    reference_inputs: [settings_input(p)],
    outputs: [
      paid(d.recipient_addr, ada(99_900_000), d.send_id),
      paid(p.treasury, ada(100_000), d.send_id),
    ],
    mint: assets.from_asset(own, send_tag, burn_tag),
    extra_signatories: [recipient_hash],
    validity_range: during(2000, 3000),
  }
}

fn claim(tx: Transaction) -> Bool {
  run(datum(), Claim { out_ix: 0 }, tx)
}

fn base_claim() -> Transaction {
  claim_tx(datum(), params())
}

test claim_within_window_pays_recipient_minus_fee() {
  claim(base_claim())
}

test claim_on_the_exact_window_edges() {
  claim(
    Transaction { ..base_claim(), validity_range: during(opens + 1, expires) },
  )
}

test fail_claim_at_opening_instant() fail {
  claim(Transaction { ..base_claim(), validity_range: during(opens, 3000) })
}

test fail_claim_before_opening() fail {
  claim(Transaction { ..base_claim(), validity_range: during(500, 900) })
}

test fail_claim_reaching_past_expiry() fail {
  claim(
    Transaction { ..base_claim(), validity_range: during(2000, expires + 1) },
  )
}

test fail_claim_without_validity_range() fail {
  claim(Transaction { ..base_claim(), validity_range: interval.everything })
}

test fail_claim_signed_by_someone_else() fail {
  claim(Transaction { ..base_claim(), extra_signatories: [stranger_hash] })
}

test fail_claim_paying_another_address() fail {
  claim(
    Transaction {
      ..base_claim(),
      outputs: [
        paid(addr(stranger_hash), ada(99_900_000), "send-1"),
        paid(addr(treasury_hash), ada(100_000), "send-1"),
      ],
    },
  )
}

test fail_claim_underpaying_by_one_lovelace() fail {
  claim(
    Transaction {
      ..base_claim(),
      outputs: [
        paid(addr(recipient_hash), ada(99_899_999), "send-1"),
        paid(addr(treasury_hash), ada(100_000), "send-1"),
      ],
    },
  )
}

test fail_claim_without_fee_output() fail {
  claim(
    Transaction {
      ..base_claim(),
      outputs: [paid(addr(recipient_hash), ada(99_900_000), "send-1")],
    },
  )
}

test fail_claim_with_untagged_fee_output() fail {
  claim(
    Transaction {
      ..base_claim(),
      outputs: [
        paid(addr(recipient_hash), ada(99_900_000), "send-1"),
        paid(addr(treasury_hash), ada(100_000), "other"),
      ],
    },
  )
}

test fail_claim_with_untagged_payment() fail {
  claim(
    Transaction {
      ..base_claim(),
      outputs: [
        paid(addr(recipient_hash), ada(99_900_000), "other"),
        paid(addr(treasury_hash), ada(100_000), "send-1"),
      ],
    },
  )
}

test fail_claim_when_paused() fail {
  claim(
    claim_tx(datum(), UndoParams { ..params(), pause_new_claims: True }),
  )
}

test fail_claim_without_settings_reference() fail {
  claim(Transaction { ..base_claim(), reference_inputs: [] })
}

test fail_two_sends_in_one_transaction() fail {
  let d: Data = datum()
  let second =
    utxo(1, address.from_script(own), with_tag(ada(100_000_000)), Some(d))
  claim(
    Transaction {
      ..base_claim(),
      inputs: [send_input(datum(), ada(100_000_000)), second],
      mint: assets.from_asset(own, send_tag, -2),
    },
  )
}

test fail_claim_keeping_the_tag() fail {
  claim(Transaction { ..base_claim(), mint: assets.zero })
}

test fail_claim_when_recipient_address_is_not_the_recipient() fail {
  let d = SendDatum { ..datum(), recipient_addr: addr(stranger_hash) }
  run(d, Claim { out_ix: 0 }, claim_tx(d, params()))
}

test treasury_as_recipient_still_needs_its_own_fee_output() fail {
  let p = UndoParams { ..params(), treasury: addr(recipient_hash) }
  claim(
    Transaction {
      ..claim_tx(datum(), p),
      outputs: [paid(addr(recipient_hash), ada(99_900_000), "send-1")],
    },
  )
}

// ---- trusted recipients

fn receipt() -> AssetName {
  receipt_name(
    VerificationKey(sender_hash),
    VerificationKey(recipient_hash),
  )
}

fn trusted_claim(reference: List<Input>) -> Bool {
  let d = SendDatum { ..datum(), trusted: True }
  let tx = claim_tx(d, params())
  run(
    d,
    Claim { out_ix: 0 },
    Transaction {
      ..tx,
      reference_inputs: list.concat(tx.reference_inputs, reference),
    },
  )
}

fn receipt_held_by(holder: ByteArray) -> Input {
  utxo(
    5,
    addr(holder),
    ada(1_200_000) |> assets.add(own, receipt(), 1),
    None,
  )
}

test trusted_claim_with_the_senders_receipt() {
  trusted_claim([receipt_held_by(sender_hash)])
}

test fail_trusted_claim_without_receipt() fail {
  trusted_claim([])
}

test fail_trusted_claim_with_receipt_the_sender_no_longer_holds() fail {
  trusted_claim([receipt_held_by(stranger_hash)])
}

// ---- script recipient (withdraw-0)

fn script_claim(withdrawals: Pairs<Credential, Int>) -> Bool {
  let d =
    SendDatum {
      ..datum(),
      recipient: Script(stranger_hash),
      recipient_addr: address.from_script(stranger_hash),
    }
  run(
    d,
    Claim { out_ix: 0 },
    Transaction { ..claim_tx(d, params()), extra_signatories: [], withdrawals },
  )
}

test script_recipient_claims_by_withdrawing_zero() {
  script_claim([Pair(Script(stranger_hash), 0)])
}

test fail_script_recipient_without_withdrawal() fail {
  script_claim([])
}

// ---- fees

fn value_claim(
  p: UndoParams,
  locked: Assets,
  to_recipient: Assets,
  to_treasury: Assets,
) -> Bool {
  claim(
    Transaction {
      ..claim_tx(datum(), p),
      inputs: [send_input(datum(), locked)],
      outputs: [
        paid(addr(recipient_hash), to_recipient, "send-1"),
        paid(addr(treasury_hash), to_treasury, "send-1"),
      ],
    },
  )
}

fn tokens(quantity: Int) -> Assets {
  ada(1_500_000) |> assets.add(nft_policy, "usdm", quantity)
}

test token_fee_comes_from_the_token_and_keeps_min_ada() {
  value_claim(
    params(),
    tokens(10_000),
    tokens(9_990),
    assets.from_asset(nft_policy, "usdm", 10),
  )
}

test an_nft_is_never_taken_as_fee() {
  value_claim(params(), tokens(1), tokens(1), assets.zero)
}

test fail_claim_short_of_tokens() fail {
  value_claim(
    params(),
    tokens(10_000),
    tokens(9_989),
    assets.from_asset(nft_policy, "usdm", 11),
  )
}

test fee_bps_is_capped_at_one_percent() {
  value_claim(
    UndoParams { ..params(), fee_bps: 10_000 },
    ada(100_000_000),
    ada(99_000_000),
    ada(1_000_000),
  )
}

test minimum_fee_is_capped() {
  value_claim(
    UndoParams { ..params(), fee_min_lovelace: 100_000_000 },
    ada(100_000_000),
    ada(98_000_000),
    ada(2_000_000),
  )
}

test fee_rounds_up_for_ada() {
  value_claim(
    params(),
    ada(10_000_001),
    ada(9_990_000),
    ada(10_001),
  )
}

// ---- cancel

fn cancel_tx(signer: ByteArray, to: Address, value: Assets) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [send_input(datum(), ada(100_000_000))],
    outputs: [paid(to, value, "send-1")],
    mint: assets.from_asset(own, send_tag, burn_tag),
    extra_signatories: [signer],
  }
}

fn cancel(tx: Transaction) -> Bool {
  run(datum(), Cancel { out_ix: 0 }, tx)
}

test cancel_by_sender_needs_no_settings_and_no_time() {
  cancel(cancel_tx(sender_hash, addr(sender_hash), ada(100_000_000)))
}

test cancel_by_sender_when_paused() {
  let tx = cancel_tx(sender_hash, addr(sender_hash), ada(100_000_000))
  cancel(
    Transaction {
      ..tx,
      reference_inputs: [
        settings_input(UndoParams { ..params(), pause_new_claims: True }),
      ],
    },
  )
}

test fail_cancel_by_recipient() fail {
  cancel(cancel_tx(recipient_hash, addr(sender_hash), ada(100_000_000)))
}

test fail_cancel_to_another_address() fail {
  cancel(cancel_tx(sender_hash, addr(stranger_hash), ada(100_000_000)))
}

test fail_cancel_short_payment() fail {
  cancel(cancel_tx(sender_hash, addr(sender_hash), ada(99_999_999)))
}

// ---- refund

fn refund(p: UndoParams, locked: Assets, returned: Assets, from: Int) -> Bool {
  run(
    datum(),
    Refund { out_ix: 0 },
    Transaction {
      ..transaction.placeholder,
      inputs: [send_input(datum(), locked)],
      reference_inputs: [settings_input(p)],
      outputs: [paid(addr(sender_hash), returned, "send-1")],
      mint: assets.from_asset(own, send_tag, burn_tag),
      validity_range: during(from, from + 1000),
    },
  )
}

test refund_by_anyone_after_expiry_keeping_the_tip() {
  refund(params(), ada(100_000_000), ada(99_800_000), expires + 1)
}

test refund_when_paused() {
  refund(
    UndoParams { ..params(), pause_new_claims: True },
    ada(100_000_000),
    ada(99_800_000),
    expires + 1,
  )
}

test fail_refund_at_expiry() fail {
  refund(params(), ada(100_000_000), ada(100_000_000), expires)
}

test fail_refund_before_expiry() fail {
  refund(params(), ada(100_000_000), ada(100_000_000), 2000)
}

test fail_refund_tip_above_setting() fail {
  refund(params(), ada(100_000_000), ada(99_799_999), expires + 1)
}

test fail_refund_tip_above_the_hard_cap() fail {
  refund(
    UndoParams { ..params(), keeper_tip_lovelace: 100_000_000 },
    ada(100_000_000),
    ada(98_999_999),
    expires + 1,
  )
}

test fail_refund_keeper_taking_a_token() fail {
  refund(params(), tokens(5), tokens(4), expires + 1)
}

// ---- creating sends

fn send_output(d: SendDatum, value: Assets) -> Output {
  let data: Data = d
  Output {
    address: address.from_script(own),
    value,
    datum: InlineDatum(data),
    reference_script: None,
  }
}

fn create(outputs: List<Output>, count: Int, signer: ByteArray) -> Bool {
  run_mint(
    Create,
    Transaction {
      ..transaction.placeholder,
      outputs,
      mint: assets.from_asset(own, send_tag, count),
      extra_signatories: [signer],
    },
  )
}

fn good_output() -> Output {
  send_output(datum(), with_tag(ada(5_000_000)))
}

test create_one_send() {
  create([good_output()], 1, sender_hash)
}

test create_a_batch() {
  create([good_output(), good_output()], 2, sender_hash)
}

test fail_create_naming_a_sender_who_did_not_sign() fail {
  create([good_output()], 1, stranger_hash)
}

test fail_create_with_two_tags_in_one_output() fail {
  create(
    [send_output(datum(), assets.add(ada(5_000_000), own, send_tag, 2))],
    2,
    sender_hash,
  )
}

test fail_create_sending_a_tag_elsewhere() fail {
  create(
    [Output { ..good_output(), address: addr(sender_hash) }],
    1,
    sender_hash,
  )
}

test fail_create_minting_an_extra_tag() fail {
  create([good_output()], 2, sender_hash)
}

test fail_create_with_mismatched_refund_address() fail {
  let d = SendDatum { ..datum(), sender_addr: addr(stranger_hash) }
  create([send_output(d, with_tag(ada(5_000_000)))], 1, sender_hash)
}

// ---- trust receipts

fn redeemer_data(r: SendRedeemer) -> Data {
  let data: Data = r
  data
}

fn receipt_tx(
  input: Input,
  redeemer: SendRedeemer,
  holder: ByteArray,
  quantity: Int,
) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [input],
    outputs: [
      Output {
        address: addr(holder),
        value: ada(1_200_000) |> assets.add(own, receipt(), quantity),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    mint: assets.from_asset(own, receipt(), quantity)
      |> assets.add(own, send_tag, burn_tag),
    redeemers: [Pair(Spend(ref(0)), redeemer_data(redeemer))],
  }
}

fn tagged_send() -> Input {
  send_input(datum(), ada(100_000_000))
}

test claim_earns_the_sender_a_receipt() {
  run_mint(
    Settle,
    receipt_tx(tagged_send(), Claim { out_ix: 0 }, sender_hash, 1),
  )
}

test fail_receipt_from_a_send_the_sender_never_authorized() fail {
  let d: Data = datum()
  let forged =
    utxo(0, address.from_script(own), ada(100_000_000), Some(d))
  let tx = receipt_tx(forged, Claim { out_ix: 0 }, sender_hash, 1)
  run_mint(
    Settle,
    Transaction { ..tx, mint: assets.from_asset(own, receipt(), 1) },
  )
}

test fail_receipt_on_cancel() fail {
  run_mint(
    Settle,
    receipt_tx(tagged_send(), Cancel { out_ix: 0 }, sender_hash, 1),
  )
}

test fail_receipt_for_a_trusted_send() fail {
  let d = SendDatum { ..datum(), trusted: True }
  run_mint(
    Settle,
    receipt_tx(
      send_input(d, ada(100_000_000)),
      Claim { out_ix: 0 },
      sender_hash,
      1,
    ),
  )
}

test fail_receipt_delivered_to_someone_else() fail {
  run_mint(
    Settle,
    receipt_tx(tagged_send(), Claim { out_ix: 0 }, stranger_hash, 1),
  )
}

test fail_two_receipts_at_once() fail {
  run_mint(
    Settle,
    receipt_tx(tagged_send(), Claim { out_ix: 0 }, sender_hash, 2),
  )
}

test fail_minting_tags_while_settling() fail {
  run_mint(
    Settle,
    Transaction {
      ..transaction.placeholder,
      mint: assets.from_asset(own, send_tag, 1),
    },
  )
}

test holder_may_burn_a_receipt() {
  run_mint(
    Settle,
    Transaction {
      ..transaction.placeholder,
      mint: assets.from_asset(own, receipt(), -1),
    },
  )
}

// ---- property: which actions are open at which time

test time_windows_are_exact(
  window via fuzz.tuple(
    fuzz.int_between(0, 7000),
    fuzz.int_between(1, 2000),
  ),
) {
  let (from, width) = window
  let to = from + width
  let claimed =
    claim(Transaction { ..base_claim(), validity_range: during(from, to) })
  let refunded =
    refund(params(), ada(100_000_000), ada(100_000_000), from)
  and {
    claimed == ( from > opens && to <= expires ),
    refunded == ( from > expires ),
  }
}

test outputs_never_below_value_minus_fee(
  amounts via fuzz.tuple(
    fuzz.int_between(1_000_000, 1_000_000_000),
    fuzz.int_between(0, 100),
  ),
) {
  let (locked, bps) = amounts
  let fee = ( locked * bps + 9999 ) / 10000
  let p = UndoParams { ..params(), fee_bps: bps }
  and {
    value_claim(p, ada(locked), ada(locked - fee), ada(fee)),
    !value_claim(p, ada(locked), ada(locked - fee - 1), ada(fee)),
  }
}
