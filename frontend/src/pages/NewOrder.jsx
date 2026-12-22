import React, { useState } from "react";
import { api } from "../api.js";
import { Icon, Card, PageHead, Field, Note, useUi } from "../components/ui.jsx";

export default function NewOrder({ go }) {
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [f, setF] = useState({
    product: "", quantityKg: "", manufacturer: "", shipper: "", days: "",
    qMin: "", qMax: "", tMin: "", tMax: "", hMin: "", hMax: "", escrow: "", share: "", penalty: "",
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const n = (k) => Number(f[k]);
  const filled = (...ks) => ks.every((k) => f[k].toString().trim() !== "");
  const badRange = (a, b) => filled(a, b) && n(a) > n(b);

  const ready =
    filled("product", "quantityKg", "manufacturer", "shipper", "days", "qMin", "qMax", "tMin", "tMax", "hMin", "hMax", "escrow", "share", "penalty") &&
    n("quantityKg") > 0 && n("days") >= 1 && n("escrow") > 0 && n("share") >= 0 && n("share") <= 50 && n("penalty") >= 0 &&
    !badRange("qMin", "qMax") && !badRange("tMin", "tMax") && !badRange("hMin", "hMax");

  async function submit() {
    const ok = await confirm({
      title: `Lock ${f.escrow} ETH in escrow?`,
      body: `${f.escrow} ETH leaves your account and stays in the contract until the goods pass inspection and you confirm delivery.`,
      ok: "Create order", cancel: "Not yet",
    });
    if (!ok) return;
    setBusy(true); setError("");
    try {
      const r = await api("/orders", {
        method: "POST",
        body: {
          product: f.product, manufacturer: f.manufacturer, shipper: f.shipper, quantityKg: n("quantityKg"),
          quality: { min: n("qMin"), max: n("qMax") }, temperature: { min: n("tMin"), max: n("tMax") }, humidity: { min: n("hMin"), max: n("hMax") },
          dueDate: new Date(Date.now() + n("days") * 864e5).toISOString(),
          escrowEth: f.escrow, shipperSharePercent: n("share"), penaltyPerMinuteEth: f.penalty,
        },
      });
      toast({ title: `Order #${r.orderId} created`, body: `${f.escrow} ETH is locked in escrow. The manufacturer and the shipping company can now see it when they log in.`, consensus: r.consensus, tx: r });
      go("order", r.orderId);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  return (
    <div className="narrow">
      <PageHead title="New order">Fill in everything below, then lock the payment. Type any company names you like.</PageHead>

      <Card>
        <div className="sectionhead"><b>1</b><h3>What and who</h3></div>
        <div className="grid2">
          <Field label="Product" value={f.product} onChange={set("product")} />
          <Field label="Quantity" unit="kg" type="number" min="1" value={f.quantityKg} onChange={set("quantityKg")} />
          <Field label="Manufacturer name" value={f.manufacturer} onChange={set("manufacturer")} hint="Shown on the order. Whoever signs in as the Manufacturer receives it." />
          <Field label="Shipping company name" value={f.shipper} onChange={set("shipper")} hint="Shown on the order. Whoever signs in as the Shipping company receives it." />
          <Field label="Deliver within" unit="days" type="number" min="1" value={f.days} onChange={set("days")} />
        </div>
      </Card>

      <Card>
        <div className="sectionhead"><b>2</b><h3>Conditions to meet</h3></div>
        <p className="muted small">The inspector's result and the readings during shipping must stay inside these ranges.</p>
        <div className="grid2">
          <Field label="Quality, lowest" type="number" step="0.1" value={f.qMin} onChange={set("qMin")} invalid={badRange("qMin", "qMax")} />
          <Field label="Quality, highest" type="number" step="0.1" value={f.qMax} onChange={set("qMax")} invalid={badRange("qMin", "qMax")} />
          <Field label="Temperature, lowest" unit="°C" type="number" step="0.1" value={f.tMin} onChange={set("tMin")} invalid={badRange("tMin", "tMax")} />
          <Field label="Temperature, highest" unit="°C" type="number" step="0.1" value={f.tMax} onChange={set("tMax")} invalid={badRange("tMin", "tMax")} />
          <Field label="Humidity, lowest" unit="%" type="number" step="0.1" value={f.hMin} onChange={set("hMin")} invalid={badRange("hMin", "hMax")} />
          <Field label="Humidity, highest" unit="%" type="number" step="0.1" value={f.hMax} onChange={set("hMax")} invalid={badRange("hMin", "hMax")} />
        </div>
        {(badRange("qMin", "qMax") || badRange("tMin", "tMax") || badRange("hMin", "hMax")) && <p className="bad-text small">A lowest value cannot be higher than its highest value.</p>}
      </Card>

      <Card>
        <div className="sectionhead"><b>3</b><h3>Payment</h3></div>
        <div className="grid3">
          <Field label="Payment to lock" unit="ETH" type="number" step="0.01" min="0" value={f.escrow} onChange={set("escrow")} hint="Taken from you now" />
          <Field label="Shipping company gets" unit="%" type="number" min="0" max="50" value={f.share} onChange={set("share")} hint="The manufacturer gets the rest" />
          <Field label="Penalty per minute out of range" unit="ETH" type="number" step="0.001" min="0" value={f.penalty} onChange={set("penalty")} hint="Taken from the shipping company" />
        </div>
      </Card>

      {error && <Note tone="bad" icon="alert">{error}</Note>}
      <button className="btn primary big" disabled={!ready || busy} onClick={submit}>
        <Icon name="lock" size={20} /> {busy ? "Waiting for the network…" : "Create order and lock payment"}
      </button>
      {!ready && <p className="muted small" style={{ marginTop: 10 }}>Fill in every field to continue.</p>}
    </div>
  );
}
