// End-to-end: real local blockchain + real contract + the Express API, driven over HTTP.
// Covers scenarios 1-8 from the blueprint. Self-contained: starts and stops its own chain on port 8599.
const test = require("node:test");
const assert = require("node:assert");
const { spawn, spawnSync } = require("node:child_process");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

const root = path.join(__dirname, "..");
const isWin = process.platform === "win32";
const PORT = 8599;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mango-e2e-"));
process.env.APP_PASSWORD = "test-password";
process.env.RPC_URL = `http://127.0.0.1:${PORT}`;
process.env.DEPLOYMENT_FILE = path.join(tmp, "deployment.json");
process.env.OFFCHAIN_FILE = path.join(tmp, "offchain.json");

let chainProc, server, base;

const waitPort = (port) => new Promise((resolve, reject) => {
  const t0 = Date.now();
  const go = () => {
    const s = net.connect(port, "127.0.0.1");
    s.once("connect", () => { s.destroy(); resolve(); });
    s.once("error", () => { s.destroy(); Date.now() - t0 > 60000 ? reject(new Error("chain did not start")) : setTimeout(go, 400); });
  };
  go();
});

async function api(method, url, token, body) {
  const res = await fetch(base + url, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

const tokens = {};
const login = async (u) => (tokens[u] = (await api("POST", "/api/auth/login", null, { username: u, password: "test-password" })).body.token);

const newOrder = (over = {}) => ({
  manufacturer: "manufacturer", shipper: "shipper", product: "Alphonso mango pulp", quantityKg: 5000,
  quality: { min: 14, max: 18 }, temperature: { min: 2, max: 8 }, humidity: { min: 60, max: 85 },
  dueDate: new Date(Date.now() + 30 * 864e5).toISOString(), escrowEth: "10", shipperSharePercent: 15, penaltyPerMinuteEth: "0.01",
  ...over,
});
const production = { batchId: "BATCH-77", rawMaterialSources: "Ratnagiri farms", process: "Pasteurised, aseptic packed", prelimQC: "Brix 16" };

async function createOrder(over) {
  const r = await api("POST", "/api/orders", tokens.importer, newOrder(over));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.orderId;
}
async function advanceTo(id, stage) {
  const steps = [
    () => api("POST", `/api/orders/${id}/production`, tokens.manufacturer, production),
    () => api("POST", `/api/orders/${id}/quality`, tokens.inspector, { measured: 16, summary: "Within spec", lab: "Lab A" }),
    () => api("POST", `/api/orders/${id}/shipment/start`, tokens.shipper),
  ];
  for (let i = 0; i < stage; i++) assert.equal((await steps[i]()).status, 200);
}
const detail = async (id, who = "importer") => (await api("GET", `/api/orders/${id}`, tokens[who])).body;

test.before(async () => {
  chainProc = spawn(isWin ? "npx.cmd" : "npx", ["hardhat", "node", "--hostname", "127.0.0.1", "--port", String(PORT)], {
    cwd: path.join(root, "chaincode"), shell: isWin, stdio: "ignore",
  });
  await waitPort(PORT);
  const d = spawnSync(isWin ? "npx.cmd" : "npx", ["hardhat", "run", "scripts/deploy.js", "--network", "localhost"], {
    cwd: path.join(root, "chaincode"), shell: isWin, env: process.env, encoding: "utf8",
  });
  assert.equal(d.status, 0, d.stdout + d.stderr);
  const app = require("../backend/src/server");
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  for (const u of ["importer", "manufacturer", "inspector", "shipper", "bank", "admin"]) await login(u);
});

test.after(() => {
  server?.close();
  if (chainProc) isWin ? spawnSync("taskkill", ["/pid", String(chainProc.pid), "/T", "/F"], { stdio: "ignore" }) : chainProc.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("login rejects a wrong password and protects routes", async () => {
  assert.equal((await api("POST", "/api/auth/login", null, { username: "importer", password: "nope" })).status, 401);
  assert.equal((await api("GET", "/api/orders")).status, 401);
});

test("scenario 1: happy path, escrow released to manufacturer and shipper", async () => {
  const id = await createOrder();
  let d = await detail(id);
  assert.equal(d.order.status, "Created");
  assert.equal(d.order.escrowEth, "10.0");

  await advanceTo(id, 3);
  const r = await api("POST", `/api/orders/${id}/readings`, tokens.shipper, { temperature: 4.5, humidity: 70, location: "Mumbai port", durationMinutes: 120 });
  assert.equal(r.status, 200);
  assert.equal(r.body.consensus.accepted, true);
  assert.equal(r.body.consensus.valid, 5);

  assert.equal((await api("POST", `/api/orders/${id}/confirm`, tokens.importer)).status, 422); // not delivered yet
  assert.equal((await api("POST", `/api/orders/${id}/delivered`, tokens.importer)).status, 403); // only the shipper
  assert.equal((await api("POST", `/api/orders/${id}/delivered`, tokens.shipper)).status, 200);
  assert.equal((await detail(id)).order.status, "Delivered");
  assert.equal((await api("POST", `/api/orders/${id}/readings`, tokens.shipper, { temperature: 4, humidity: 70, location: "x", durationMinutes: 5 })).status, 422);
  const c = await api("POST", `/api/orders/${id}/confirm`, tokens.importer);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  d = await detail(id);
  assert.equal(d.order.status, "Completed");
  assert.equal(d.payment.value.paidManufacturerEth, "8.5");
  assert.equal(d.payment.value.paidShipperEth, "1.5");
  assert.equal(d.production.value.integrity, "verified");
  assert.equal(d.quality.value.integrity, "verified");
});

test("scenario 2: failed quality flags the shipment and blocks shipping", async () => {
  const id = await createOrder();
  await api("POST", `/api/orders/${id}/production`, tokens.manufacturer, production);
  const q = await api("POST", `/api/orders/${id}/quality`, tokens.inspector, { measured: 9, summary: "Too watery" });
  assert.equal(q.status, 200);
  const d = await detail(id);
  assert.equal(d.order.status, "QualityFailed");
  assert.equal(d.order.qCheck, 0);
  assert.ok(d.alerts.value.some((a) => a.kind === "QualityFailed"));
  const s = await api("POST", `/api/orders/${id}/shipment/start`, tokens.shipper);
  assert.equal(s.status, 422);
  const cancel = await api("POST", `/api/orders/${id}/cancel`, tokens.importer);
  assert.equal(cancel.status, 200);
  assert.equal((await detail(id)).order.status, "Cancelled");
});

test("scenario 3: out-of-range readings raise alerts and a penalty", async () => {
  const id = await createOrder();
  await advanceTo(id, 3);
  await api("POST", `/api/orders/${id}/readings`, tokens.shipper, { temperature: 4, humidity: 70, location: "Day 1", durationMinutes: 60 });
  const bad = await api("POST", `/api/orders/${id}/readings`, tokens.shipper, { temperature: 12, humidity: 70, location: "Day 2", durationMinutes: 90 });
  assert.equal(bad.status, 200);
  let d = await detail(id);
  assert.equal(d.order.outOfRangeMinutes, 90);
  assert.ok(d.alerts.value.some((a) => a.kind === "TemperatureOutOfRange"));
  assert.equal(d.shipment.value.filter((r) => r.violation).length, 1);

  await api("POST", `/api/orders/${id}/delivered`, tokens.shipper);
  await api("POST", `/api/orders/${id}/confirm`, tokens.importer);
  d = await detail(id);
  assert.equal(d.payment.value.penaltyEth, "0.9");
  assert.equal(d.payment.value.paidShipperEth, "0.6");
  assert.equal(d.payment.value.refundedImporterEth, "0.9");
});

test("scenario 4: no confirmation, money stays in escrow", async () => {
  const id = await createOrder();
  await advanceTo(id, 3);
  const d = await detail(id);
  assert.equal(d.order.status, "InTransit");
  assert.equal(d.order.escrowEth, "10.0");
  assert.equal(d.order.dConfirm, 0);
  assert.equal(d.payment.value.released, false);
});

test("scenario 5: RBAC blocks wrong roles and hides data", async () => {
  const id = await createOrder();
  await advanceTo(id, 2);
  assert.equal((await api("POST", `/api/orders/${id}/quality`, tokens.shipper, { measured: 16, summary: "x" })).status, 403);
  assert.equal((await api("POST", "/api/orders", tokens.manufacturer, newOrder())).status, 403);

  const bank = await detail(id, "bank");
  assert.equal(bank.quality.restricted, true);
  assert.equal(bank.production.restricted, true);
  assert.equal(bank.payment.restricted, false);

  const inspector = await detail(id, "inspector");
  assert.equal(inspector.payment.restricted, true);
  assert.equal(inspector.quality.restricted, false);

  const shipper = await detail(id, "shipper");
  assert.equal(shipper.payment.restricted, true);
  assert.equal(shipper.production.restricted, true);
  assert.equal(shipper.shipment.restricted, false);

  const rbac = (await api("GET", "/api/rbac", tokens.importer)).body;
  assert.equal(rbac.matrix.Bank.Quality, false);
  assert.equal(rbac.matrix.Bank.Payment, true);
});

test("scenario 6: tampering with the off-chain record is detected via the on-chain hash", async () => {
  const id = await createOrder();
  await advanceTo(id, 1);
  assert.equal((await detail(id)).production.value.integrity, "verified");
  await api("POST", `/api/dev/tamper/${id}`, tokens.admin);
  assert.equal((await detail(id)).production.value.integrity, "TAMPERED");
  await api("POST", `/api/dev/restore/${id}`, tokens.admin);
  assert.equal((await detail(id)).production.value.integrity, "verified");
  const v = (await api("GET", "/api/chain/verify", tokens.importer)).body;
  assert.equal(v.ok, true);
});

test("scenario 7: dispute freezes the order and the bank refunds", async () => {
  const id = await createOrder();
  await advanceTo(id, 3);
  assert.equal((await api("POST", `/api/orders/${id}/dispute`, tokens.importer, { reason: "Pulp arrived warm" })).status, 200);
  assert.equal((await api("POST", `/api/orders/${id}/confirm`, tokens.importer)).status, 422);
  assert.equal((await api("POST", `/api/orders/${id}/resolve`, tokens.importer, { refundImporter: true })).status, 403);
  assert.equal((await api("POST", `/api/orders/${id}/resolve`, tokens.bank, { refundImporter: true })).status, 200);
  const d = await detail(id);
  assert.equal(d.order.status, "Cancelled");
  assert.equal(d.payment.value.refundedImporterEth, "10.0");
});

test("scenario 8: PBFT-style quorum survives one faulty validator but not three", async () => {
  const id = await createOrder();
  await api("POST", "/api/network/nodes/1", tokens.admin, { online: false });
  const ok = await api("POST", `/api/orders/${id}/production`, tokens.manufacturer, production);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.consensus.valid, 4);

  await api("POST", "/api/network/nodes/2", tokens.admin, { online: false });
  await api("POST", "/api/network/nodes/3", tokens.admin, { online: false });
  const no = await api("POST", `/api/orders/${id}/quality`, tokens.inspector, { measured: 16, summary: "x" });
  assert.equal(no.status, 422);
  assert.equal(no.body.consensus.accepted, false);
  assert.equal(no.body.consensus.valid, 2);

  assert.equal((await api("POST", "/api/network/nodes/1", tokens.importer, { online: true })).status, 403);
  await api("POST", "/api/network/reset", tokens.admin);
  assert.equal((await api("POST", `/api/orders/${id}/quality`, tokens.inspector, { measured: 16, summary: "x" })).status, 200);
});

test("block explorer lists decoded transactions", async () => {
  const blocks = (await api("GET", "/api/chain/blocks?limit=10", tokens.bank)).body;
  assert.ok(blocks.length > 0);
  const methods = blocks.flatMap((b) => b.txs.map((t) => t.method));
  assert.ok(methods.some((m) => ["createOrder", "logProduction", "confirmDelivery", "logQuality"].includes(m)));
});

test("any manufacturer and shipper name works and the order always reaches those logins", async () => {
  const r = await api("POST", "/api/orders", tokens.importer, newOrder({ manufacturer: "  Sunrise Fruit Co ", shipper: "Blue Wave Cargo" }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.orderId;

  // the typed names are shown everywhere, whoever looks
  for (const who of ["importer", "manufacturer", "shipper"]) {
    const d = await detail(id, who);
    assert.equal(d.order.manufacturerName, "Sunrise Fruit Co");
    assert.equal(d.order.shipperName, "Blue Wave Cargo");
  }
  // and it shows up in the manufacturer's and shipper's own order lists
  for (const who of ["manufacturer", "shipper"]) {
    const list = (await api("GET", "/api/orders", tokens[who])).body;
    assert.ok(list.some((o) => o.id === id), `${who} should see order ${id}`);
  }
  // the manufacturer can act on it straight away
  assert.equal((await api("POST", `/api/orders/${id}/production`, tokens.manufacturer, production)).status, 200);

  assert.equal((await api("POST", "/api/orders", tokens.importer, newOrder({ manufacturer: "   " }))).status, 400);
});

test("audit trail lists on-chain events in order and respects RBAC", async () => {
  const id = await createOrder();
  await advanceTo(id, 3);
  await api("POST", `/api/orders/${id}/readings`, tokens.shipper, { temperature: 12, humidity: 70, location: "x", durationMinutes: 10 });
  await api("POST", `/api/orders/${id}/delivered`, tokens.shipper);
  await api("POST", `/api/orders/${id}/confirm`, tokens.importer);

  const importer = (await api("GET", `/api/orders/${id}/audit`, tokens.importer)).body;
  const names = importer.map((e) => e.event);
  assert.deepEqual(names.slice(0, 4), ["OrderCreated", "ProductionLogged", "QualityLogged", "ShipmentStarted"]);
  assert.ok(names.includes("ShipmentDelivered") && names.includes("PaymentReleased"));
  assert.ok(importer.every((e, i) => i === 0 || e.blockNumber >= importer[i - 1].blockNumber));

  const bank = (await api("GET", `/api/orders/${id}/audit`, tokens.bank)).body.map((e) => e.event);
  assert.ok(bank.includes("PaymentReleased") && bank.includes("OrderCreated"));
  assert.ok(!bank.includes("QualityLogged") && !bank.includes("ProductionLogged") && !bank.includes("ReadingRecorded"));

  const shipper = (await api("GET", `/api/orders/${id}/audit`, tokens.shipper)).body;
  assert.ok(shipper.some((e) => e.event === "ReadingRecorded"));
  assert.ok(!shipper.some((e) => e.event === "QualityLogged"));
  assert.ok(shipper.every((e) => e.amountEth === null));
});

test("payment transaction records are visible only to roles with payment access", async () => {
  const imp = (await api("GET", "/api/transactions", tokens.importer)).body;
  assert.equal(imp.restricted, false);
  assert.ok(imp.records.some((r) => r.event === "OrderCreated") && imp.records.some((r) => r.event === "PaymentReleased"));
  assert.equal((await api("GET", "/api/transactions", tokens.inspector)).body.restricted, true);
  assert.equal((await api("GET", "/api/transactions", tokens.shipper)).body.restricted, true);
});
