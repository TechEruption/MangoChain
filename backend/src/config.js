const path = require("path");

module.exports = {
  PORT: Number(process.env.PORT || 4000),
  RPC_URL: process.env.RPC_URL || "http://127.0.0.1:8545",
  CHAIN_ID: 31337,
  JWT_SECRET: process.env.JWT_SECRET || "mango-chain-dev-secret-change-me",
  // One shared password for the six built-in accounts. Override with the APP_PASSWORD environment variable.
  // The Hardhat accounts behind them are PUBLIC test keys: never use this on a real network.
  PASSWORD: process.env.APP_PASSWORD || "mango123",
  MNEMONIC: "test test test test test test test test test test test junk",
  DEPLOYMENT_FILE: process.env.DEPLOYMENT_FILE || path.join(__dirname, "..", "..", "chaincode", "deployments", "localhost.json"),
  PARTICIPANTS_FILE: path.join(__dirname, "..", "..", "shared", "participants.json"),
  OFFCHAIN_FILE: process.env.OFFCHAIN_FILE || path.join(__dirname, "..", "data", "offchain.json"),
  // Comma-separated website addresses allowed to call the API (e.g. your Netlify site). Empty = any site.
  CORS_ORIGIN: process.env.CORS_ORIGIN || "",
  VALIDATOR_COUNT: 5,
};
