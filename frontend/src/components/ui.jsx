import React, { createContext, useContext, useState, useCallback, useRef } from "react";

// ------------------------------------------------------------------ icons (inline, no library)
const PATHS = {
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  plus: "M12 5v14M5 12h14",
  wallet: "M3 7h16a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm0 0V6a2 2 0 012-2h12M16 14h.01",
  bell: "M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0",
  globe: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18",
  check: "M5 12.5l4.5 4.5L19 7",
  alert: "M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  truck: "M1 6h13v10H1zM14 10h4l3 3v3h-7M6 19a2 2 0 100-4 2 2 0 000 4zM18 19a2 2 0 100-4 2 2 0 000 4z",
  flask: "M9 3h6M10 3v6L4.5 19a2 2 0 001.8 3h11.4a2 2 0 001.8-3L14 9V3M7 15h10",
  factory: "M2 21V9l6 4V9l6 4V5h4v16H2zM6 17h.01M10 17h.01M14 17h.01",
  user: "M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z",
  arrow: "M5 12h14M13 5l7 7-7 7",
  back: "M19 12H5M11 19l-7-7 7-7",
  thermo: "M14 14.8V4a2 2 0 10-4 0v10.8a4 4 0 104 0z",
  drop: "M12 2.7s7 6.3 7 11.3a7 7 0 11-14 0c0-5 7-11.3 7-11.3z",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 118 0v4",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4",
  x: "M18 6L6 18M6 6l12 12",
  info: "M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01",
  pin: "M12 22s7-6.5 7-12a7 7 0 10-14 0c0 5.5 7 12 7 12zM12 12a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  file: "M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9l-6-6zM14 3v6h6M8 13h8M8 17h5",
  coin: "M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v12M15 9.5c0-1.4-1.3-2-3-2s-3 .8-3 2 1.3 1.8 3 2.3 3 1 3 2.2-1.3 2-3 2-3-.7-3-2",
  clock: "M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2",
  box: "M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8",
  gavel: "M14 13l-8.5 8.5a2 2 0 01-3-3L11 10M16 16l6-6M8 8l6-6M7 9l8 8M5 5l5 5",
};
export const Icon = ({ name, size = 20, ...rest }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
    <path d={PATHS[name] || PATHS.info} />
  </svg>
);

/** The Mango Chain logo mark (image) */
export const Logo = ({ size = 44 }) => (
  <img className="logo-img" src="/images/logo-mark.png" style={{ height: size, width: "auto" }} alt="Mango Chain logo" decoding="async" />
);

/** "MANGO CHAIN" written beside the mark, orange + navy like the logo */
export const Wordmark = () => <span className="wordmark"><b>MANGO</b> <i>CHAIN</i></span>;

// ------------------------------------------------------------------ helpers
export const timeAgo = (iso) => {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "");
export const fmtEth = (v) => `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 4 })} ETH`;
export const short = (h, n = 6) => (h ? `${h.slice(0, n + 2)}…${h.slice(-4)}` : "");

const STATUS = {
  Created: ["Order placed", "info"], ProductionLogged: ["Waiting for inspection", "info"], QualityPassed: ["Ready to ship", "good"],
  QualityFailed: ["Quality failed", "bad"], InTransit: ["On the way", "warn"], Completed: ["Completed and paid", "good"],
  Disputed: ["Dispute open", "bad"], Cancelled: ["Cancelled", "muted"], Delivered: ["Delivered, please confirm", "warn"],
};
export const StatusBadge = ({ status }) => <span className={`badge ${STATUS[status]?.[1] || "muted"}`}>{STATUS[status]?.[0] || status}</span>;

/** Who has to do what next, in plain words. */
export function nextStep(order, role) {
  const s = order.status;
  const mk = (who, text, mine, icon, tone) => ({ who, text, mine: mine || false, icon, tone: tone || "" });
  switch (s) {
    case "Created": return mk("Manufacturer", "Log the production details", role === "Manufacturer", "factory");
    case "ProductionLogged": return mk("Inspection agency", "Inspect the goods and record the quality", role === "Inspector", "flask");
    case "QualityPassed": return mk("Shipping company", "Start the shipment", role === "Shipper", "truck");
    case "QualityFailed": return mk("Manufacturer", "Quality failed. Log the corrected production", role === "Manufacturer", "alert", "stop");
    case "InTransit": return mk("Shipping company", "Enter readings on the way, then mark the goods as delivered", role === "Shipper", "truck");
    case "Delivered": return mk("Importer", "The goods have arrived. Check them and confirm to release the payment", role === "Importer", "check");
    case "Completed": return mk("", "Done. The payment has been released", false, "check", "done");
    case "Disputed": return mk("Bank", "The order is frozen. The bank decides where the money goes", role === "Bank", "gavel", "stop");
    case "Cancelled": return mk("", "Cancelled. The payment was refunded to the importer", false, "x", "stop");
    default: return mk("", s, false, "info");
  }
}
export const needsMe = (role, order) => nextStep(order, role).mine;

// ------------------------------------------------------------------ toast + confirm
const Ctx = createContext(null);
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const id = useRef(0);

  const dismiss = useCallback((i) => setToasts((t) => t.filter((x) => x.id !== i)), []);
  const toast = useCallback((t) => {
    const i = ++id.current;
    setToasts((all) => [...all, { id: i, ...t }]);
    setTimeout(() => dismiss(i), t.type === "error" ? 12000 : 8000);
  }, [dismiss]);
  const confirm = useCallback((opts) => new Promise((resolve) => setDialog({ ...opts, resolve })), []);
  const close = (v) => { dialog.resolve(v); setDialog(null); };

  return (
    <Ctx.Provider value={{ toast, confirm }}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type || ""}`} role="status">
            <div className="t"><span>{t.title}</span><button onClick={() => dismiss(t.id)} aria-label="Close">×</button></div>
            {t.body && <div className="small muted">{t.body}</div>}
            {t.consensus && (
              <details>
                <summary>Network confirmation: {t.consensus.valid} of {t.consensus.N} validators agreed (needed {t.consensus.quorum})</summary>
                <div className="votes">
                  {t.consensus.votes.map((v) => (
                    <span key={v.node} className={`vote ${v.vote === 1 ? "" : v.vote === 0 ? "no" : "off"}`}>
                      {v.node}: {v.vote === null ? "offline" : v.vote === 1 ? "valid" : "invalid"}{v.note === "byzantine" ? " (faulty)" : ""}
                    </span>
                  ))}
                </div>
                {t.tx && <div className="tiny muted" style={{ marginTop: 6 }}>Block #{t.tx.blockNumber} · {short(t.tx.txHash, 8)}</div>}
              </details>
            )}
          </div>
        ))}
      </div>
      {dialog && (
        <div className="modal-bg" onClick={() => close(false)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3>{dialog.title}</h3>
            <div className="muted">{dialog.body}</div>
            <div className="btn-row">
              <button className="btn" onClick={() => close(false)}>{dialog.cancel || "Go back"}</button>
              <button className={`btn ${dialog.danger ? "danger" : "primary"}`} onClick={() => close(true)}>{dialog.ok || "Yes, continue"}</button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

// ------------------------------------------------------------------ building blocks
export const Card = ({ title, icon, right, children, className = "" }) => (
  <section className={`card ${className}`}>
    {(title || right) && (
      <header className="card-head">
        <div>{icon && <span className="ico"><Icon name={icon} size={18} /></span>}<h3>{title}</h3></div>
        <div>{right}</div>
      </header>
    )}
    {children}
  </section>
);

export const PageHead = ({ title, children, right }) => (
  <div className="page-head row-between">
    <div><h1>{title}</h1>{children && <p>{children}</p>}</div>
    {right}
  </div>
);

export const Restricted = ({ what }) => (
  <div className="restricted"><Icon name="lock" /><span><b>Hidden for your role.</b> The access rules do not let your role see {what} information.</span></div>
);

export const Empty = ({ icon = "box", children }) => <div className="empty"><Icon name={icon} size={34} /><div>{children}</div></div>;

export const Note = ({ tone = "info", icon = "info", children }) => (
  <div className={`note ${tone}`}><Icon name={icon} size={20} /><div>{children}</div></div>
);

export function Field({ label, hint, unit, children, ...input }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children || (
        <span className={unit ? "input-unit" : undefined}>
          <input className={`input ${input.invalid ? "bad" : ""}`} {...strip(input)} />
          {unit && <span>{unit}</span>}
        </span>
      )}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}
const strip = ({ invalid, ...rest }) => rest;

export function NextStep({ order, role }) {
  const n = nextStep(order, role);
  return (
    <div className={`next ${n.mine ? "mine" : ""} ${n.tone}`}>
      <span className="ico"><Icon name={n.icon} size={26} /></span>
      <div>
        <small>{n.tone === "done" ? "Finished" : n.tone === "stop" && !n.mine ? "Stopped" : n.mine ? "Your turn" : `Waiting for ${n.who}`}</small>
        <strong>{n.mine ? n.text : n.who && n.tone !== "stop" ? n.text : n.text}</strong>
      </div>
    </div>
  );
}

export function Stepper({ order }) {
  const s = order.status;
  const rank = { Created: 1, ProductionLogged: 2, QualityFailed: 2, QualityPassed: 3, InTransit: 3, Delivered: 4, Completed: 5, Disputed: -1, Cancelled: -1 };
  const at = rank[s];
  const halted = s === "Disputed" || s === "Cancelled";
  const steps = ["Order placed", "Production", "Quality check", "Shipping", "Delivered and paid"];
  return (
    <ol className={`stepper ${halted ? "halted" : ""}`}>
      {steps.map((label, i) => {
        let cls = halted ? (i === 0 ? "done" : "") : i < at ? "done" : i === at ? "current" : "";
        if (s === "Completed") cls = "done";
        if (s === "QualityFailed" && i === 2) cls = "failed";
        const ico = cls === "done" ? "check" : cls === "failed" ? "x" : null;
        return (
          <li key={label} className={cls}>
            <span className="dot">{ico ? <Icon name={ico} size={18} /> : i + 1}</span>
            <span>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** A bar that shows the allowed zone (green) and where the latest value sits. */
export function Gauge({ label, icon, value, range, unit }) {
  const span = range.max - range.min || 1;
  const lo = range.min - span * 0.6, hi = range.max + span * 0.6;
  const pos = (v) => `${Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))}%`;
  const bad = value !== null && (value < range.min || value > range.max);
  return (
    <div className={`gauge ${bad ? "bad" : ""}`}>
      <div className="top">
        <span><Icon name={icon} size={16} /> {label}</span>
        <span className="val">{value === null ? "no data" : `${value} ${unit}`}</span>
      </div>
      <div className="track">
        <div className="zone" style={{ left: pos(range.min), width: `calc(${pos(range.max)} - ${pos(range.min)})` }} />
        {value !== null && <div className="pin" style={{ left: pos(value) }} />}
      </div>
      <div className="scale"><span>allowed {range.min} to {range.max} {unit}</span><span>{value === null ? "" : bad ? "Out of range" : "OK"}</span></div>
    </div>
  );
}

export function AlertList({ alerts, withOrder, onOpen }) {
  if (!alerts.length) return <Empty icon="shield">No alerts. Everything is within the agreed conditions.</Empty>;
  const bad = (k) => ["QualityFailed", "TemperatureOutOfRange", "HumidityOutOfRange", "Dispute"].includes(k);
  const title = (k) => ({ QualityFailed: "Quality failed", TemperatureOutOfRange: "Temperature out of range", HumidityOutOfRange: "Humidity out of range", PenaltyApplied: "Penalty added", LateDelivery: "Late delivery", Dispute: "Dispute raised" }[k] || k);
  return (
    <ul className="alerts">
      {alerts.map((a, i) => (
        <li key={i} className={`alert ${bad(a.kind) ? "bad" : ""}`}>
          <Icon name="alert" size={20} />
          <div style={{ flex: 1 }}>
            <strong>{title(a.kind)}{withOrder && <span className="muted"> · order #{a.orderId}</span>}</strong>
            <div className="small">{a.message}</div>
            <small>{timeAgo(a.at)}</small>
          </div>
          {withOrder && onOpen && <button className="link small" onClick={() => onOpen(a.orderId)}>Open</button>}
        </li>
      ))}
    </ul>
  );
}

export const IntegrityTag = ({ value }) =>
  value === "verified" ? <span className="badge good"><Icon name="shield" size={14} /> matches blockchain</span>
    : value === "TAMPERED" ? <span className="badge bad"><Icon name="alert" size={14} /> changed after logging!</span>
      : <span className="badge muted">record missing</span>;

/** A section that is closed until the user wants it. */
export function Details({ title, icon, children, open = false }) {
  return (
    <details className="details" open={open}>
      <summary><Icon name={icon} size={18} /> {title}</summary>
      <div className="details-body">{children}</div>
    </details>
  );
}
