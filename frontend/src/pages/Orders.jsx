import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { Icon, Card, PageHead, StatusBadge, Empty, Note, nextStep, needsMe } from "../components/ui.jsx";

const PROGRESS = { Created: 10, ProductionLogged: 30, QualityPassed: 50, QualityFailed: 30, InTransit: 65, Delivered: 85, Completed: 100, Disputed: 60, Cancelled: 100 };

function OrderRow({ o, role, go }) {
  const n = nextStep(o, role), mine = needsMe(role, o);
  return (
    <button className={`row-card ${mine ? "mine" : ""}`} onClick={() => go("order", o.id)}>
      <div>
        <div className="title">Order #{o.id}: {o.meta?.product || "Mango pulp"}</div>
        <div className="meta">{o.quantityKg.toLocaleString()} kg</div>
      </div>
      <StatusBadge status={o.status} />
      <div className="meta" style={{ gridColumn: "1 / -1" }}>
        {mine ? <b style={{ color: "var(--mango2)" }}>Your turn: {n.text}</b> : n.tone === "done" || n.tone === "stop" ? n.text : `Waiting for ${n.who}`}
      </div>
      <div className={`progress ${o.status === "Completed" ? "done" : ""}`}><i style={{ width: `${PROGRESS[o.status]}%` }} /></div>
    </button>
  );
}

export default function Orders({ user, go }) {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const load = () => api("/orders").then((o) => alive && setOrders(o)).catch((e) => alive && setError(e.message));
    load();
    const t = setInterval(load, 4000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (error) return <Note tone="bad" icon="alert">{error}</Note>;
  if (!orders) return <p className="muted">Loading…</p>;

  const mine = orders.filter((o) => needsMe(user.role, o));
  const rest = orders.filter((o) => !needsMe(user.role, o));

  return (
    <>
      <PageHead title="Orders" right={user.role === "Importer" && <button className="btn primary" onClick={() => go("new")}><Icon name="plus" size={18} /> New order</button>}>
        {user.label}
      </PageHead>

      {orders.length === 0 ? (
        <Card><Empty icon="box">{user.role === "Importer" ? "No orders yet. Press “New order” to start." : "No orders yet. Orders appear here when an importer places one with you."}</Empty></Card>
      ) : (
        <>
          {mine.length > 0 && (
            <Card title="Waiting for you" icon="clock">
              <div className="list">{mine.map((o) => <OrderRow key={o.id} o={o} role={user.role} go={go} />)}</div>
            </Card>
          )}
          {rest.length > 0 && (
            <Card title={mine.length ? "Other orders" : "All orders"} icon="list">
              <div className="list">{rest.map((o) => <OrderRow key={o.id} o={o} role={user.role} go={go} />)}</div>
            </Card>
          )}
        </>
      )}
    </>
  );
}
