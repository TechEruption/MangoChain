// One command to run everything: chain -> deploy contract -> backend -> frontend.
const { spawn, spawnSync } = require("child_process");
const net = require("net");
const path = require("path");

const root = path.join(__dirname, "..");
const isWin = process.platform === "win32";
const npm = isWin ? "npm.cmd" : "npm";
const children = [];

function run(name, args, cwd = root, keep = null) {
  const child = spawn(npm, args, { cwd, shell: isWin, stdio: ["ignore", "pipe", "pipe"] });
  const tag = `[${name}] `;
  const pipe = (stream, out) => stream.on("data", (d) => {
    const lines = String(d).split("\n").filter(Boolean).filter((l) => !keep || keep.test(l));
    if (lines.length) out.write(lines.map((l) => tag + l).join("\n") + "\n");
  });
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("exit", (c) => console.log(`${tag}exited (${c})`));
  children.push(child);
  return child;
}

function waitForPort(port, timeoutMs = 60000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const s = net.connect(port, "127.0.0.1");
      s.once("connect", () => { s.destroy(); resolve(); });
      s.once("error", () => {
        s.destroy();
        if (Date.now() - start > timeoutMs) reject(new Error(`port ${port} never opened`));
        else setTimeout(tryOnce, 500);
      });
    };
    tryOnce();
  });
}

function shutdown() {
  for (const c of children) {
    try {
      if (isWin) spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" });
      else c.kill("SIGTERM");
    } catch { /* already gone */ }
  }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function portInUse(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(true));
    srv.once("listening", () => srv.close(() => resolve(false)));
    srv.listen(port, "127.0.0.1");
  });
}

(async () => {
  const fs = require("fs");
  for (const dir of ["chaincode", "backend", "frontend"]) {
    if (!fs.existsSync(path.join(root, dir, "node_modules"))) {
      console.error(`\nMissing dependencies in ${dir}/. Run this first:  npm run setup\n`);
      process.exit(1);
    }
  }
  const busy = [];
  for (const [port, what] of [[8545, "blockchain"], [4000, "backend"], [5173, "frontend"]]) {
    if (await portInUse(port)) busy.push(`${port} (${what})`);
  }
  if (busy.length) {
    console.error(`\nThese ports are already in use: ${busy.join(", ")}.\nA previous run is probably still open. Close its terminal, or run:\n  Get-Process node | Stop-Process -Force\nthen run npm run dev again.\n`);
    process.exit(1);
  }
  // the node logs every RPC call; only show the interesting lines
  run("chain", ["run", "chain"], root, /Started HTTP|Contract deployment|Block #|rror|revert/);
  await waitForPort(8545);
  console.log("[dev] chain is up, deploying the smart contract ...");
  const d = spawnSync(npm, ["run", "deploy"], { cwd: root, shell: isWin, stdio: "inherit" });
  if (d.status !== 0) { console.error("[dev] deploy failed"); shutdown(); }
  run("backend", ["run", "backend"]);
  run("frontend", ["run", "frontend"]);
  await waitForPort(4000);
  await waitForPort(5173);
  console.log("\n==============================================================");
  console.log("  Mango Chain is running");
  console.log("  App:      http://127.0.0.1:5173   (login: importer / mango123)");
  console.log("  API:      http://localhost:4000/api/health");
  console.log("  Chain:    http://127.0.0.1:8545");
  console.log("  Stop:     Ctrl+C");
  console.log("==============================================================\n");
})().catch((e) => { console.error(e); shutdown(); });
