// Starts the local blockchain node (Hardhat, chain id 31337, 20 funded test accounts).
// Blocks are mined instantly whenever a transaction arrives.
const { spawn } = require("child_process");
const path = require("path");

const cwd = path.join(__dirname, "..", "chaincode");
const port = process.env.CHAIN_PORT || "8545";
const isWin = process.platform === "win32";

console.log(`Starting local blockchain on http://127.0.0.1:${port} ...`);
const child = spawn(isWin ? "npx.cmd" : "npx", ["hardhat", "node", "--hostname", "127.0.0.1", "--port", port], {
  cwd, stdio: "inherit", shell: isWin,
});
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
