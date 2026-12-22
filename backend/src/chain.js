// Everything that talks to the blockchain.
const fs = require("fs");
const { ethers } = require("ethers");
const config = require("./config");
const { ValidatorNetwork } = require("./consensus");

const participantsConfig = require(config.PARTICIPANTS_FILE);

const ROLES = ["None", "Manufacturer", "Importer", "Inspector", "Shipper", "Bank"];
const STATUSES = ["Created", "ProductionLogged", "QualityPassed", "QualityFailed", "InTransit", "Completed", "Disputed", "Cancelled", "Delivered"];
const ALERT_KINDS = ["QualityFailed", "TemperatureOutOfRange", "HumidityOutOfRange", "PenaltyApplied", "LateDelivery", "Dispute"];

const provider = new ethers.JsonRpcProvider(config.RPC_URL, config.CHAIN_ID, {
  staticNetwork: ethers.Network.from(config.CHAIN_ID),
  batchMaxCount: 1,
  cacheTimeout: -1, // never cache nonce/balance reads: a block can be mined at any moment
});

const validators = new ValidatorNetwork();

// ---- accounts ----------------------------------------------------------------------
const wallets = new Map(); // username -> Wallet (custodial: the backend holds each stakeholder's key)
const users = participantsConfig.map((p) => {
  const wallet = ethers.HDNodeWallet.fromPhrase(config.MNEMONIC, undefined, `m/44'/60'/0'/0/${p.accountIndex}`).connect(provider);
  wallets.set(p.username, wallet);
  return { ...p, address: wallet.address };
});
const userByName = (u) => users.find((x) => x.username === u);
const userByAddress = (a) => users.find((x) => x.address.toLowerCase() === String(a).toLowerCase());

// ---- contract ----------------------------------------------------------------------
let cached = null;
function deployment() {
  if (!fs.existsSync(config.DEPLOYMENT_FILE)) {
    const e = new Error("Smart contract not deployed yet. Start the chain and run: npm run deploy");
    e.status = 503;
    throw e;
  }
  const mtime = fs.statSync(config.DEPLOYMENT_FILE).mtimeMs;
  if (!cached || cached.mtime !== mtime) {
    const d = JSON.parse(fs.readFileSync(config.DEPLOYMENT_FILE, "utf8"));
    cached = { mtime, ...d, iface: new ethers.Interface(d.abi) };
  }
  return cached;
}

const contractFor = (username) => {
  const d = deployment();
  return new ethers.Contract(d.address, d.abi, wallets.get(username));
};

// ---- friendly errors ---------------------------------------------------------------
const ERROR_TEXT = {
  NotOwner: "Only the network administrator can do this.",
  WrongRole: (a) => `Your role (${ROLES[Number(a[1])]}) is not allowed to do this. Required: ${ROLES[Number(a[0])]}.`,
  AccessDenied: (a) => `Access denied by RBAC: your role cannot read ${["order", "production", "quality", "shipment", "payment", "alert"][Number(a[1])]} data.`,
  NoSuchOrder: "That order does not exist.",
  InvalidState: (a) => `Not allowed while the order is "${STATUSES[Number(a[0])]}".`,
  NotPartyToOrder: "You are not a party to this order.",
  InvalidInput: (a) => `Invalid input: ${a[0]}.`,
  TransferFailed: "Payment transfer failed.",
  Reentrancy: "Reentrancy blocked.",
};

const FORBIDDEN = ["WrongRole", "AccessDenied", "NotPartyToOrder", "NotOwner"];

function explain(e) {
  const data = e.data || e.error?.data || e.info?.error?.data;
  if (data && typeof data === "string" && data.startsWith("0x")) {
    try {
      const parsed = deployment().iface.parseError(data);
      if (parsed) {
        const t = ERROR_TEXT[parsed.name];
        return { code: parsed.name, message: typeof t === "function" ? t(parsed.args) : t || parsed.name };
      }
    } catch { /* fall through */ }
  }
  if (e.revert?.name) {
    const t = ERROR_TEXT[e.revert.name];
    return { code: e.revert.name, message: typeof t === "function" ? t(e.revert.args) : t || e.revert.name };
  }
  return { code: "ERROR", message: e.shortMessage || e.message };
}

// ---- sending transactions through the validator quorum ------------------------------
/**
 * 1. every online validator dry-runs the call
 * 2. needs sum(votes) >= 2f + 1
 * 3. only then is the transaction broadcast and mined
 */
async function send(username, method, args = [], overrides = {}) {
  const contract = contractFor(username);
  const simulate = () => contract[method].staticCall(...args, overrides);
  const consensus = await validators.validate(simulate);

  if (!consensus.accepted) {
    const base = consensus.honestError ? explain(consensus.honestError) : { code: "NO_QUORUM", message: "Consensus not reached (too many validators offline or faulty)." };
    const err = new Error(base.message);
    err.status = FORBIDDEN.includes(base.code) ? 403 : 422;
    err.code = base.code;
    err.consensus = consensus;
    throw err;
  }

  const tx = await contract[method](...args, overrides);
  const receipt = await tx.wait();
  return {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    consensus: { accepted: true, valid: consensus.valid, quorum: consensus.quorum, f: consensus.f, N: consensus.N, votes: consensus.votes },
    receipt,
  };
}

// ---- helpers for (de)serialising on-chain values ------------------------------------
const dec = (x) => Number(x) / 10; // fixed point, one decimal
const enc = (x) => BigInt(Math.round(Number(x) * 10));
const eth = (wei) => ethers.formatEther(wei);

function shapeOrder(o) {
  const t = o.terms;
  return {
    id: Number(o.id),
    importer: o.importer,
    importerName: userByAddress(o.importer)?.label,
    manufacturer: t.manufacturer,
    manufacturerName: userByAddress(t.manufacturer)?.label,
    shipper: t.shipper,
    shipperName: userByAddress(t.shipper)?.label,
    quantityKg: Number(t.quantityKg),
    quality: { min: dec(t.qMin), max: dec(t.qMax) },
    temperature: { min: dec(t.tMin), max: dec(t.tMax) },
    humidity: { min: dec(t.hMin), max: dec(t.hMax) },
    dueDate: new Date(Number(t.dueDate) * 1000).toISOString(),
    shipperSharePercent: Number(t.shipperShareBps) / 100,
    penaltyPerMinuteEth: eth(t.penaltyPerMinute),
    escrowEth: eth(o.escrow),
    status: STATUSES[Number(o.status)],
    qCheck: o.qCheck ? 1 : 0,
    dConfirm: o.dConfirm ? 1 : 0,
    createdAt: new Date(Number(o.createdAt) * 1000).toISOString(),
    outOfRangeMinutes: Number(o.outOfRangeMinutes),
    deliveredLate: o.deliveredLate,
  };
}

const shapeReading = (r) => ({
  temperature: dec(r.temperature),
  humidity: dec(r.humidity),
  location: r.location,
  durationMinutes: Number(r.durationMinutes),
  recordedAt: new Date(Number(r.recordedAt) * 1000).toISOString(),
  violation: r.violation,
});

const shapeAlert = (a) => ({
  kind: ALERT_KINDS[Number(a.kind)],
  message: a.message,
  at: new Date(Number(a.createdAt) * 1000).toISOString(),
});

const shapePayment = (p) => ({
  escrowEth: eth(p.escrow),
  penaltyEth: eth(p.penalty),
  paidManufacturerEth: eth(p.paidManufacturer),
  paidShipperEth: eth(p.paidShipper),
  refundedImporterEth: eth(p.refundedImporter),
  released: p.released,
});

module.exports = {
  provider, validators, users, userByName, userByAddress, contractFor, deployment, send, explain,
  ALERT_KINDS, dec, enc, eth,
  shapeOrder, shapeReading, shapeAlert, shapePayment,
};
