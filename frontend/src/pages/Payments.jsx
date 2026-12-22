import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { Card, PageHead, StatusBadge, Empty, Restricted, Details, fmtEth, fmtDate, short } from "../components/ui.jsx";

const LABEL = { OrderCreated: "Payment locked in escrow", PaymentReleased: "Payment released", OrderCancelled: "Refunded to the importer" };

export default function Payments({ go }) {
  const [rows, setRows] = useState(null);
  const [tx, setTx] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const orders = await api("/orders");
        const [details, t] = await Promise.all([Promise.all(orders.map((o) => api(`/orders/${o.id}`))), api("/transactions")]);
        if (alive) { setRows(details); setTx(t); }
      } catch { /* keep the old view */ }
    };
    load();
    const t = setInterval(load, 4000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (!rows) return <p className="muted">Loading…</p>;

  return (
    <div className="narrow">
      <PageHead title="Payments">Money stays in escrow until the goods pass inspection and the importer confirms delivery.</PageHead>

      <Card>
        {rows.length === 0 ? <Empty icon="wallet">No orders yet.</Empty> : (
          <div className="scroll-x">
            <table className="table">
              <thead><tr><th>Order</th><th>Status</th><th>In escrow</th><th>Manufacturer</th><th>Shipping</th><th>Refund</th></tr></thead>
              <tbody>
                {rows.map(({ order, payment }) => (
                  <tr key={order.id} style={{ cursor: "pointer" }} onClick={() => go("order", order.id)}>
                    <td><b>#{order.id}</b></td>
                    <td><StatusBadge status={order.status} /></td>
                    {payment.restricted ? <td colSpan="4" className="muted">Hidden for your role</td> : (
                      <>
                        <td>{fmtEth(order.escrowEth)}</td>
                        <td>{payment.value.released ? fmtEth(payment.value.paidManufacturerEth) : "-"}</td>
                        <td>{payment.value.released ? fmtEth(payment.value.paidShipperEth) : "-"}</td>
                        <td>{payment.value.released ? fmtEth(payment.value.refundedImporterEth) : "-"}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Details title="Transaction records" icon="file">
        {!tx ? <p className="muted">Loading…</p> : tx.restricted ? <Restricted what="payment" /> : tx.records.length === 0 ? <Empty>No payment activity yet.</Empty> : (
          <div className="scroll-x">
            <table className="table">
              <thead><tr><th>When</th><th>Order</th><th>What happened</th><th>Amount</th><th>Transaction</th></tr></thead>
              <tbody>
                {tx.records.map((r) => (
                  <tr key={`${r.txHash}-${r.logIndex}`}>
                    <td>{fmtDate(r.at)}</td>
                    <td><button className="link" onClick={() => go("order", r.orderId)}>#{r.orderId}</button></td>
                    <td>{LABEL[r.event] || r.event}</td>
                    <td><b>{fmtEth(r.amountEth)}</b></td>
                    <td><code>{short(r.txHash, 6)}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Details>
    </div>
  );
}
