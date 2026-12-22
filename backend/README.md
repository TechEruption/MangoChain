# backend

Express API (port 4000) between the React app and the smart contract.

* `src/server.js`: routes, JWT login, role-aware responses
* `src/chain.js`: contract access, error decoding, sending transactions through the validator quorum
* `src/consensus.js`: the `Σ Vi(T) ≥ 2f+1` rule with 5 simulated validators (offline / faulty switches for the admin)
* `src/store.js`: off-chain records and hash verification

Main endpoints (all need a login token except `/api/auth/login` and `/api/health`):

| Method | Path | Who |
|---|---|---|
| POST | `/api/auth/login` | everyone |
| GET | `/api/orders`, `/api/orders/:id` | any role (data is filtered by RBAC) |
| POST | `/api/orders` | importer |
| POST | `/api/orders/:id/production` | manufacturer |
| POST | `/api/orders/:id/quality` | inspector |
| POST | `/api/orders/:id/shipment/start`, `/readings` | shipper |
| POST | `/api/orders/:id/confirm`, `/cancel` | importer |
| POST | `/api/orders/:id/dispute` | importer, manufacturer, shipper |
| POST | `/api/orders/:id/resolve` | bank |
| GET | `/api/orders/:id/audit`, `/api/transactions` | any role (events are filtered by RBAC) |
| GET | `/api/network`, `/api/chain/blocks`, `/api/chain/verify`, `/api/rbac`, `/api/alerts` | any role |
| POST | `/api/network/nodes/:i`, `/api/network/reset`, `/api/dev/tamper/:id` (test helper, used by the e2e tests only) | admin |

The contract is the real authority: even if the API were bypassed, the contract rejects wrong roles.
