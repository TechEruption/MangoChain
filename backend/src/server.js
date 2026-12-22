const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { ethers } = require("ethers");

const config = require("./config");
const chain = require("./chain");
const store = require("./store");

const { users, userByName, contractFor, send, explain, provider, validators } = chain;

const app = express();
app.use(cors(config.CORS_ORIGIN ? { origin: config.CORS_ORIGIN.split(",").map((o) => o.trim().replace(/\/$/, "")) } : undefined));
app.use(express.json({ limit: "200kb" }));

// ---------------------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------------------
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const httpError = (status, message) => Object.assign(new Error(message), { status });

function need(body, field, type = "string") {
  const v = body[field];
  if (v === undefined || v === null || String(v).trim() === "") throw httpError(400, `"${field}" is required`);
  if (type === "number") {
    const n = Number(v);
    if (!Number.isFinite(n)) throw httpError(400, `"${field}" must be a number`);
    return n;
  }
  return String(v);
}

// company names typed by the importer replace the generic account names on screen
const named = (o) => {
  const m = store.getMeta(o.id);
  return { ...o, manufacturerName: m.manufacturerName || o.manufacturerName, shipperName: m.shipperName || o.shipperName, meta: m };
};

const orderId = (req) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) throw httpError(400, "invalid order id");
  return n;
};

// password check (scrypt, constant-time compare)
const passwordHash = crypto.scryptSync(config.PASSWORD, "mango-chain-salt", 32);
function passwordOk(pw) {
  const h = crypto.scryptSync(String(pw ?? ""), "mango-chain-salt", 32);
  return crypto.timingSafeEqual(h, passwordHash);
}

function auth(req, _res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return next(httpError(401, "Login required"));
  try {
    const payload = jwt.verify(token, config.JWT_SECRET);
    req.user = userByName(payload.sub);
    if (!req.user) throw new Error("unknown user");
    next();
  } catch {
    next(httpError(401, "Session expired, please log in again"));
  }
}

const adminOnly = (req, _res, next) =>
  req.user.role === "Admin" ? next() : next(httpError(403, "Administrator only"));

const publicUser = (u) => ({ username: u.username, label: u.label, role: u.role, address: u.address });

// ---------------------------------------------------------------------------------------
// auth + directory
// ---------------------------------------------------------------------------------------
app.get("/api/health", wrap(async (_req, res) => {
  let block = null;
  try { block = await provider.getBlockNumber(); } catch { /* chain down */ }
  let deployed = false;
  try { chain.deployment(); deployed = true; } catch { /* not deployed */ }
  res.json({ ok: block !== null && deployed, chainReachable: block !== null, contractDeployed: deployed, block });
}));

app.post("/api/auth/login", wrap(async (req, res) => {
  const u = userByName(String(req.body.username || "").toLowerCase());
  if (!u || !passwordOk(req.body.password)) throw httpError(401, "Wrong username or password");
  const token = jwt.sign({ sub: u.username }, config.JWT_SECRET, { expiresIn: "12h" });
  res.json({ token, user: publicUser(u) });
}));

// RBAC matrix, read live from the contract
app.get("/api/rbac", auth, wrap(async (_req, res) => {
  const c = contractFor("admin");
  const types = ["Order", "Production", "Quality", "Shipment", "Payment", "Alert"];
  const roles = users.filter((u) => u.role !== "Admin");
  const matrix = {};
  for (const r of roles) {
    matrix[r.role] = {};
    for (let d = 0; d < types.length; d++) matrix[r.role][types[d]] = await c.canAccess(r.address, d);
  }
  res.json({ dataTypes: types, matrix });
}));

// ---------------------------------------------------------------------------------------
// orders: read
// ---------------------------------------------------------------------------------------
const isRestricted = (e) => ["AccessDenied", "NotPartyToOrder"].includes(explain(e).code);

async function section(fn) {
  try {
    return { restricted: false, value: await fn() };
  } catch (e) {
    if (isRestricted(e)) return { restricted: true };
    throw e;
  }
}

app.get("/api/orders", auth, wrap(async (req, res) => {
  if (req.user.role === "Admin") return res.json([]);
  const c = contractFor(req.user.username);
  const count = Number(await c.orderCount());
  const out = [];
  for (let id = count; id >= 1; id--) {
    try {
      const o = chain.shapeOrder(await c.getOrder(id));
      out.push(named(o));
    } catch (e) {
      if (!isRestricted(e)) throw e; // not your order: skip
    }
  }
  res.json(out);
}));

app.get("/api/orders/:id", auth, wrap(async (req, res) => {
  const id = orderId(req);
  const c = contractFor(req.user.username);
  const order = named(chain.shapeOrder(await c.getOrder(id)));

  const [prod, qual, ship, alerts, pay, dispute] = await Promise.all([
    section(() => c.getProduction(id)),
    section(() => c.getQuality(id)),
    section(() => c.getReadings(id)),
    section(() => c.getAlerts(id)),
    section(() => c.getPayment(id)),
    section(() => c.getDisputeReason(id)),
  ]);

  let production = prod;
  if (!prod.restricted) {
    const p = prod.value;
    if (Number(p.version) === 0) production = { restricted: false, value: null };
    else {
      const rec = store.latestProduction(id);
      production = {
        restricted: false,
        value: {
          batchId: p.batchId, version: Number(p.version),
          loggedAt: new Date(Number(p.loggedAt) * 1000).toISOString(),
          onChainHash: p.dataHash,
          details: rec?.data ?? null,
          integrity: rec ? (store.hashOf(rec.data) === p.dataHash ? "verified" : "TAMPERED") : "missing",
        },
      };
    }
  }

  let quality = qual;
  if (!qual.restricted) {
    const q = qual.value;
    if (Number(q.checkedAt) === 0) quality = { restricted: false, value: null };
    else {
      const rec = store.latestQuality(id);
      quality = {
        restricted: false,
        value: {
          measured: chain.dec(q.measured), passed: q.passed,
          inspector: q.inspector, inspectorName: chain.userByAddress(q.inspector)?.label,
          checkedAt: new Date(Number(q.checkedAt) * 1000).toISOString(),
          onChainHash: q.reportHash,
          report: rec?.data ?? null,
          integrity: rec ? (store.hashOf(rec.data) === q.reportHash ? "verified" : "TAMPERED") : "missing",
        },
      };
    }
  }

  const shape = (s, f) => (s.restricted ? s : { restricted: false, value: f(s.value) });
  res.json({
    order,
    production,
    quality,
    shipment: shape(ship, (r) => r.map(chain.shapeReading)),
    alerts: shape(alerts, (a) => a.map(chain.shapeAlert)),
    payment: shape(pay, chain.shapePayment),
    disputeReason: dispute.restricted ? null : dispute.value,
  });
}));

// ---------------------------------------------------------------------------------------
// orders: write (each goes through the validator quorum, then the smart contract)
// ---------------------------------------------------------------------------------------
const reply = (res, r, extra = {}) =>
  res.json({ txHash: r.txHash, blockNumber: r.blockNumber, gasUsed: r.gasUsed, consensus: r.consensus, ...extra });

app.post("/api/orders", auth, wrap(async (req, res) => {
  const b = req.body;
  // The typed names are only labels. The order always goes to the Manufacturer and Shipper logins.
  const product = need(b, "product").trim().slice(0, 80);
  const manufacturerName = need(b, "manufacturer").trim().slice(0, 80);
  const shipperName = need(b, "shipper").trim().slice(0, 80);
  const manufacturer = users.find((u) => u.role === "Manufacturer");
  const shipper = users.find((u) => u.role === "Shipper");

  const range = (name) => {
    const r = b[name] || {};
    const min = Number(r.min), max = Number(r.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) throw httpError(400, `"${name}" needs min <= max`);
    return [min, max];
  };
  const [qMin, qMax] = range("quality");
  const [tMin, tMax] = range("temperature");
  const [hMin, hMax] = range("humidity");
  const due = new Date(need(b, "dueDate"));
  if (Number.isNaN(due.getTime())) throw httpError(400, "invalid dueDate");

  let escrow, penalty;
  try {
    escrow = ethers.parseEther(String(need(b, "escrowEth")));
    penalty = ethers.parseEther(String(need(b, "penaltyPerMinuteEth")));
  } catch (e) {
    if (e.status) throw e;
    throw httpError(400, "invalid amount");
  }
  if (escrow <= 0n) throw httpError(400, "the payment must be more than 0");
  if (penalty < 0n) throw httpError(400, "the penalty cannot be negative");

  const sharePercent = need(b, "shipperSharePercent", "number");
  if (sharePercent < 0 || sharePercent > 50) throw httpError(400, "the shipping company's share must be between 0 and 50 %");
  const quantity = need(b, "quantityKg", "number");
  if (quantity <= 0) throw httpError(400, "the quantity must be more than 0");
  const shareBps = Math.round(sharePercent * 100);
  const terms = {
    manufacturer: manufacturer.address,
    shipper: shipper.address,
    quantityKg: BigInt(Math.round(quantity)),
    qMin: chain.enc(qMin), qMax: chain.enc(qMax),
    tMin: chain.enc(tMin), tMax: chain.enc(tMax),
    hMin: chain.enc(hMin), hMax: chain.enc(hMax),
    dueDate: BigInt(Math.floor(due.getTime() / 1000)),
    shipperShareBps: shareBps,
    penaltyPerMinute: penalty,
  };

  const r = await send(req.user.username, "createOrder", [terms], { value: escrow });
  const ev = r.receipt.logs.map((l) => { try { return chain.deployment().iface.parseLog(l); } catch { return null; } })
    .find((l) => l?.name === "OrderCreated");
  const id = Number(ev.args.id);
  store.setMeta(id, { product, manufacturerName, shipperName });
  reply(res, r, { orderId: id });
}));

app.post("/api/orders/:id/production", auth, wrap(async (req, res) => {
  const id = orderId(req);
  const b = req.body;
  const data = {
    batchId: need(b, "batchId"),
    rawMaterialSources: need(b, "rawMaterialSources"),
    process: need(b, "process"),
    prelimQC: String(b.prelimQC || ""),
    notes: String(b.notes || ""),
  };
  const hash = store.hashOf(data);
  const r = await send(req.user.username, "logProduction", [id, data.batchId, hash]);
  store.addProduction(id, data);
  reply(res, r, { dataHash: hash });
}));

app.post("/api/orders/:id/quality", auth, wrap(async (req, res) => {
  const id = orderId(req);
  const b = req.body;
  const measured = need(b, "measured", "number");
  const report = { measured, summary: need(b, "summary"), lab: String(b.lab || ""), notes: String(b.notes || "") };
  const hash = store.hashOf(report);
  const r = await send(req.user.username, "logQuality", [id, chain.enc(measured), hash]);
  store.addQuality(id, report);
  reply(res, r, { reportHash: hash });
}));

app.post("/api/orders/:id/shipment/start", auth, wrap(async (req, res) => {
  reply(res, await send(req.user.username, "startShipment", [orderId(req)]));
}));

// The shipper types in the readings (there is no physical IoT device in this build)
app.post("/api/orders/:id/readings", auth, wrap(async (req, res) => {
  const b = req.body;
  const temperature = need(b, "temperature", "number");
  const humidity = need(b, "humidity", "number");
  const minutes = need(b, "durationMinutes", "number");
  if (!Number.isInteger(minutes) || minutes < 1) throw httpError(400, "durationMinutes must be a whole number >= 1");
  const r = await send(req.user.username, "recordReading",
    [orderId(req), chain.enc(temperature), chain.enc(humidity), String(b.location || "").slice(0, 120), BigInt(minutes)]);
  reply(res, r);
}));

app.post("/api/orders/:id/delivered", auth, wrap(async (req, res) => {
  reply(res, await send(req.user.username, "markDelivered", [orderId(req)]));
}));

app.post("/api/orders/:id/confirm", auth, wrap(async (req, res) => {
  reply(res, await send(req.user.username, "confirmDelivery", [orderId(req)]));
}));

app.post("/api/orders/:id/cancel", auth, wrap(async (req, res) => {
  reply(res, await send(req.user.username, "cancelOrder", [orderId(req)]));
}));

app.post("/api/orders/:id/dispute", auth, wrap(async (req, res) => {
  reply(res, await send(req.user.username, "raiseDispute", [orderId(req), need(req.body, "reason").slice(0, 300)]));
}));

app.post("/api/orders/:id/resolve", auth, wrap(async (req, res) => {
  const refund = req.body.refundImporter === true || req.body.refundImporter === "true";
  reply(res, await send(req.user.username, "resolveDispute", [orderId(req), refund]));
}));

// ---------------------------------------------------------------------------------------
// audit trail (thesis 3.4 "immutable audit trail") and payment transaction records (3.5)
// Built from the contract's event log, then filtered by what the caller's role may see.
// ---------------------------------------------------------------------------------------
const EVENT_TYPE = {
  OrderCreated: 0, ShipmentDelivered: 3, ProductionLogged: 1, QualityLogged: 2, ShipmentStarted: 3, ReadingRecorded: 3,
  AlertRaised: 5, DeliveryConfirmed: 0, PaymentReleased: 4, DisputeRaised: 0, DisputeResolved: 0, OrderCancelled: 0,
};

async function orderEvents(user, id, logsCache) {
  const c = contractFor(user.username);
  await c.getOrder(id); // throws (403) when this user may not see the order
  const allowed = await Promise.all([0, 1, 2, 3, 4, 5].map((d) => c.canAccess(user.address, d)));
  const canPay = allowed[4];
  const logs = logsCache || (await c.queryFilter("*", 0, "latest"));
  const blockTime = new Map();
  const out = [];
  for (const l of logs) {
    if (!l.fragment || !l.fragment.inputs.some((i) => i.name === "id")) continue;
    if (Number(l.args.id) !== id) continue;
    const type = EVENT_TYPE[l.eventName];
    if (type === undefined || !allowed[type]) continue;
    if (!blockTime.has(l.blockNumber)) blockTime.set(l.blockNumber, (await provider.getBlock(l.blockNumber)).timestamp);
    const tx = await l.getTransaction();
    const a = l.args;
    let text = l.eventName, amountEth = null;
    switch (l.eventName) {
      case "OrderCreated":
        text = canPay ? `Order placed. ${chain.eth(a.escrow)} ETH locked in escrow` : "Order placed";
        if (canPay) amountEth = chain.eth(a.escrow);
        break;
      case "ProductionLogged": text = `Production logged: batch ${a.batchId}, version ${a.version}`; break;
      case "QualityLogged": text = `Quality inspection: measured ${chain.dec(a.measured)}, ${a.passed ? "PASSED" : "FAILED"}`; break;
      case "ShipmentStarted": text = "Shipment started"; break;
      case "ShipmentDelivered": text = a.late ? "Shipper marked the goods as delivered (late)" : "Shipper marked the goods as delivered"; break;
      case "ReadingRecorded":
        text = `Reading: ${chain.dec(a.temperature)} °C, ${chain.dec(a.humidity)} % humidity, ${a.violation ? "OUT OF RANGE" : "in range"}`; break;
      case "AlertRaised": text = `Alert (${chain.ALERT_KINDS[Number(a.kind)]}): ${a.message}`; break;
      case "DeliveryConfirmed": text = a.late ? "Delivery confirmed (late)" : "Delivery confirmed"; break;
      case "PaymentReleased":
        text = canPay ? `Payment released: manufacturer ${chain.eth(a.toManufacturer)} ETH, shipper ${chain.eth(a.toShipper)} ETH, importer refund ${chain.eth(a.refundedToImporter)} ETH` : "Payment released";
        if (canPay) amountEth = chain.eth(a.toManufacturer + a.toShipper);
        break;
      case "DisputeRaised": text = `Dispute raised: ${a.reason}`; break;
      case "DisputeResolved": text = a.refundedImporter ? "Dispute resolved: importer refunded" : "Dispute resolved: payment paid out"; break;
      case "OrderCancelled":
        text = canPay ? `Order cancelled. ${chain.eth(a.refunded)} ETH refunded to the importer` : "Order cancelled";
        if (canPay) amountEth = chain.eth(a.refunded);
        break;
    }
    out.push({
      orderId: id, event: l.eventName, text, amountEth,
      by: chain.userByAddress(tx.from)?.label || tx.from,
      at: new Date(blockTime.get(l.blockNumber) * 1000).toISOString(),
      blockNumber: l.blockNumber, txHash: l.transactionHash, logIndex: l.index,
    });
  }
  return out;
}

app.get("/api/orders/:id/audit", auth, wrap(async (req, res) => {
  const events = await orderEvents(req.user, orderId(req));
  res.json(events.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex));
}));

// Payment transaction records (escrow locked / released / refunded) for roles that may see payments
app.get("/api/transactions", auth, wrap(async (req, res) => {
  if (req.user.role === "Admin") return res.json([]);
  const c = contractFor(req.user.username);
  if (!(await c.canAccess(req.user.address, 4))) return res.json({ restricted: true, records: [] });
  const count = Number(await c.orderCount());
  const logs = await c.queryFilter("*", 0, "latest");
  const records = [];
  for (let id = 1; id <= count; id++) {
    try {
      const ev = await orderEvents(req.user, id, logs);
      ev.filter((e) => e.amountEth !== null).forEach((e) => records.push(e));
    } catch (e) {
      if (!isRestricted(e)) throw e;
    }
  }
  records.sort((a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex);
  res.json({ restricted: false, records });
}));

// ---------------------------------------------------------------------------------------
// alerts across all my orders
// ---------------------------------------------------------------------------------------
app.get("/api/alerts", auth, wrap(async (req, res) => {
  if (req.user.role === "Admin") return res.json([]);
  const c = contractFor(req.user.username);
  const count = Number(await c.orderCount());
  const out = [];
  for (let id = 1; id <= count; id++) {
    try {
      const list = await c.getAlerts(id);
      list.forEach((a) => out.push({ orderId: id, ...chain.shapeAlert(a) }));
    } catch (e) {
      if (!isRestricted(e)) throw e;
    }
  }
  out.sort((a, b) => b.at.localeCompare(a.at));
  res.json(out);
}));

// ---------------------------------------------------------------------------------------
// network: validators, accounts, block explorer, ledger verification
// ---------------------------------------------------------------------------------------
app.get("/api/network", auth, wrap(async (_req, res) => {
  const d = chain.deployment();
  const accounts = await Promise.all(users.map(async (u) => ({
    ...publicUser(u), balanceEth: ethers.formatEther(await provider.getBalance(u.address)),
  })));
  res.json({
    chainId: config.CHAIN_ID,
    blockNumber: await provider.getBlockNumber(),
    contract: d.address,
    escrowHeldEth: ethers.formatEther(await provider.getBalance(d.address)),
    validators: validators.status(),
    accounts,
  });
}));

app.post("/api/network/nodes/:index", auth, adminOnly, wrap(async (req, res) => {
  const node = validators.setNode(Number(req.params.index), {
    online: typeof req.body.online === "boolean" ? req.body.online : undefined,
    byzantine: typeof req.body.byzantine === "boolean" ? req.body.byzantine : undefined,
  });
  res.json({ node, validators: validators.status() });
}));

app.post("/api/network/reset", auth, adminOnly, (_req, res) => {
  validators.reset();
  res.json(validators.status());
});

app.get("/api/chain/blocks", auth, wrap(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 15, 50);
  const latest = await provider.getBlockNumber();
  const iface = chain.deployment().iface;
  const blocks = [];
  for (let n = latest; n >= Math.max(0, latest - limit + 1); n--) {
    const b = await provider.getBlock(n, true);
    const txs = (b.prefetchedTransactions || []).map((t) => {
      let method = t.to ? "transfer" : "deploy";
      try { method = iface.parseTransaction({ data: t.data, value: t.value })?.name || method; } catch { /* keep */ }
      return { hash: t.hash, from: t.from, fromName: chain.userByAddress(t.from)?.label, method, valueEth: ethers.formatEther(t.value) };
    });
    blocks.push({ number: b.number, hash: b.hash, parentHash: b.parentHash, timestamp: new Date(b.timestamp * 1000).toISOString(), txs });
  }
  res.json(blocks);
}));

// walks the whole chain and checks every parentHash link
app.get("/api/chain/verify", auth, wrap(async (_req, res) => {
  const latest = await provider.getBlockNumber();
  let prev = null, ok = true, brokenAt = null;
  for (let n = 0; n <= latest; n++) {
    const b = await provider.getBlock(n);
    if (prev && b.parentHash !== prev.hash) { ok = false; brokenAt = n; break; }
    prev = b;
  }
  res.json({ ok, blocksChecked: latest + 1, brokenAt });
}));

// ---------------------------------------------------------------------------------------
// test helpers (admin only): simulate someone editing the off-chain database
// ---------------------------------------------------------------------------------------
app.post("/api/dev/tamper/:id", auth, adminOnly, (req, res) =>
  res.json({ tampered: store.tamperProduction(orderId(req)) }));
app.post("/api/dev/restore/:id", auth, adminOnly, (req, res) =>
  res.json({ restored: store.restoreProduction(orderId(req)) }));

// ---------------------------------------------------------------------------------------
app.use((err, _req, res, _next) => {
  const info = err.status ? { code: err.code || "ERROR", message: err.message } : explain(err);
  let status = err.status;
  if (!status) status = ["WrongRole", "AccessDenied", "NotPartyToOrder", "NotOwner"].includes(info.code) ? 403 : info.code === "ERROR" ? 500 : 422;
  if (status === 500) console.error(err);
  res.status(status).json({ error: info.message, code: info.code, consensus: err.consensus && {
    accepted: false, valid: err.consensus.valid, quorum: err.consensus.quorum, f: err.consensus.f, N: err.consensus.N, votes: err.consensus.votes,
  } });
});

if (require.main === module) {
  app.listen(config.PORT, () => console.log(`Mango-chain API on http://localhost:${config.PORT}  (chain: ${config.RPC_URL})`));
}

module.exports = app;
