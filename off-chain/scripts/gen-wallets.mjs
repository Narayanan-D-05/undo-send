// Creates throwaway Preprod test wallets in .env.local (gitignored). Never
// overwrites an existing file: it only prints the addresses in it. Phrases are
// never printed.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { MeshWallet } from "@meshsdk/core";

const ROLES = ["SENDER", "RECIPIENT", "POISONER", "KEEPER", "TREASURY"];
const file = new URL("../.env.local", import.meta.url);

if (!existsSync(file)) {
  const lines = [
    "# Throwaway Preprod test wallets. Gitignored: never commit this file.",
    "# Paste your Preprod project id from https://blockfrost.io after the =",
    "BLOCKFROST_PROJECT_ID=",
    ...ROLES.map((role) => `${role}_MNEMONIC="${[MeshWallet.brew()].flat().join(" ")}"`),
  ];
  writeFileSync(file, `${lines.join("\n")}\n`, { mode: 0o600 });
}

const text = readFileSync(file, "utf-8");
for (const role of ROLES) {
  const words = text.match(new RegExp(`^${role}_MNEMONIC="([^"]+)"`, "m"))?.[1];
  if (!words) continue;
  const wallet = new MeshWallet({
    networkId: 0,
    key: { type: "mnemonic", words: words.split(" ") },
  });
  await wallet.init();
  console.log(`${role.padEnd(9)} ${await wallet.getChangeAddress()}`);
}
