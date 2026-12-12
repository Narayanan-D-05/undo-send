use cardano/address.{Address, Credential}

pub type SendDatum {
  /// Who may cancel (key or script).
  sender: Credential,
  /// Cancel and Refund pay here.
  sender_addr: Address,
  /// Who may claim (key or script).
  recipient: Credential,
  /// Claim pays here.
  recipient_addr: Address,
  /// POSIX ms. A claim must be valid entirely after this.
  claim_opens_at: Int,
  /// POSIX ms. Claim only before it, Refund only after it.
  expires_at: Int,
  /// The claim then needs the sender's trust receipt as a reference input.
  trusted: Bool,
  /// blake2b_256 of an off-chain memo.
  memo_hash: Option<ByteArray>,
  /// Tags the output that settles this send.
  send_id: ByteArray,
}

pub type SendRedeemer {
  Claim { out_ix: Int }
  Cancel { out_ix: Int }
  Refund { out_ix: Int }
}

pub type MintRedeemer {
  /// Mint one "send" tag into each new send output.
  Create
  /// Burn tags and receipts, and mint the receipt a claim earns.
  Settle
}
