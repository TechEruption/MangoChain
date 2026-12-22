// Production start (used on Render): runs the local chain, deploys the contract, then starts the API,
// all inside one service. If any part stops, this process exits so the host restarts everything.
const { spawn, spawnSync } = require("child_process");
const net = require("net");
const path = require("path");

const root = path.join(__dirname, "..");
const chaincode = path.join(root, "chaincode");
const hardhat = path.join(chaincode, "node_modules", "hardhat", "internal", "cli", "bootstrap.js");

const chainPort = Number(process.env.CHAIN_PORT || 8545);
const env = { ...process.env, RPC_URL: `http://127.0.0.1:${chainPort}` };
const children = [];

function stop(code = 0) {
  children.forEach((c) => { try { c.kill("SIGTERM"); } catch { /* already gone */ } });
  process.exit(code);
}
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));

function waitForPort(port, timeoutMs = 90000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const s = net.connect(port, "127.0.0.1");
      s.once("connect", () => { s.destroy(); resolve(); });
      s.once("error", () => {
        s.destroy();
        if (Date.now() - start > timeoutMs) reject(new Error(`the chain did not open port ${port}`));
        else setTimeout(attempt, 500);
      });
    };
    attempt();
  });
}

function watch(name, child) {
  children.push(child);
  child.on("exit", (code) => { console.error(`[${name}] stopped (${code}), shutting down`); stop(1); });
}

(async () => {
  if (!process.env.APP_PASSWORD) console.warn("WARNING: APP_PASSWORD is not set, so the public default password is in use. Set it before sharing the link.");
  if (!process.env.JWT_SECRET) console.warn("WARNING: JWT_SECRET is not set, so the public default secret is in use.");

  console.log(`[start] local chain on port ${chainPort}`);
  watch("chain", spawn(process.execPath, [hardhat, "node", "--hostname", "127.0.0.1", "--port", String(chainPort)], { cwd: chaincode, env, stdio: ["ignore", "ignore", "inherit"] }));
  await waitForPort(chainPort);

  console.log("[start] deploying the smart contract");
  const d = spawnSync(process.execPath, [hardhat, "run", "scripts/deploy.js", "--network", "localhost"], { cwd: chaincode, env, stdio: "inherit" });
  if (d.status !== 0) { console.error("[start] deploy failed"); stop(1); }

  console.log(`[start] API on port ${process.env.PORT || 4000}`);
  watch("api", spawn(process.execPath, [path.join(root, "backend", "src", "server.js")], { cwd: root, env, stdio: "inherit" }));
})().catch((e) => { console.error(e); stop(1); });
