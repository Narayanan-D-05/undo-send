# Undo Send

Funds are locked at a script and then leave it in exactly one of three ways:
the recipient **claims** them, the sender **cancels**, or after expiry anyone
**refunds** them to the sender.

## Actors

| Actor | May |
|---|---|
| Sender (key or script credential) | create, cancel at any time, revoke trust |
| Recipient (key or script credential) | claim inside the window |
| Keeper (anyone) | refund after expiry, keeping a bounded ADA tip |
| Settings admin | change parameters; pause claims |

## One script

`undo_send(settings_policy, settings_token_name)` is both the spend validator
and the minting policy, so the policy id equals the script hash. It mints:

- `send`: one tag per send UTxO, only with the datum sender's authorization.
  Without it anyone could name a victim as sender. The SDK ignores untagged
  UTxOs, and they never earn a trust receipt.
- **receipts**, named `blake2b_224(sender_hash ++ recipient_hash)`: minted when
  an untrusted, tagged send is claimed, and delivered to the sender's address.

## Datum

`sender`, `sender_addr`, `recipient`, `recipient_addr`, `claim_opens_at`,
`expires_at`, `trusted`, `memo_hash`, `send_id`. Times are POSIX ms.

## Spending rules

All actions: inline datum; exactly one `undo_send` input per transaction; the
input's `send` tag is burned; the output at `out_ix` carries `send_id` as its
inline datum.

| Action | Requires |
|---|---|
| Claim | not paused; recipient authorized; validity entirely after `claim_opens_at` and before `expires_at`; if `trusted`, a reference input at the sender's address holding the receipt; `out_ix` pays `recipient_addr` at least value minus fee; the fee is paid to the treasury in other outputs tagged `send_id` |
| Cancel | sender authorized; `out_ix` pays `sender_addr` at least the value. Reads no Settings, checks no time |
| Refund | validity entirely after `expires_at`; `out_ix` pays `sender_addr` at least the value minus the keeper tip (lovelace only) |

A key credential is authorized by a signature; a script credential by a
withdrawal from it (withdraw-0).

## Fee

ADA-only sends: `max(ceil(amount * bps / 10000), fee_min_lovelace)`.
Sends carrying tokens: `floor(quantity * bps / 10000)` of each token, and the
ADA is untouched.

Ceilings the Settings admin cannot exceed: 100 bps, a 2 ADA minimum fee, a
1 ADA keeper tip.

## Creation rules

On-chain: each tag sits alone in one output at the script, with a well-formed
datum whose addresses match its credentials, authorized by the sender.

Off-chain only (the SDK): expiry within `min_expiry_ms..max_expiry_ms`, and for
an untrusted send a delay of at least `min_untrusted_delay_ms`. These protect
the sender from their own mistake, so the sender is the one applying them.

## Script recipients

The recipient credential may be a script; a claim then needs a withdrawal from
it. `agent_receiver(owner)` is an example: it approves, and lets funds be moved,
only with `owner`'s signature. Its stake credential must be registered once.

## Invariants

1. Funds leave only to the recipient (claim) or the sender (cancel, refund).
2. No claim before `claim_opens_at` or at/after `expires_at`.
3. No refund before `expires_at`.
4. Pause never blocks cancel or refund.
5. Only the recipient can claim; only the sender can cancel.
6. A keeper can never take tokens.
7. A receipt for (sender, recipient) exists only if that sender authorized a
   send which that recipient claimed.
