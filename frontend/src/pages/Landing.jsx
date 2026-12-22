import React, { useEffect, useRef } from "react";
import { Icon, Logo, Wordmark } from "../components/ui.jsx";

const STEPS = [
  ["box", "Order", "The importer orders and the payment is locked in escrow."],
  ["factory", "Production", "The manufacturer logs the batch."],
  ["flask", "Quality", "The inspection agency checks it."],
  ["truck", "Shipping", "Temperature and humidity are recorded on the way."],
  ["check", "Payment", "The importer confirms delivery and the money is released."],
];

const ROLES = [
  ["box", "Importer"],
  ["factory", "Manufacturer"],
  ["flask", "Inspection agency"],
  ["truck", "Shipping company"],
  ["coin", "Bank"],
];

const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** Reveal-on-scroll, parallax and the step progress line. Does nothing when the user prefers reduced motion. */
function useScrollEffects(ref) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const reveals = root.querySelectorAll(".reveal");

    if (reduce || !("IntersectionObserver" in window)) {
      reveals.forEach((e) => e.classList.add("in"));
      return undefined;
    }

    root.classList.add("anim");
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
    }, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" });
    reveals.forEach((e) => io.observe(e));

    const parallax = root.querySelectorAll("[data-speed]");
    const flow = root.querySelector(".flow");
    const steps = flow ? [...flow.children] : [];
    let raf = 0;
    const update = () => {
      raf = 0;
      root.classList.toggle("scrolled", window.scrollY > 8);
      parallax.forEach((el) => {
        const r = el.getBoundingClientRect();
        const off = r.top + r.height / 2 - window.innerHeight / 2;
        el.style.setProperty("--py", `${(-off * parseFloat(el.dataset.speed)).toFixed(1)}px`);
      });
      if (flow) {
        const r = flow.getBoundingClientRect();
        const p = Math.min(1, Math.max(0, (window.innerHeight * 0.75 - r.top) / (r.height + window.innerHeight * 0.1)));
        flow.style.setProperty("--p", p.toFixed(3));
        steps.forEach((li, i) => li.classList.toggle("lit", p >= (i + 0.4) / steps.length));
      }
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
      root.classList.remove("anim");
    };
  }, [ref]);
}

export default function Landing({ onSignIn }) {
  const ref = useRef(null);
  useScrollEffects(ref);

  return (
    <div className="land" ref={ref}>
      <header className="land-head">
        <div className="land-wrap land-head-in">
          <a className="brand dark" href="#/" aria-label="Mango Chain, back to top" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
            <Logo size={48} />
            <Wordmark />
          </a>
          <button className="btn primary" onClick={onSignIn}>Sign in</button>
        </div>
      </header>

      <section className="land-hero">
        <div className="land-wrap hero-grid">
          <div className="hero-text">
            <h1>Mango pulp trade, on a blockchain.</h1>
            <p>Order, quality check, shipping and payment in one shared record. The money moves only when everyone has done their part.</p>
            <div className="btn-row">
              <button className="btn primary big" onClick={onSignIn}>Sign in <Icon name="arrow" size={18} /></button>
              <button className="btn big" onClick={() => scrollTo("how")}>How it works</button>
            </div>
          </div>

          <div className="collage" aria-hidden="true">
            <div className="shot shot-main" data-speed="0.05">
              <img src="/images/orchard-box.webp" alt="" width="1129" height="630" decoding="async" />
            </div>
            <div className="shot shot-sub" data-speed="-0.07" />
            <div className="float-chip c1"><span><Icon name="check" size={16} /></span>Quality passed</div>
            <div className="float-chip c2"><span><Icon name="coin" size={16} /></span>Payment released</div>
          </div>
        </div>
      </section>

      <section id="how" className="land-sec">
        <div className="land-wrap">
          <h2 className="reveal">How it works</h2>
          <ol className="flow">
            {STEPS.map(([ico, title, text], i) => (
              <li key={title} className="reveal" style={{ "--d": `${i * 90}ms` }}>
                <span className="flow-ico"><Icon name={ico} size={24} /><b>{i + 1}</b></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="land-sec tight">
        <div className="land-wrap">
          <figure className="banner reveal">
            <div className="banner-img" data-speed="0.12" role="img" aria-label="Mangoes in a basket next to a packed delivery box" />
            <figcaption>Every box has a record.</figcaption>
          </figure>
        </div>
      </section>

      <section id="who" className="land-sec alt">
        <div className="land-wrap">
          <h2 className="reveal">Who uses it</h2>
          <ul className="who">
            {ROLES.map(([ico, name], i) => (
              <li key={name} className="reveal" style={{ "--d": `${i * 70}ms` }}><span className="lico"><Icon name={ico} size={22} /></span>{name}</li>
            ))}
          </ul>
          <div className="btn-row center reveal"><button className="btn primary big" onClick={onSignIn}>Sign in</button></div>
        </div>
      </section>

      <footer className="land-foot">
        <div className="land-wrap foot-row">
          <div className="brand"><Logo size={38} /><Wordmark /></div>
          <div className="foot-note">
            <span>Made by <strong>Soumabha Mahapatra</strong></span>
            <span>© 2026 Mango Chain</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
