const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mango-store-"));
process.env.DEPLOYMENT_FILE = path.join(tmp, "deployment.json");
process.env.OFFCHAIN_FILE = path.join(tmp, "offchain.json");
const store = require("../src/store");

const deploy = (id) => fs.writeFileSync(process.env.DEPLOYMENT_FILE, JSON.stringify({ deployedAt: id }));

test("records belong to one chain deployment: a fresh chain starts with an empty store", () => {
  deploy("run-1");
  store.addProduction(1, { batchId: "OLD", rawMaterialSources: "x", process: "y" });
  assert.equal(store.latestProduction(1).data.batchId, "OLD");

  deploy("run-2"); // chain restarted, order ids start again at 1
  assert.equal(store.latestProduction(1), null);
  store.addProduction(1, { batchId: "NEW", rawMaterialSources: "x", process: "y" });
  assert.equal(store.latestProduction(1).data.batchId, "NEW");
  assert.equal(store.latestProduction(1).version, 1);
});
