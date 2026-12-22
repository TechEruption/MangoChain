const test = require("node:test");
const assert = require("node:assert");
const { ValidatorNetwork } = require("../src/consensus");

const ok = async () => {};
const bad = async () => { throw new Error("would revert"); };

test("N=5 gives f=1 and quorum 2f+1=3", () => {
  const n = new ValidatorNetwork(5);
  assert.equal(n.f, 1);
  assert.equal(n.quorum, 3);
});

test("valid tx with all nodes honest is accepted with 5 votes", async () => {
  const r = await new ValidatorNetwork(5).validate(ok);
  assert.equal(r.accepted, true);
  assert.equal(r.valid, 5);
});

test("invalid tx is rejected", async () => {
  const r = await new ValidatorNetwork(5).validate(bad);
  assert.equal(r.accepted, false);
  assert.equal(r.valid, 0);
});

test("scenario 8: one node offline, valid tx still commits", async () => {
  const n = new ValidatorNetwork(5);
  n.setNode(2, { online: false });
  const r = await n.validate(ok);
  assert.equal(r.accepted, true);
  assert.equal(r.valid, 4);
});

test("scenario 8: one byzantine node cannot push an invalid tx through", async () => {
  const n = new ValidatorNetwork(5);
  n.setNode(0, { byzantine: true });
  const r = await n.validate(bad);
  assert.equal(r.accepted, false);
  assert.equal(r.valid, 1);
});

test("one offline + one byzantine (f+1 faulty nodes) still reaches exactly 3 votes", async () => {
  const n = new ValidatorNetwork(5);
  n.setNode(0, { online: false });
  n.setNode(1, { byzantine: true });
  const r = await n.validate(ok);
  assert.equal(r.valid, 3);
  assert.equal(r.accepted, true);
});

test("three nodes offline: no quorum, valid tx is rejected", async () => {
  const n = new ValidatorNetwork(5);
  [0, 1, 2].forEach((i) => n.setNode(i, { online: false }));
  const r = await n.validate(ok);
  assert.equal(r.accepted, false);
  assert.equal(r.valid, 2);
});
