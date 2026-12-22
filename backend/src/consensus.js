// Validator quorum (thesis section 3.1.1, PBFT rule).
//
//   a transaction T is accepted when   sum_i V_i(T) >= 2f + 1
//   with N validating nodes, f = floor((N - 1) / 3) faulty nodes tolerated.
//
// A local Hardhat chain is a single node, so this module simulates the 5 organisations' validators:
// every online node independently re-executes the transaction (eth_call) before it is broadcast.
// A node can be set offline (casts no vote) or byzantine (votes the opposite of the truth).
const config = require("./config");

const NODE_NAMES = ["Manufacturer node", "Importer node", "Inspector node", "Shipper node", "Bank node"];

class ValidatorNetwork {
  constructor(n = config.VALIDATOR_COUNT) {
    this.nodes = Array.from({ length: n }, (_, i) => ({
      id: i,
      name: NODE_NAMES[i] || `Node ${i + 1}`,
      online: true,
      byzantine: false,
    }));
  }

  get N() { return this.nodes.length; }
  get f() { return Math.floor((this.N - 1) / 3); }
  get quorum() { return 2 * this.f + 1; }

  setNode(id, { online, byzantine }) {
    const node = this.nodes[id];
    if (!node) throw new Error("no such node");
    if (typeof online === "boolean") node.online = online;
    if (typeof byzantine === "boolean") node.byzantine = byzantine;
    return node;
  }

  reset() {
    this.nodes.forEach((n) => { n.online = true; n.byzantine = false; });
  }

  status() {
    return { N: this.N, f: this.f, quorum: this.quorum, nodes: this.nodes.map((n) => ({ ...n })) };
  }

  /**
   * @param {() => Promise<void>} simulate  dry-run of the transaction; throws if it would revert
   * @returns {{accepted, votes, valid, quorum, f, N, honestError}}
   */
  async validate(simulate) {
    let honestError = null;
    const votes = await Promise.all(
      this.nodes.map(async (node) => {
        if (!node.online) return { node: node.name, vote: null, note: "offline" };
        let ok = true;
        try {
          await simulate();
        } catch (e) {
          ok = false;
          honestError = honestError || e;
        }
        if (node.byzantine) return { node: node.name, vote: ok ? 0 : 1, note: "byzantine" };
        return { node: node.name, vote: ok ? 1 : 0, note: "" };
      })
    );
    const valid = votes.reduce((sum, v) => sum + (v.vote === 1 ? 1 : 0), 0);
    return {
      accepted: valid >= this.quorum,
      votes, valid,
      quorum: this.quorum, f: this.f, N: this.N,
      honestError,
    };
  }
}

module.exports = { ValidatorNetwork };
