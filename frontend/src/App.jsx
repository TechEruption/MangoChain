import React, { useState, useEffect, useRef } from "react";
import { api, session } from "./api.js";
import { Icon, Logo, Wordmark, UiProvider, useUi } from "./components/ui.jsx";
import Login from "./pages/Login.jsx";
import Landing from "./pages/Landing.jsx";
import Orders from "./pages/Orders.jsx";
import NewOrder from "./pages/NewOrder.jsx";
import OrderDetail from "./pages/OrderDetail.jsx";
import Payments from "./pages/Payments.jsx";
import AlertsPage from "./pages/AlertsPage.jsx";
import Network from "./pages/Network.jsx";

const NAV = {
  Importer:     ["orders", "new", "payments", "alerts", "network"],
  Manufacturer: ["orders", "payments", "alerts", "network"],
  Inspector:    ["orders", "alerts", "network"],
  Shipper:      ["orders", "alerts", "network"],
  Bank:         ["orders", "payments", "network"],
  Admin:        ["network"],
};
const META = {
  orders: ["Orders", "list"], new: ["New order", "plus"],
  payments: ["Payments", "wallet"], alerts: ["Alerts", "bell"], network: ["Network", "globe"],
};

// #/orders, #/order/3 ...
const parseHash = () => {
  const [page, id] = window.location.hash.replace(/^#\/?/, "").split("/");
  const n = Number(id);
  return { page: page || null, id: Number.isInteger(n) && n > 0 ? n : null };
};

export default function App() {
  return <UiProvider><Shell /></UiProvider>;
}

function Shell() {
  const [user, setUser] = useState(() => session.get()?.user || null);
  const [route, setRoute] = useState(parseHash);
  const [health, setHealth] = useState(null);
  const [unseen, setUnseen] = useState(0);
  const { toast } = useUi();

  const go = (page, id = null) => { window.location.hash = id ? `/${page}/${id}` : page ? `/${page}` : "/"; window.scrollTo(0, 0); };
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const allowed = user ? NAV[user.role] : [];
  const page = user && (route.page === "order" && route.id ? "order" : allowed.includes(route.page) ? route.page : allowed[0]);

  useEffect(() => {
    let alive = true;
    const tick = () => api("/health").then((h) => alive && setHealth(h)).catch(() => alive && setHealth({ ok: false }));
    tick();
    const t = setInterval(tick, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  // notifications: poll alerts every few seconds, toast new ones, badge the unseen count
  const lastToast = useRef(null);
  useEffect(() => {
    if (!user || !["Importer", "Manufacturer", "Inspector", "Shipper"].includes(user.role)) return;
    const key = `mango_seen_${user.username}`;
    const stored = localStorage.getItem(key);
    const seen = new Set(stored ? JSON.parse(stored) : []);
    let firstRun = stored === null;
    let alive = true;
    const idOf = (a) => `${a.orderId}|${a.kind}|${a.at}|${a.message}`;
    const save = () => localStorage.setItem(key, JSON.stringify([...seen].slice(-300)));
    const poll = async () => {
      try {
        const list = await api("/alerts");
        if (!alive) return;
        if (firstRun) { list.forEach((a) => seen.add(idOf(a))); firstRun = false; save(); }
        if (window.location.hash.startsWith("#/alerts")) {
          list.forEach((a) => seen.add(idOf(a)));
          save();
          setUnseen(0);
          return;
        }
        const fresh = list.filter((a) => !seen.has(idOf(a)));
        setUnseen(fresh.length);
        if (fresh[0] && lastToast.current !== idOf(fresh[0])) {
          lastToast.current = idOf(fresh[0]);
          toast({ type: "warn", title: `New alert on order #${fresh[0].orderId}`, body: fresh[0].message });
        }
      } catch { /* ignore */ }
    };
    poll();
    const t = setInterval(poll, 5000);
    window.addEventListener("hashchange", poll);
    return () => { alive = false; clearInterval(t); window.removeEventListener("hashchange", poll); };
  }, [user]); // eslint-disable-line

  if (!user) {
    if (route.page === "login") return <Login health={health} onBack={() => go("")} onLogin={(u) => { setUser(u); window.location.hash = "/orders"; }} />;
    return <Landing onSignIn={() => go("login")} />;
  }

  const logout = () => { session.clear(); setUser(null); window.location.hash = "/"; window.scrollTo(0, 0); };

  let view;
  switch (page) {
    case "orders": view = <Orders user={user} go={go} />; break;
    case "new": view = <NewOrder go={go} />; break;
    case "order": view = <OrderDetail key={route.id} user={user} id={route.id} go={go} />; break;
    case "payments": view = <Payments user={user} go={go} />; break;
    case "alerts": view = <AlertsPage go={go} />; break;
    case "network": view = <Network user={user} />; break;
    default: view = null;
  }
  const active = page === "order" ? "orders" : page;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><Logo size={40} /><Wordmark /></div>
        <nav className="nav" aria-label="Main">
          {allowed.map((p) => (
            <button key={p} className={active === p ? "active" : ""} onClick={() => go(p)}>
              <Icon name={META[p][1]} size={20} /> {META[p][0]}
              {p === "alerts" && unseen > 0 && <span className="count">{unseen}</span>}
            </button>
          ))}
        </nav>
        <div className="me">
          <span className="name">{user.label}</span>
          {user.label !== user.role && <span className="role-pill">{user.role}</span>}
          <span className="addr" title="Your blockchain wallet address">Wallet {user.address.slice(0, 8)}…{user.address.slice(-6)}</span>
          <button className="link" onClick={logout}>Log out</button>
        </div>
      </aside>
      <main className="main">
        <div className="mobile-top">
          <div className="brand"><Logo size={36} /><Wordmark /></div>
          <button className="link" onClick={logout}>Log out</button>
        </div>
        {health && !health.ok && (
          <div className="banner">
            {!health.chainReachable ? "The blockchain is not running. Start it with: npm run dev"
              : !health.contractDeployed ? "The smart contract is not deployed yet. Run: npm run deploy" : "The backend is not responding."}
          </div>
        )}
        {view}
      </main>
    </div>
  );
}
