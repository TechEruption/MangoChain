# Mango Chain

A working prototype of the thesis **"Agriculture Supply Chain: Blockchain-Enabled Solution"** (Saptarshi Roy, Jadavpur University, 2024), for the mango pulp supply chain.

Five stakeholders (Manufacturer, Importer, Inspection Agency, Shipping Company, Bank) trade through smart contracts on a local blockchain:

1. The **importer** places an order. The payment is locked in **escrow** inside the contract.
2. The **manufacturer** logs production. This activates shipping.
3. The **inspector** records a quality value S. It passes only if `Smin ≤ S ≤ Smax`.
4. The **shipper** starts the shipment, **types in** temperature and humidity readings (out-of-range readings raise alerts and add a **penalty**), and marks the goods **delivered**.
5. The **importer** confirms receipt. The escrow is released: `P_release = E × (Qcheck × Dconfirm)`.

Role-based access control decides who can read what. A validator quorum (`Σ Vi(T) ≥ 2f + 1`) approves every transaction. Large records are kept off-chain and only their hash goes on-chain, so tampering is detected. Every order has an audit trail, payments have transaction records, and new alerts pop up as notifications.

## What you need

* Node.js 18 or newer (you have v24). Nothing else: no Docker, no WSL.

## Run it

```powershell
npm run setup     # once: installs dependencies in chaincode/, backend/, frontend/
npm run dev       # starts chain + deploys contract + backend + frontend
```

Open <http://localhost:5173>. The app starts empty: there are no sample orders. Every built-in account uses the password `mango123` (change it with the `APP_PASSWORD` environment variable).

| Username | Role |
|---|---|
| `importer` | Importer |
| `manufacturer` | Manufacturer |
| `inspector` | Inspection agency |
| `shipper` | Shipping company |
| `bank` | Bank |
| `admin` | Network admin (validator health) |

Stop everything with `Ctrl+C`. The local chain starts empty on every run (it lives in memory), so all orders are gone after a restart.

### How to use it
1. Log in as `importer` → **New order**. Fill in every field and lock the payment. The manufacturer and shipping company names can be anything you type; they are only shown on the order.
2. Log in as `manufacturer` → open the order → **Save production record**.
3. Log in as `inspector` → enter the measured quality. It passes only inside the range the importer set.
4. Log in as `shipper` → **Start shipment** → add temperature and humidity readings (a reading outside the range raises an alert and a penalty) → **Mark as delivered**.
5. Log in as `importer` → **Confirm delivery**. The payment is released.
6. Open any order and look at **History**: every step with who did it, the block number and the transaction.
7. Log in as `admin` → **Network** → take validators offline and try another action. With 3 or more down, the transaction is rejected.

## Put it online

The website and the server are hosted separately. The server (API + local blockchain) must run as a continuous program, so it goes on **Render**. The website is static, so it goes on **Netlify**.

### 1. Server on Render
1. Push this repo to GitHub.
2. In Render choose **New → Blueprint**, pick this repo. Render reads [render.yaml](render.yaml) and creates the web service `mango-chain-api`.
3. When asked, enter:
   * `APP_PASSWORD`: the password for all six accounts (choose a strong one)
   * `CORS_ORIGIN`: your Netlify address, for example `https://your-site.netlify.app` (you can fill it in after step 2 below, then redeploy). Leave empty to allow any site.
   * `JWT_SECRET` is generated for you.
4. Wait for the deploy. Open `https://<your-service>.onrender.com/api/health`. It should show `"ok":true`.

The service builds with `npm run setup:server`, compiles the contract, then `node scripts/start-prod.js` starts the chain, deploys the contract and starts the API on the port Render gives it.

### 2. Website on Netlify
1. In Netlify choose **Add new site → Import from Git** and pick this repo. [netlify.toml](netlify.toml) sets the folder, build command and output.
2. Add the environment variable `VITE_API_URL` = your Render address (no trailing slash), then deploy.
3. Copy the Netlify address into `CORS_ORIGIN` on Render and redeploy the service.

### Things to know
* The chain lives in memory. **Whenever the Render service restarts or sleeps (the free plan sleeps after about 15 minutes idle), all orders are lost.** A paid always-on instance avoids the sleeping but not restarts.
* The first request after a sleep takes about a minute while the chain starts again.
* The accounts use public Hardhat test keys and the money is test money. Never put real funds on it.
* Try the server start locally (PowerShell): `npm run setup:server`, then `$env:PORT=4000; node scripts/start-prod.js`.

## Tests

```powershell
npm test
```

* `chaincode/test`: 21 smart contract tests
* `backend/test`: 8 backend tests (validator quorum, off-chain store)
* `tests/e2e.test.js`: starts its own chain and drives the API through scenarios 1 to 8

## Folders

| Folder | What is in it |
|---|---|
| `chaincode/` | Solidity contracts (`RoleRegistry`, `MangoSupplyChain`), Hardhat config, deploy script, contract tests |
| `network/` | Launcher for the local blockchain node |
| `backend/` | Express API, validator quorum, off-chain store, JWT login |
| `frontend/` | React app (Vite) |
| `tests/` | End-to-end tests |
| `shared/` | Stakeholder list used by the deploy script and the backend |
| `scripts/` | `dev.js` (run everything locally), `start-prod.js` (server start on Render), `setup.js` |
| `docs/` | Architecture notes |

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how every part of the thesis maps to code, and which parts differ from the thesis and why.
