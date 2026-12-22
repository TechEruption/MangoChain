# tests

`e2e.test.js` starts its own local chain on port 8599, deploys the contract, runs the real backend and drives the API through scenarios 1 to 8 (happy path, failed quality, penalty, no confirmation, RBAC, tampering, dispute, validator failure).

```powershell
npm run test:e2e     # from the project root
npm test             # contracts + backend + e2e
```

Contract tests live in `chaincode/test`, consensus unit tests in `backend/test`.
