import React, { useEffect, useState, useCallback } from "react";
import { api } from "../api.js";
import {
  Icon, Card, StatusBadge, Stepper, NextStep, Gauge, AlertList, Restricted, Empty, Note, Field, Details,
  IntegrityTag, useUi, fmtDate, fmtEth, short, timeAgo,
} from "../components/ui.jsx";

export default function OrderDetail({ user, id, go }) {
  const { toast, confirm } = useUi();
  const [d, setD] = useState(null);
  const [audit, setAudit] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [x, a] = await Promise.all([api(`/orders/${id}`), api(`/orders/${id}/audit`)]);
      setD(x); setAudit(a); setError("");
    } catch (e) { setError(e.message); }
  }, [id]);

  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);

  // returns true when the transaction was accepted
  async function act(path, body, doneTitle, doneBody) {
    setBusy(true);
    try {
      const r = await api(`/orders/${id}${path}`, { method: "POST", body: body || {} });
      toast({ title: doneTitle, body: doneBody, consensus: r.consensus, tx: r });
      await load();
      return true;
    } catch (e) {
      toast({ type: "error", title: "That did not go through", body: e.message, consensus: e.consensus });
      return false;
    } finally { setBusy(false); }
  }

  if (error) return (<><button className="link back" onClick={() => go("orders")}><Icon name="back" size={16} /> Back</button><Note tone="bad" icon="alert">{error}</Note></>);
  if (!d) return <p className="muted">Loading…</p>;

  const { order, production, quality, shipment, alerts, payment } = d;
  const role = user.role;
  const final = ["Completed", "Cancelled"].includes(order.status);
  const readings = shipment.restricted ? [] : shipment.value;
  const last = readings[readings.length - 1];
  const hasAlerts = !alerts.restricted && alerts.value.length > 0;

  return (
    <div className="narrow">
      <button className="link back" onClick={() => go("orders")}><Icon name="back" size={16} /> Back to orders</button>
      <div className="page-head row-between">
        <div>
          <h1>Order #{order.id}: {order.meta?.product || "Mango pulp"}</h1>
          <p className="muted">{order.quantityKg.toLocaleString()} kg · placed {timeAgo(order.createdAt)}</p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      <NextStep order={order} role={role} />
      <Stepper order={order} />

      <ActionPanel role={role} order={order} busy={busy} act={act} confirm={confirm} />
      {order.status === "Disputed" && d.disputeReason && <Note tone="bad" icon="gavel">Dispute reason: {d.disputeReason}</Note>}

      {!shipment.restricted && (["InTransit", "Delivered", "Completed"].includes(order.status) || readings.length > 0) && (
        <Card title="Shipment conditions" icon="truck">
          {role === "Shipper" && order.status === "InTransit" && <ReadingForm order={order} act={act} busy={busy} />}
          <div className="gauges">
            <Gauge label="Temperature" icon="thermo" value={last ? last.temperature : null} range={order.temperature} unit="°C" />
            <Gauge label="Humidity" icon="drop" value={last ? last.humidity : null} range={order.humidity} unit="%" />
          </div>
          {readings.length === 0 ? <Empty icon="thermo">No readings yet.</Empty> : (
            <Details title={`All readings (${readings.length}), ${order.outOfRangeMinutes} min out of range`} icon="list">
              <div className="scroll-x">
                <table className="table">
                  <thead><tr><th>When</th><th>Where</th><th>Temp</th><th>Humidity</th><th>Lasted</th><th></th></tr></thead>
                  <tbody>
                    {readings.map((r, i) => (
                      <tr key={i} className={r.violation ? "bad" : ""}>
                        <td>{fmtDate(r.recordedAt)}</td><td>{r.location || "-"}</td><td>{r.temperature} °C</td><td>{r.humidity} %</td><td>{r.durationMinutes} min</td>
                        <td>{r.violation ? <span className="badge bad">Out of range</span> : <span className="badge good">OK</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Details>
          )}
        </Card>
      )}

      {hasAlerts && <Card title="Alerts" icon="bell"><AlertList alerts={alerts.value} /></Card>}

      {!payment.restricted && <Card title="Payment" icon="wallet">
        {(
          <>
            <div className="row-between" style={{ alignItems: "center" }}>
              <div><div className="muted small">{payment.value.released ? "Payment settled" : "Locked in escrow"}</div><div style={{ fontSize: 28, fontWeight: 800 }}>{fmtEth(payment.value.released ? payment.value.escrowEth : order.escrowEth)}</div></div>
              {order.outOfRangeMinutes > 0 && <span className="badge warn">Penalty so far: {fmtEth(payment.value.penaltyEth)}</span>}
            </div>
            {payment.value.released ? (
              <div className="payout">
                <div><span>Manufacturer got</span><b>{fmtEth(payment.value.paidManufacturerEth)}</b></div>
                <div><span>Shipping company got</span><b>{fmtEth(payment.value.paidShipperEth)}</b></div>
                <div><span>Importer refunded</span><b>{fmtEth(payment.value.refundedImporterEth)}</b></div>
              </div>
            ) : <p className="muted small" style={{ marginTop: 10 }}>The money is released when the goods pass inspection and the importer confirms delivery.</p>}
          </>
        )}
      </Card>}

      {!final && order.status !== "Disputed" && ["Importer", "Manufacturer", "Shipper"].includes(role) && <DisputeBox act={act} busy={busy} />}

      <h3 style={{ margin: "26px 0 12px" }}>More details</h3>

      <Details title="Agreement" icon="file">
        <dl className="kv">
          <dt>Importer</dt><dd>{order.importerName}</dd>
          <dt>Manufacturer</dt><dd>{order.manufacturerName}</dd>
          <dt>Shipping company</dt><dd>{order.shipperName}</dd>
          <dt>Quality</dt><dd>{order.quality.min} to {order.quality.max}</dd>
          <dt>Temperature</dt><dd>{order.temperature.min} to {order.temperature.max} °C</dd>
          <dt>Humidity</dt><dd>{order.humidity.min} to {order.humidity.max} %</dd>
          <dt>Deliver by</dt><dd>{new Date(order.dueDate).toLocaleDateString()}</dd>
          <dt>Shipping company gets</dt><dd>{order.shipperSharePercent}% of the payment</dd>
          <dt>Penalty</dt><dd>{order.penaltyPerMinuteEth} ETH per minute out of range</dd>
          <dt>Payment rule</dt><dd>Released only when quality passed ({order.qCheck ? "yes" : "not yet"}) and delivery is confirmed ({order.dConfirm ? "yes" : "not yet"})</dd>
        </dl>
      </Details>

      <Details title="Production record" icon="factory">
        {production.restricted ? <Restricted what="production" /> : !production.value ? <Empty icon="factory">Not logged yet.</Empty> : (
          <dl className="kv">
            <dt>Batch</dt><dd>{production.value.batchId} {production.value.version > 1 && <span className="badge warn">corrected, version {production.value.version}</span>}</dd>
            <dt>Raw material from</dt><dd>{production.value.details?.rawMaterialSources ?? "-"}</dd>
            <dt>How it was made</dt><dd>{production.value.details?.process ?? "-"}</dd>
            <dt>First check</dt><dd>{production.value.details?.prelimQC || "-"}</dd>
            <dt>Logged</dt><dd>{fmtDate(production.value.loggedAt)}</dd>
            <dt>Blockchain proof</dt><dd><code>{short(production.value.onChainHash, 10)}</code> <IntegrityTag value={production.value.integrity} /></dd>
          </dl>
        )}
      </Details>

      <Details title="Quality inspection" icon="flask">
        {quality.restricted ? <Restricted what="quality" /> : !quality.value ? <Empty icon="flask">No inspection yet.</Empty> : (
          <dl className="kv">
            <dt>Result</dt><dd>{quality.value.passed ? <span className="badge good">Passed</span> : <span className="badge bad">Failed</span>}</dd>
            <dt>Measured</dt><dd><b>{quality.value.measured}</b> (accepted: {order.quality.min} to {order.quality.max})</dd>
            <dt>Inspector</dt><dd>{quality.value.inspectorName}</dd>
            <dt>Summary</dt><dd>{quality.value.report?.summary ?? "-"}</dd>
            <dt>Checked</dt><dd>{fmtDate(quality.value.checkedAt)}</dd>
            <dt>Blockchain proof</dt><dd><code>{short(quality.value.onChainHash, 10)}</code> <IntegrityTag value={quality.value.integrity} /></dd>
          </dl>
        )}
      </Details>

      <Details title="History (audit trail)" icon="shield">
        {audit.length === 0 ? <Empty>Nothing recorded yet.</Empty> : (
          <ol className="timeline">
            {audit.map((e) => {
              const bad = /FAILED|OUT OF RANGE|Dispute raised|Alert/.test(e.text);
              const good = /PASSED|released|confirmed|resolved|delivered/i.test(e.text) && !bad;
              return (
                <li key={`${e.txHash}-${e.logIndex}`}>
                  <span className={`tdot ${bad ? "bad" : good ? "good" : ""}`}><Icon name={bad ? "alert" : good ? "check" : "file"} size={16} /></span>
                  <div className="t">{e.text}</div>
                  <div className="m">{e.by} · {fmtDate(e.at)} · block #{e.blockNumber} · <code>{short(e.txHash, 6)}</code></div>
                </li>
              );
            })}
          </ol>
        )}
        <p className="muted small" style={{ marginTop: 14 }}>These records are written to the blockchain and cannot be edited.</p>
      </Details>
    </div>
  );
}

function ActionPanel({ role, order, busy, act, confirm }) {
  const s = order.status;
  if (role === "Manufacturer" && (s === "Created" || s === "QualityFailed")) return <ProductionForm act={act} busy={busy} retry={s === "QualityFailed"} />;
  if (role === "Inspector" && s === "ProductionLogged") return <QualityForm act={act} busy={busy} order={order} />;
  if (role === "Shipper" && s === "QualityPassed") {
    return (
      <Card title="Start the shipment" icon="truck">
        <p>The goods passed inspection. Start the shipment when you have collected them.</p>
        <button className="btn primary big" disabled={busy} onClick={() => act("/shipment/start", {}, "Shipment started")}><Icon name="truck" size={20} /> Start shipment</button>
      </Card>
    );
  }
  if (role === "Shipper" && s === "InTransit") {
    return (
      <Card title="Have the goods arrived?" icon="check">
        <p>Enter readings below while you travel. When the goods reach the importer, mark them as delivered.</p>
        <button className="btn primary big" disabled={busy} onClick={async () => {
          const ok = await confirm({ title: "Mark as delivered?", body: "No more readings can be added after this. The importer will be asked to confirm.", ok: "Yes, delivered" });
          if (ok) act("/delivered", {}, "Marked as delivered", "Waiting for the importer to confirm.");
        }}><Icon name="check" size={20} /> Mark as delivered</button>
      </Card>
    );
  }
  if (role === "Importer" && s === "Delivered") {
    return (
      <Card title="Did the goods arrive?" icon="check">
        <p>Check the goods. When you confirm, the payment is released to the manufacturer and the shipping company.</p>
        <button className="btn primary big" disabled={busy} onClick={async () => {
          const ok = await confirm({ title: "Confirm delivery?", body: `This releases ${fmtEth(order.escrowEth)} from escrow. It cannot be undone.`, ok: "Yes, goods received" });
          if (ok) act("/confirm", {}, "Delivery confirmed", "The payment has been released.");
        }}><Icon name="check" size={20} /> Confirm delivery and release payment</button>
      </Card>
    );
  }
  if (role === "Importer" && (s === "Created" || s === "QualityFailed")) {
    return (
      <Card title="Need your money back?" icon="wallet">
        <p>{s === "QualityFailed" ? "Quality failed. You can wait for a correction or cancel and take your payment back." : "Production has not started. You can still cancel and take your payment back."}</p>
        <button className="btn danger" disabled={busy} onClick={async () => {
          const ok = await confirm({ title: "Cancel this order?", body: `${fmtEth(order.escrowEth)} will be refunded to your account.`, ok: "Cancel order and refund", cancel: "Keep order", danger: true });
          if (ok) act("/cancel", {}, "Order cancelled", "Your payment was refunded.");
        }}>Cancel order and refund</button>
      </Card>
    );
  }
  if (role === "Bank" && s === "Disputed") {
    return (
      <Card title="Decide the dispute" icon="gavel">
        <p>Decide where the escrowed money goes.</p>
        <div className="btn-row">
          <button className="btn primary" disabled={busy} onClick={() => act("/resolve", { refundImporter: true }, "Importer refunded")}>Refund the importer</button>
          <button className="btn" disabled={busy} onClick={() => act("/resolve", { refundImporter: false }, "Payment paid out")}>Pay out normally</button>
        </div>
      </Card>
    );
  }
  return null;
}

function ProductionForm({ act, busy, retry }) {
  const [f, setF] = useState({ batchId: "", rawMaterialSources: "", process: "", prelimQC: "" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const ok = f.batchId.trim() && f.rawMaterialSources.trim() && f.process.trim();
  return (
    <Card title={retry ? "Log the corrected production" : "Log production"} icon="factory">
      {retry && <Note tone="warn" icon="alert">The last inspection failed. Describe what you corrected, then the inspector checks again.</Note>}
      <div className="grid2">
        <Field label="Batch number" value={f.batchId} onChange={set("batchId")} />
        <Field label="Where the raw mangoes came from" value={f.rawMaterialSources} onChange={set("rawMaterialSources")} />
        <Field label="How it was made" value={f.process} onChange={set("process")} />
        <Field label="Your own first check (optional)" value={f.prelimQC} onChange={set("prelimQC")} />
      </div>
      <button className="btn primary big" disabled={busy || !ok} onClick={() => act("/production", f, "Production saved", "The inspector can now check the goods.")}>Save production record</button>
    </Card>
  );
}

function QualityForm({ act, busy, order }) {
  const [f, setF] = useState({ measured: "", summary: "" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const has = f.measured !== "" && Number.isFinite(Number(f.measured));
  const pass = has && Number(f.measured) >= order.quality.min && Number(f.measured) <= order.quality.max;
  return (
    <Card title="Record the quality result" icon="flask">
      <div className="grid2">
        <Field label={`Measured quality (accepted: ${order.quality.min} to ${order.quality.max})`} type="number" step="0.1" value={f.measured} onChange={set("measured")} />
        <Field label="Short summary" value={f.summary} onChange={set("summary")} />
      </div>
      {has && <Note tone={pass ? "good" : "bad"} icon={pass ? "check" : "alert"}>{pass ? "Inside the accepted range: the goods will PASS." : "Outside the accepted range: the goods will FAIL and the manufacturer must correct them."}</Note>}
      <button className="btn primary big" disabled={busy || !has || !f.summary.trim()} onClick={() => act("/quality", f, pass ? "Goods passed" : "Goods failed")}>Submit result</button>
    </Card>
  );
}

function ReadingForm({ order, act, busy }) {
  const [f, setF] = useState({ temperature: "", humidity: "", location: "", durationMinutes: "" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const t = Number(f.temperature), h = Number(f.humidity);
  const tBad = f.temperature !== "" && (t < order.temperature.min || t > order.temperature.max);
  const hBad = f.humidity !== "" && (h < order.humidity.min || h > order.humidity.max);
  const ready = f.temperature !== "" && f.humidity !== "" && Number(f.durationMinutes) >= 1;
  async function submit() {
    const ok = await act("/readings", f, tBad || hBad ? "Saved, but out of range" : "Reading saved");
    if (ok) setF({ temperature: "", humidity: "", location: "", durationMinutes: "" });
  }
  return (
    <div className="entry">
      <h4 style={{ marginBottom: 12 }}>Add a reading</h4>
      <div className="grid4">
        <Field label="Temperature" unit="°C" type="number" step="0.1" value={f.temperature} onChange={set("temperature")} invalid={tBad} />
        <Field label="Humidity" unit="%" type="number" step="0.1" value={f.humidity} onChange={set("humidity")} invalid={hBad} />
        <Field label="Where are you?" value={f.location} onChange={set("location")} />
        <Field label="Lasted" unit="min" type="number" min="1" value={f.durationMinutes} onChange={set("durationMinutes")} />
      </div>
      {(tBad || hBad) && <Note tone="bad" icon="alert">Outside the allowed range. Saving raises an alert and adds a penalty for {f.durationMinutes || 0} minutes.</Note>}
      <button className="btn primary" disabled={busy || !ready} onClick={submit}>Save reading</button>
    </div>
  );
}

function DisputeBox({ act, busy }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <p><button className="link danger" onClick={() => setOpen(true)}>Something is wrong? Raise a dispute</button></p>;
  return (
    <Card title="Raise a dispute" icon="gavel">
      <p className="muted small">This freezes the order. The bank then decides where the money goes.</p>
      <Field label="What is the problem?" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="btn-row">
        <button className="btn danger" disabled={busy || !reason.trim()} onClick={() => act("/dispute", { reason }, "Dispute raised")}>Freeze order</button>
        <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </Card>
  );
}
