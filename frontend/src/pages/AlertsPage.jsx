import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { Card, PageHead, AlertList } from "../components/ui.jsx";

export default function AlertsPage({ go }) {
  const [alerts, setAlerts] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => api("/alerts").then((a) => alive && setAlerts(a)).catch(() => {});
    load();
    const t = setInterval(load, 4000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return (
    <div className="narrow">
      <PageHead title="Alerts">Raised automatically when quality fails, a reading is out of range, delivery is late, or a dispute opens.</PageHead>
      <Card>{alerts ? <AlertList alerts={alerts} withOrder onOpen={(id) => go("order", id)} /> : <p className="muted">Loading…</p>}</Card>
    </div>
  );
}
