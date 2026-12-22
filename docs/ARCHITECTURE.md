# Architecture

```
React app (5173)  ->  Express API (4000)  ->  validator quorum  ->  smart contract on the local chain (8545)
                           |                                              ^
                           +-- off-chain store (full records)             |
                               only keccak256 hashes go on-chain ---------+
```

## How the thesis maps to the code

| Thesis | Where it is built |
|---|---|
| Permissioned blockchain, stakeholder identities | Local Hardhat chain. Each stakeholder is an account registered on the contract by the admin (`registerParticipant`, `RoleRegistry.sol`) |
| PBFT rule `Σ Vi(T) ≥ 2f+1` | `backend/src/consensus.js`, applied to every transaction in `backend/src/chain.js` (`send`) |
| Purchase contract and escrow | `createOrder`, `cancelOrder`. `msg.value` is E |
| Production log | `logProduction`. A failed inspection lets the manufacturer log it again (corrective action) |
| Quality verification contract | `logQuality`: passes only if `Smin ≤ S ≤ Smax` |
| Shipping contract | `startShipment`, `recordReading` (`P(t) = 1` when out of range, `Ptotal` accumulates minutes), `markDelivered` |
| Payment release contract | `confirmDelivery` → `computeRelease` = `E × Qcheck × Dconfirm` → `_payOut` |
| Dispute handling | `raiseDispute` freezes the order, the bank calls `resolveDispute` |
| RBAC `A(u, d)` | `canAccess` and the `canRead` modifier in `RoleRegistry.sol`. The matrix is shown in the app |
| Hash on-chain, data off-chain | `backend/src/store.js`. The app shows "matches blockchain" or "changed after logging" |
| Immutable audit trail | Order page, "History". Built from the contract's event log, filtered by role (`/api/orders/:id/audit`) |
| Payment transaction records | Payments page (`/api/transactions`) |
| Real-time alerts | Alert polling in `App.jsx`: pop-up for new alerts and a badge on the Alerts menu |
| IoT sensors | Replaced by manual entry, see below |

## Order flow

```
Created --logProduction--> ProductionLogged --logQuality--> QualityPassed --startShipment--> InTransit
   |                              |                                                              |
   |                              +--(S out of range)--> QualityFailed                  markDelivered (shipper)
   |                                       |  logProduction again                                 v
   +--cancelOrder (also from QualityFailed) +--> ProductionLogged                            Delivered
                 v                                                                  confirmDelivery (importer)
             Cancelled                                                                            v
                                                                                              Completed
Any open state --raiseDispute--> Disputed --resolveDispute (bank)--> Completed or Cancelled
```

## What the "IoT" part does here

The thesis uses sensors for temperature, humidity and GPS. There is no device in this build: the **shipping company types in the readings** on the order page (temperature, humidity, place, and how many minutes the condition lasted). The contract then does exactly what it would do for a sensor: checks the range, raises alerts, adds the minutes to `Ptotal` and works out the penalty. A real gateway could call `POST /api/orders/:id/readings` instead.

## Money rules

The thesis leaves these open, so they are design choices:

* The shipping company gets `shipperSharePercent` of E, the manufacturer gets the rest.
* `penalty = Ptotal (minutes out of range) × penaltyPerMinute`, never more than the shipping company's share.
* The penalty is taken from the shipping company's share and refunded to the importer.
* "Money" is the test currency of the local chain.

## Names and logins

There are six built-in accounts: `importer`, `manufacturer`, `inspector`, `shipper`, `bank`, `admin`. When the importer places an order, the manufacturer and shipping company names are free text that is only shown on the order. The order itself always goes to the `manufacturer` and `shipper` accounts.

## Differences from the thesis

| Thesis | This project | Why |
|---|---|---|
| Hyperledger Fabric | Hardhat local chain, Solidity | Fabric needs Docker and WSL2, which this machine does not have. The contracts and the flow are the same |
| PBFT among 5 organisation nodes | The local chain is one node. Five simulated validators each re-run a transaction first, and it needs 3 votes | A single node cannot run PBFT. The 2f+1 rule is applied and visible |
| Fabric channels for private data | Role checks in the contract getters, and the API only returns what the role may see | Same access rule, different mechanism. Anything on an EVM chain is readable by a node operator, which is why sensitive details stay off-chain |
| Encrypted on-chain data | Large details are off-chain with a hash on-chain | Matches the thesis's own "sensitive data off-chain, hash on-chain" rule. No encryption at rest |
| CA-issued identities, web and mobile apps | The backend holds each account's key and logs users in with a password. Web only (responsive) | Prototype simplicity. The Hardhat keys are public test keys: **never use this on a real network** |

## Security notes

* The shared password and the JWT secret are defaults. Set `APP_PASSWORD` and `JWT_SECRET` as environment variables for anything beyond your own machine.
* `/api/dev/tamper` and `/api/dev/restore` are admin-only and exist only so the automated tests can simulate someone editing the off-chain store.
