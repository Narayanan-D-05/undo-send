use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}

// This module only *reads* the Settings UTxO. The Settings validator itself
// ships precompiled in `@contracts-library/meshjs`, which the off-chain
// component uses to deploy and update it.

pub type UndoParams {
  /// Pauses claims only. Cancel and Refund are never blocked.
  pause_new_claims: Bool,
  /// Cancel window for first-time recipients (applied by the SDK at creation).
  min_untrusted_delay_ms: Int,
  max_expiry_ms: Int,
  min_expiry_ms: Int,
  /// Protocol fee on claim, in basis points. The validator caps it.
  fee_bps: Int,
  /// Floor for the fee on ADA-only sends. The validator caps it.
  fee_min_lovelace: Int,
  treasury: Address,
  /// Most lovelace a refund keeper may keep. The validator caps it.
  keeper_tip_lovelace: Int,
}

/// Single-field wrapper, the shape the library's `settings_typed` requires.
pub type UndoSettings {
  params: UndoParams,
}

/// Read the params from the reference input holding the settings NFT.
pub fn read(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> UndoParams {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect settings: UndoSettings = datum.current
  settings.params
}
