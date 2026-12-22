// Off-chain store (thesis section 3.4): large / sensitive records live here,
// only their keccak256 hash goes on-chain. Plain JSON file, no native dependencies.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const config = require("./config");

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const hashOf = (data) => ethers.keccak256(ethers.toUtf8Bytes(canonical(data)));

// The local chain starts empty on every run (order ids restart at 1), so stored records
// from an earlier run must never be matched to new orders. Each deployment gets its own id.
function deployId() {
  try {
    return String(JSON.parse(fs.readFileSync(config.DEPLOYMENT_FILE, "utf8")).deployedAt);
  } catch {
    return "none";
  }
}

const fresh = () => ({ deployId: deployId(), production: {}, quality: {}, meta: {} });

function load() {
  try {
    const db = JSON.parse(fs.readFileSync(config.OFFCHAIN_FILE, "utf8"));
    return db.deployId === deployId() ? db : fresh();
  } catch {
    return fresh();
  }
}

function save(db) {
  fs.mkdirSync(path.dirname(config.OFFCHAIN_FILE), { recursive: true });
  const tmp = config.OFFCHAIN_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ ...db, deployId: deployId() }, null, 2));
  fs.renameSync(tmp, config.OFFCHAIN_FILE);
}

function reset() {
  save(fresh());
}

function addProduction(orderId, data) {
  const db = load();
  const list = (db.production[orderId] ||= []);
  const record = { version: list.length + 1, data, hash: hashOf(data), at: new Date().toISOString() };
  list.push(record);
  save(db);
  return record;
}

function latestProduction(orderId) {
  const list = load().production[orderId] || [];
  return list[list.length - 1] || null;
}

function addQuality(orderId, data) {
  const db = load();
  const record = { data, hash: hashOf(data), at: new Date().toISOString() };
  (db.quality[orderId] ||= []).push(record);
  save(db);
  return record;
}

function latestQuality(orderId) {
  const list = load().quality[orderId] || [];
  return list[list.length - 1] || null;
}

function setMeta(orderId, meta) {
  const db = load();
  db.meta[orderId] = { ...(db.meta[orderId] || {}), ...meta };
  save(db);
}

const getMeta = (orderId) => load().meta[orderId] || {};

// Test helper for the tamper-detection scenario: silently edits the stored record.
function tamperProduction(orderId) {
  const db = load();
  const list = db.production[orderId];
  if (!list || !list.length) return false;
  const rec = list[list.length - 1];
  if (!rec.original) rec.original = JSON.parse(JSON.stringify(rec.data));
  rec.data.rawMaterialSources = `${rec.data.rawMaterialSources} (edited by attacker)`;
  save(db);
  return true;
}

function restoreProduction(orderId) {
  const db = load();
  const list = db.production[orderId];
  if (!list || !list.length) return false;
  const rec = list[list.length - 1];
  if (rec.original) {
    rec.data = rec.original;
    delete rec.original;
    save(db);
  }
  return true;
}

module.exports = {
  canonical, hashOf, reset,
  addProduction, latestProduction, addQuality, latestQuality,
  setMeta, getMeta, tamperProduction, restoreProduction,
};
