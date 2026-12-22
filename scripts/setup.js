// Installs npm dependencies in every sub-project.
const { spawnSync } = require("child_process");
const path = require("path");
const isWin = process.platform === "win32";

for (const dir of ["chaincode", "backend", "frontend"]) {
  const cwd = path.join(__dirname, "..", dir);
  if (!require("fs").existsSync(path.join(cwd, "package.json"))) continue;
  console.log(`\n== npm install in ${dir} ==`);
  const r = spawnSync(isWin ? "npm.cmd" : "npm", ["install"], { cwd, stdio: "inherit", shell: isWin });
  if (r.status !== 0) process.exit(r.status || 1);
}
console.log("\nAll dependencies installed. Next: npm run dev");
