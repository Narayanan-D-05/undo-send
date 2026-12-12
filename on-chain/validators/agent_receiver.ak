use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Credential, Script}
use cardano/transaction.{OutputReference, Transaction, placeholder}

// An example "agent wallet" that can receive an Undo Send: a script whose
// operator key decides. `undo_send` asks a script recipient to approve a claim
// by withdrawing zero from it (contracts-library `authorization`), so this is
// where a real agent would put its own policy: spending limits, an allow list
// of senders, a second signer.

validator agent_receiver(owner: VerificationKeyHash) {
  /// Approves a claim made to this agent. Its stake credential must be
  /// registered once before the first withdrawal.
  withdraw(_redeemer: Data, _account: Credential, tx: Transaction) {
    list.has(tx.extra_signatories, owner)
  }

  /// Lets the operator move claimed funds on.
  spend(
    _datum: Option<Data>,
    _redeemer: Data,
    _own_ref: OutputReference,
    tx: Transaction,
  ) {
    list.has(tx.extra_signatories, owner)
  }

  else(_) {
    fail
  }
}

const test_owner = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const test_stranger =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

fn signed_by(key: VerificationKeyHash) -> Transaction {
  Transaction { ..placeholder, extra_signatories: [key] }
}

fn approves(tx: Transaction) -> Bool {
  agent_receiver.withdraw(test_owner, Void, Script(""), tx)
}

fn spends(tx: Transaction) -> Bool {
  agent_receiver.spend(
    test_owner,
    None,
    Void,
    OutputReference { transaction_id: "", output_index: 0 },
    tx,
  )
}

test owner_approves_a_claim() {
  approves(signed_by(test_owner))
}

test fail_stranger_approves_a_claim() fail {
  approves(signed_by(test_stranger))
}

test owner_moves_claimed_funds() {
  spends(signed_by(test_owner))
}

test fail_stranger_moves_claimed_funds() fail {
  spends(signed_by(test_stranger))
}
