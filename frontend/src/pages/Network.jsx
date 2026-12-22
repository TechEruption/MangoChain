import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { Card, PageHead, Note, Details, fmtDate, fmtEth, short } from "../components/ui.jsx";

export default function Network({ user }) {
  const [net, setNet] = useState(null);
  const [blocks, setBlocks] = useState([]);
  const [rbac, setRbac] = useState(null);
  const [verify, setVerify] = useState(null);
  const [error, setError] = useState("");
  const isAdmin = user.role === "Admin";

  const load = () => Promise.all([api("/network"), api("/chain/blocks?limit=10")])
    .then(([n, b]) => { setNet(n); setBlocks(b); setError(""); }).catch((e) => setError(e.message));

  useEffect(() => {
    load();
    api("/rbac").then(setRbac).catch(() => {});
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, []);

  const setNode = (i, patch) => api(`/network/nodes/${i}`, { method: "POST", body: patch }).then(load).catch((e) => setError(e.message));

  if (error && !net) return <Note tone="bad" icon="alert">{error}</Note>;
  if (!net) return <p className="muted">Loading…</p>;
  const v = net.validators;
  const healthy = v.nodes.filter((n) => n.online && !n.byzantine).length;

  return (
    <div className="narrow">
      <PageHead title="Network">Every stakeholder runs a validator. A record is saved only when enough validators agree. Right now {healthy} of {v.N} are healthy and {v.quorum} must agree.</PageHead>
      {error && <Note tone="bad" icon="alert">{error}</Note>}

      <Card title="Validators" icon="shield" right={isAdmin && <button className="link" onClick={() => api("/network/reset", { method: "POST" }).then(load)}>Reset all</button>}>
        <div className="nodes">
          {v.nodes.map((n) => (
            <div key={n.id} className={`node ${!n.online ? "off" : n.byzantine ? "byz" : "up"}`}>
              <b>{n.name}</b>
              <span className="small">{!n.online ? "Offline" : n.byzantine ? "Faulty" : "Healthy"}</span>
              {isAdmin && (
                <div className="btn-row">
                  <button className="btn small" onClick={() => setNode(n.id, { online: !n.online })}>{n.online ? "Take offline" : "Bring online"}</button>
                  <button className="btn small" onClick={() => setNode(n.id, { byzantine: !n.byzantine })}>{n.byzantine ? "Fix" : "Make faulty"}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card title="Check the ledger" icon="check" right={<button className="btn small" onClick={async () => setVerify(await api("/chain/verify"))}>Check now</button>}>
        {verify
          ? <Note tone={verify.ok ? "good" : "bad"} icon={verify.ok ? "check" : "alert"}>{verify.ok ? `All ${verify.blocksChecked} blocks are linked correctly. Nothing was altered.` : `The chain is broken at block ${verify.brokenAt}.`}</Note>
          : <p className="muted small" style={{ margin: 0 }}>Each block holds the fingerprint of the one before it. This check confirms every link. Latest block: #{net.blockNumber}.</p>}
      </Card>

      <Details title="Participants and balances" icon="user">
        <div className="scroll-x"><table className="table">
          <thead><tr><th>Who</th><th>Role</th><th>Balance</th></tr></thead>
          <tbody>{net.accounts.map((a) => (
            <tr key={a.username}><td>{a.label}<div className="tiny muted">login: {a.username}</div></td><td>{a.role}</td><td>{fmtEth(a.balanceEth)}</td></tr>
          ))}</tbody>
        </table></div>
        <p className="muted small">Held by the contract right now: {fmtEth(net.escrowHeldEth)}. Balances are test money.</p>
      </Details>

      <Details title="Who can see what" icon="lock">
        {rbac && (
          <div className="scroll-x"><table className="table matrix">
            <thead><tr><th>Role</th>{rbac.dataTypes.map((d) => <th key={d}>{d}</th>)}</tr></thead>
            <tbody>{Object.entries(rbac.matrix).map(([role, row]) => (
              <tr key={role}><td>{role}</td>{rbac.dataTypes.map((d) => <td key={d} className={row[d] ? "yes" : "no"}>{row[d] ? "✓" : "–"}</td>)}</tr>
            ))}</tbody>
          </table></div>
        )}
      </Details>

      <Details title="Latest blocks" icon="list">
        <div className="scroll-x"><table className="table">
          <thead><tr><th>Block</th><th>Time</th><th>What was recorded</th></tr></thead>
          <tbody>{blocks.map((b) => (
            <tr key={b.number}>
              <td><b>#{b.number}</b></td><td>{fmtDate(b.timestamp)}</td>
              <td>{b.txs.length === 0 ? <span className="muted">Empty</span> : b.txs.map((t) => <div key={t.hash} className="small"><b>{t.method}</b> by {t.fromName || short(t.from)}{Number(t.valueEth) > 0 && ` · ${fmtEth(t.valueEth)}`}</div>)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </Details>
    </div>
  );
}
