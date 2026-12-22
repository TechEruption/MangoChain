// Deploys MangoSupplyChain to the running local node and registers the 5 stakeholders.
// Writes ../deployments/localhost.json (address + ABI) which the backend reads.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const participants = require("../../shared/participants.json");
const ROLE = { Manufacturer: 1, Importer: 2, Inspector: 3, Shipper: 4, Bank: 5 };

async function main() {
  const signers = await hre.ethers.getSigners();
  const factory = await hre.ethers.getContractFactory("MangoSupplyChain");
  const chain = await factory.deploy();
  await chain.waitForDeployment();
  const address = await chain.getAddress();
  console.log("MangoSupplyChain deployed to", address);

  for (const p of participants) {
    if (p.role === "Admin") continue;
    const account = signers[p.accountIndex].address;
    await (await chain.registerParticipant(account, ROLE[p.role], p.label)).wait();
    console.log(`  registered ${p.role.padEnd(12)} ${p.label} -> ${account}`);
  }

  const artifact = await hre.artifacts.readArtifact("MangoSupplyChain");
  const outFile = process.env.DEPLOYMENT_FILE || path.join(__dirname, "..", "deployments", "localhost.json");
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(
    outFile,
    JSON.stringify({ address, chainId: 31337, deployedAt: new Date().toISOString(), abi: artifact.abi }, null, 2)
  );
  console.log("Wrote", outFile);
}

main().catch((e) => { console.error(e); process.exit(1); });
