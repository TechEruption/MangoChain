// Installs npm dependencies in every sub-project.  "node scripts/setup.js server" skips the frontend (used on Render).
const { spawnSync } = require("child_process");
const path = require("path");
const isWin = process.platform === "win32";

const dirs = process.argv[2] === "server" ? ["chaincode", "backend"] : ["chaincode", "backend", "frontend"];
for (const dir of dirs) {
  const cwd = path.join(__dirname, "..", dir);
  if (!require("fs").existsSync(path.join(cwd, "package.json"))) continue;
  console.log(`\n== npm install in ${dir} ==`);
  const r = spawnSync(isWin ? "npm.cmd" : "npm", ["install", "--include=dev"], { cwd, stdio: "inherit", shell: isWin });
  if (r.status !== 0) process.exit(r.status || 1);
}
console.log(process.argv[2] === "server" ? "\nServer dependencies installed." : "\nAll dependencies installed. Next: npm run dev");
