// Stellar testnet receipts: every paid-tier call settles a tiny testnet
// payment whose memo carries a hash of the call record, so anyone can audit
// "this agent spent X on model Y" on-chain. Testnet only — no real funds.
//
// Honesty rules enforced here:
// - A receipt is only marked "onchain" after Horizon accepts the tx.
// - If the network is unreachable the receipt stays "queued" in a local
//   outbox and the dashboard labels it as not yet on-chain. We never
//   fabricate a tx hash.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  Asset, BASE_FEE, Horizon, Keypair, Memo, Networks, Operation, TransactionBuilder,
} from "@stellar/stellar-sdk";

export const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";

export function callHash(call) {
  return createHash("sha256")
    .update(JSON.stringify({
      id: call.id, tier: call.tierId, model: call.model,
      costUsd: call.costUsd, ts: call.ts,
    }))
    .digest("hex");
}

/** Load the local testnet keypair from .env, or create + persist one. */
export function loadOrCreateKeypair(envPath) {
  if (process.env.STELLAR_TESTNET_SECRET) {
    return Keypair.fromSecret(process.env.STELLAR_TESTNET_SECRET);
  }
  if (existsSync(envPath)) {
    const m = readFileSync(envPath, "utf8").match(/^STELLAR_TESTNET_SECRET=(.+)$/m);
    if (m) return Keypair.fromSecret(m[1].trim());
  }
  const kp = Keypair.random();
  writeFileSync(envPath, `STELLAR_TESTNET_SECRET=${kp.secret()}\n`, { mode: 0o600 });
  return kp;
}

export async function ensureFunded(publicKey, fetchFn = fetch) {
  const server = new Horizon.Server(HORIZON_TESTNET);
  try {
    await server.loadAccount(publicKey);
    return { funded: true, already: true };
  } catch (e) {
    if (e?.response?.status !== 404) throw e;
  }
  const resp = await fetchFn(`${FRIENDBOT}?addr=${encodeURIComponent(publicKey)}`);
  if (!resp.ok) throw new Error(`Friendbot HTTP ${resp.status}`);
  return { funded: true, already: false };
}

/**
 * Send a 0.0001 XLM testnet payment to self with the call hash in the memo.
 * Returns { status:"onchain", txHash, explorerUrl } or throws on failure —
 * callers queue the receipt instead of pretending it landed.
 */
export async function sendReceipt(keypair, call) {
  const server = new Horizon.Server(HORIZON_TESTNET);
  const account = await server.loadAccount(keypair.publicKey());
  const hash = callHash(call);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.payment({
      destination: keypair.publicKey(),
      asset: Asset.native(),
      amount: "0.0001",
    }))
    .addMemo(Memo.hash(Buffer.from(hash, "hex")))
    .setTimeout(60)
    .build();
  tx.sign(keypair);
  const res = await server.submitTransaction(tx);
  return {
    status: "onchain",
    txHash: res.hash,
    callHash: hash,
    explorerUrl: `https://stellar.expert/explorer/testnet/tx/${res.hash}`,
  };
}
