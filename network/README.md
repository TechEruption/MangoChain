# network

`start-chain.js` starts the local blockchain node (Hardhat, chain id 31337, 20 funded test accounts, instant mining) on `http://127.0.0.1:8545`.

```powershell
npm run chain      # from the project root
npm run deploy     # in a second terminal, once the chain is up
```

Normally you just run `npm run dev`, which does both. The chain is in-memory, so it is empty after every restart.

This is a local test chain: no Docker or WSL is needed. See `docs/ARCHITECTURE.md` for how it relates to the thesis.
