# chaincode

Smart contracts and the Hardhat project.

* `contracts/RoleRegistry.sol`: stakeholder registration and the RBAC matrix `A(u, d)`.
* `contracts/MangoSupplyChain.sol`: purchase/escrow, production log, quality verification, shipping readings, payment release, disputes.
* `scripts/deploy.js`: deploys and registers the 5 stakeholders, writes `deployments/localhost.json` (address + ABI).
* `test/`: 21 tests covering the happy path, quality failure, penalties, RBAC, tampering and disputes.

```powershell
npm test            # run contract tests on Hardhat's in-process chain
npm run compile
```

Values with decimals (temperature, humidity, quality) are stored as integers with **one decimal**: 4.5 °C is `45`.
