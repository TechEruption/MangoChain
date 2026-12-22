# frontend

React + Vite single-page app (port 5173). `/api` calls are proxied to the backend on port 4000.

Pages: Login, Home, Orders, New order (3 steps), Order detail (next-step banner, role actions, shipment monitoring, payment, audit trail), Payments (escrow status and transaction records), Alerts, Network (validators, access matrix, ledger check, blocks). All fields are typed in; there are no drop-down lists.

```powershell
npm run dev      # normally started by "npm run dev" at the project root
npm run build
```
