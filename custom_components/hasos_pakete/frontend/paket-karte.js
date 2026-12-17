/*
 * paket-karte.js  –  v1.2.0
 * Home Assistant Custom Card: custom:paket-karte
 *
 * Datenquelle: Integration „HasOS Pakete“ (HACS, txmscr/HasOS_Mail, hasos_pakete)
 *              – liest alle sensor.paket_<nummer> automatisch ein.
 *
 * Kachel:  nur zwei Zahlen: Pakete „Versendet“ und „In Zustellung“.
 *          Klick auf eine Zahl öffnet das Pop-up mit genau dieser Gruppe.
 * Pop-up:  alle Pakete genau aufgelistet (In Zustellung, Abholbereit,
 *          Versendet nach Liefertag, Problem, Zugestellt, Verschickt),
 *          Filter oben, jedes Paket anklickbar.
 * Paket-Pop-up: Liefertag + Zeitfenster, Fortschritt, Standort, Abholpunkt,
 *          Zoll, kompletter Sendungsverlauf, Sendungsverfolgung öffnen,
 *          Aktualisieren, „Erhalten“ (mit Rückfrage).
 */
(() => {
  const VERSION = '1.2.0';

  /* ---------- Hilfsfunktionen ---------- */
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const fire = (node, type, detail) =>
    node.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const toCssColor = (c, fallback) => {
    if (Array.isArray(c) && c.length >= 3) return `rgb(${c[0]},${c[1]},${c[2]})`;
    if (typeof c === 'string' && c.trim()) return c.trim();
    return fallback;
  };

  /* Helligkeit einer Farbe (#hex oder [r,g,b]) – für dunkle Schrift auf hellen Blöcken */
  const isLight = (c) => {
    let r, g, b;
    if (Array.isArray(c) && c.length >= 3) [r, g, b] = c;
    else {
      const m = String(c || '').trim().match(/^#?([0-9a-f]{6})/i);
      if (!m) return false;
      const n = parseInt(m[1], 16);
      r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255;
    }
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
  };
  const colorOk = (c) => Array.isArray(c)
    || /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([^;{}<>"']*\)|var\(--[\w-]+\)|[a-z]+)$/i.test(String(c || '').trim());

  const COLORS = {
    shipped: '#5b9bd5',
    delivery: '#e8a33d',
    pickup: '#a77fd8',
    delivered: '#6dbf94',
    problem: '#d65454',
    accent: '#e8c766',
  };

  const GRADIENT_POS = {
    oben_rechts: '100% 0%',
    oben_links: '0% 0%',
    unten_rechts: '100% 100%',
    unten_links: '0% 100%',
    oben: '50% 0%',
    unten: '50% 100%',
    mitte: '50% 50%',
  };

  /* Status der Integration -> Gruppe, Text, Farbe, Symbol */
  const STATUS = {
    pre_transit: { group: 'shipped', label: 'Angekündigt', icon: 'mdi:email-fast-outline' },
    in_transit: { group: 'shipped', label: 'Unterwegs', icon: 'mdi:truck-fast-outline' },
    at_delivery_depot: { group: 'shipped', label: 'Im Zustelldepot', icon: 'mdi:warehouse' },
    out_for_delivery: { group: 'delivery', label: 'In Zustellung', icon: 'mdi:truck-delivery' },
    awaiting_pickup: { group: 'pickup', label: 'Abholbereit', icon: 'mdi:store-marker-outline' },
    delivered: { group: 'delivered', label: 'Zugestellt', icon: 'mdi:package-variant-closed-check' },
    exception: { group: 'problem', label: 'Problem', icon: 'mdi:alert-circle-outline' },
    cancelled: { group: 'cancelled', label: 'Storniert', icon: 'mdi:cancel' },
    unknown: { group: 'problem', label: 'Unbekannt', icon: 'mdi:help-circle-outline' },
  };

  const GROUPS = {
    delivery: { title: 'In Zustellung', icon: 'mdi:truck-delivery' },
    pickup: { title: 'Abholbereit', icon: 'mdi:store-marker-outline' },
    shipped: { title: 'Versendet', icon: 'mdi:truck-fast-outline' },
    problem: { title: 'Problem', icon: 'mdi:alert-circle-outline' },
    delivered: { title: 'Zugestellt', icon: 'mdi:package-variant-closed-check' },
    outgoing: { title: 'Von dir verschickt', icon: 'mdi:package-up' },
    cancelled: { title: 'Storniert', icon: 'mdi:cancel' },
  };
  const GROUP_ORDER = ['delivery', 'pickup', 'shipped', 'problem', 'delivered', 'outgoing', 'cancelled'];

  /* Paketdienste: Abzeichen-Farben */
  const CARRIERS = {
    dhl: { bg: '#ffcc00', fg: '#d40511', txt: 'DHL', name: 'DHL' },
    dpd: { bg: '#dc0032', fg: '#fff', txt: 'DPD', name: 'DPD' },
    gls: { bg: '#061ab1', fg: '#ffd100', txt: 'GLS', name: 'GLS' },
    hermes: { bg: '#0091cd', fg: '#fff', txt: 'H', name: 'Hermes' },
    ups: { bg: '#351c15', fg: '#ffb500', txt: 'UPS', name: 'UPS' },
    amazon: { bg: '#232f3e', fg: '#ff9900', txt: 'a', name: 'Amazon' },
    ebay: { bg: '#f5f5f5', fg: '#e53238', txt: 'eb', name: 'eBay' },
    aliexpress: { bg: '#e43225', fg: '#fff', txt: 'AE', name: 'AliExpress' },
    eventim: { bg: '#002b55', fg: '#ffd500', txt: 'EV', name: 'Eventim' },
    other: { bg: 'rgba(255,255,255,0.14)', fg: '#d6d6d6', icon: 'mdi:package-variant', name: 'Sonstige' },
  };
  const carrierInfo = (k) => CARRIERS[(k || '').toLowerCase()] || CARRIERS.other;

  const badge = (key, cls = '') => {
    const c = carrierInfo(key);
    const inner = c.icon ? `<ha-icon icon="${c.icon}"></ha-icon>` : esc(c.txt);
    return `<div class="badge ${cls} ${c.txt && c.txt.length >= 3 ? 'long' : ''}" style="background:${c.bg};color:${c.fg}">${inner}</div>`;
  };

  /* ---------- Datum & Zeit ---------- */
  const DAYS = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'];
  const DAYS_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

  /* "YYYY-MM-DD" als lokales Datum, sonst Date.parse */
  const parseDay = (s) => {
    if (!s) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    const d = new Date(s);
    return isNaN(d) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
  };
  const parseTime = (s) => {
    if (!s) return null;
    const d = new Date(s);
    return isNaN(d) ? null : d;
  };
  const startOfToday = () => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  };
  const dayDiff = (d) => (d ? Math.round((d - startOfToday()) / 86400e3) : null);

  const fmtDayShort = (d) => `${DAYS[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
  const fmtDay = (d) => {
    if (!d) return '';
    const diff = dayDiff(d);
    if (diff === 0) return 'Heute';
    if (diff === 1) return 'Morgen';
    if (diff === 2) return 'Übermorgen';
    if (diff === -1) return 'Gestern';
    return fmtDayShort(d);
  };
  const fmtClock = (d) => (d ? d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '');
  const fmtWindow = (from, to) => {
    const f = parseTime(from), t = parseTime(to);
    if (f && t) return `${fmtClock(f)}–${fmtClock(t)} Uhr`;
    if (f) return `ab ${fmtClock(f)} Uhr`;
    if (t) return `bis ${fmtClock(t)} Uhr`;
    return '';
  };
  const fmtStamp = (s) => {
    const d = parseTime(s);
    if (!d) return '';
    return `${fmtDay(new Date(d.getFullYear(), d.getMonth(), d.getDate()))}, ${fmtClock(d)}`;
  };
  const ago = (s) => {
    const d = parseTime(s);
    if (!d) return '–';
    const sec = (Date.now() - d.getTime()) / 1000;
    if (sec < 60) return 'gerade eben';
    const m = Math.floor(sec / 60);
    if (m < 60) return `vor ${m} Min.`;
    const h = Math.floor(m / 60);
    if (h < 48) return `vor ${h} Std.`;
    return `vor ${Math.floor(h / 24)} Tagen`;
  };

  /* ---------- Paket aus Sensor lesen ---------- */
  function readParcel(id, st) {
    const a = st.attributes || {};
    const status = STATUS[st.state] ? st.state : 'unknown';
    const s = STATUS[status];
    const eta = parseDay(a.eta_date);
    const etaLast = parseDay(a.eta_latest);
    let group = s.group;
    if (a.outgoing) group = 'outgoing';
    return {
      id,
      status,
      group,
      label: s.label,
      icon: s.icon,
      carrier: a.carrier || 'other',
      carrierName: a.carrier_name || carrierInfo(a.carrier).name,
      viaCarrier: a.tracking_carrier && a.tracking_carrier !== a.carrier ? a.tracking_carrier : null,
      number: a.number || '',
      trackingRef: a.tracking_ref || '',
      name: a.name || a.number || st.attributes.friendly_name || id,
      more: Number(a.more_items) || 0,
      gift: !!a.gift,
      outgoing: !!a.outgoing,
      eta,
      etaLast: etaLast && eta && etaLast.getTime() !== eta.getTime() ? etaLast : null,
      etaFrom: a.eta_from,
      etaTo: a.eta_to,
      daysUntil: a.days_until ?? (eta ? dayDiff(eta) : null),
      location: a.location || '',
      pickupPoint: a.pickup_point || '',
      pickupUntil: parseDay(a.pickup_until),
      statusText: a.status_text || '',
      lastUpdate: a.last_update,
      stale: !!a.stale,
      progress: Number(a.progress) || 0,
      deliveredAt: a.delivered_at,
      manualDelivered: !!a.manual_delivered,
      assumedDelivered: !!a.assumed_delivered,
      events: Array.isArray(a.events) ? a.events : [],
      trackingUrl: a.tracking_url || '',
      customsAmount: a.customs_amount,
      customsCurrency: a.customs_currency || 'EUR',
      customsCash: !!a.customs_cash,
      hasCode: !!a.has_delivery_code,
      owner: a.owner || '',
    };
  }

  /* Liefertext: "Heute · 10:00–12:00 Uhr", "Fr. 19.12. – Mo. 22.12." */
  function etaText(p) {
    if (p.group === 'delivered') {
      return p.deliveredAt ? `Zugestellt ${fmtStamp(p.deliveredAt)}` : p.assumedDelivered ? 'Abgeschlossen (ohne Zustellbestätigung)' : 'Zugestellt';
    }
    if (p.group === 'pickup') {
      return p.pickupUntil ? `Abholbar bis ${fmtDay(p.pickupUntil)}` : 'Liegt zur Abholung bereit';
    }
    if (p.status === 'out_for_delivery' && !p.eta) {
      const w = fmtWindow(p.etaFrom, p.etaTo);
      return w ? `Heute · ${w}` : 'Heute';
    }
    if (!p.eta) return p.status === 'pre_transit' ? 'Liefertag noch offen' : 'Kein Liefertag bekannt';
    let t = p.etaLast ? `${fmtDay(p.eta)} – ${fmtDay(p.etaLast)}` : fmtDay(p.eta);
    const w = fmtWindow(p.etaFrom, p.etaTo);
    if (w) t += ` · ${w}`;
    return t;
  }

  /* ---------- Styles ---------- */
  const TILE_CSS = `
    :host { display:block; height:100%; }
    ha-card.tile {
      --s:1;
      position:relative; height:100%; min-height:150px; box-sizing:border-box;
      padding:calc(var(--s) * 14px); border-radius:22px; cursor:pointer; overflow:hidden;
      background:var(--pk-bg, linear-gradient(160deg,#4a4a4c 0%,#353537 100%));
      border:1px solid rgba(255,255,255,0.06);
      display:flex; flex-direction:column; justify-content:space-between; gap:calc(var(--s) * 10px);
      color:#fff; -webkit-tap-highlight-color:transparent; transition:transform .12s ease, border-color .3s;
    }
    ha-card.tile::before {
      content:""; position:absolute; inset:0; pointer-events:none;
      background:var(--pk-glow, none); transition:background .4s;
    }
    ha-card.tile:active { transform:scale(.985); }
    ha-card.tile > * { position:relative; }
    .top { display:flex; justify-content:space-between; align-items:flex-start; gap:8px; }
    .icon {
      width:calc(var(--s) * 44px); height:calc(var(--s) * 44px); border-radius:50%; flex:0 0 auto;
      display:flex; align-items:center; justify-content:center;
      background:rgba(255,255,255,0.12); color:#bdbdbd; transition:all .25s;
    }
    .icon.on { background:var(--pk-accent); color:#2b2b2b; }
    .icon ha-icon { --mdc-icon-size:calc(var(--s) * 24px); }
    .stale { display:flex; align-items:center; gap:4px; font-size:calc(var(--s) * 12px); font-weight:600; color:#e0a63a; }
    .stale ha-icon { --mdc-icon-size:calc(var(--s) * 15px); }
    .stale[hidden] { display:none; }

    .counts { display:grid; grid-template-columns:1fr 1fr; gap:calc(var(--s) * 8px); }
    .cnt {
      border-radius:calc(var(--s) * 16px); padding:calc(var(--s) * 9px) calc(var(--s) * 10px);
      background:var(--pk-blockbg, rgba(255,255,255,0.06)); border:1.5px solid rgba(255,255,255,0.05);
      display:flex; align-items:center; gap:calc(var(--s) * 9px); min-width:0; transition:all .25s;
    }
    .cnt:hover { border-color:rgba(255,255,255,0.16); }
    .cnt .ci {
      width:calc(var(--s) * 34px); height:calc(var(--s) * 34px); border-radius:50%; flex:0 0 auto;
      display:flex; align-items:center; justify-content:center; background:rgba(255,255,255,0.08); color:#8d8d8d;
    }
    .cnt .ci ha-icon { --mdc-icon-size:calc(var(--s) * 19px); }
    .cnt .cv { min-width:0; }
    .cnt .n { font-size:calc(var(--s) * 24px); font-weight:800; line-height:1; color:#8d8d8d; }
    .cnt .l { font-size:calc(var(--s) * 11.5px); color:#9a9a9a; margin-top:calc(var(--s) * 3px); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .cnt.act { background:color-mix(in srgb, var(--c) 14%, var(--pk-blockbg, transparent)); border-color:var(--c); box-shadow:0 0 10px color-mix(in srgb, var(--c) 28%, transparent); }
    .cnt.act .ci { background:color-mix(in srgb, var(--c) 24%, transparent); color:var(--c); }
    .cnt.act .n { color:#fff; }
    .cnt.act .l { color:#d6d6d6; }

    .bottom { display:flex; justify-content:space-between; align-items:flex-end; gap:10px; min-width:0; }
    .bottom > div { min-width:0; }
    .name { font-size:calc(var(--s) * 17px); font-weight:700; line-height:1.2; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .sub { font-size:calc(var(--s) * 13px); margin-top:calc(var(--s) * 3px); color:#9a9a9a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .sub.on { color:var(--pk-delivery); }
    .sub.sh { color:var(--pk-shipped); }
    .sub[hidden] { display:none; }
    .empty { font-size:13px; color:#9a9a9a; }
    .bl-hell .cnt .n, .bl-hell .cnt.act .n { color:#1e1e1e; }
    .bl-hell .cnt .l, .bl-hell .cnt.act .l { color:#4a4a4a; }
    .bl-hell .cnt .ci { background:rgba(0,0,0,0.08); color:#555; }
  `;

  const POPUP_CSS = `
    * { box-sizing:border-box; }
    .backdrop {
      position:fixed; inset:0; z-index:9999; background:rgba(0,0,0,0.55);
      backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px);
      display:flex; align-items:center; justify-content:center; padding:16px;
      font-family:Roboto, "Noto Sans", "Segoe UI", sans-serif; color:#fff;
      animation:fade .18s ease;
    }
    @keyframes fade { from{opacity:0} to{opacity:1} }
    @keyframes pop { from{transform:scale(.96);opacity:0} to{transform:scale(1);opacity:1} }
    .dlg {
      position:relative; width:min(820px,96vw); max-height:92vh; overflow:auto;
      background:#2a2a2c; border-radius:26px; padding:22px;
      border:1px solid rgba(255,255,255,0.07); box-shadow:0 20px 60px rgba(0,0,0,0.5);
      animation:pop .2s ease;
    }
    .dlg::before { content:""; position:absolute; inset:0; pointer-events:none; border-radius:inherit; background:var(--pk-glow,none); }
    .dlg > * { position:relative; }
    .head { display:flex; align-items:center; gap:14px; margin-bottom:16px; }
    .h-ic { width:44px; height:44px; border-radius:50%; display:flex; align-items:center; justify-content:center; flex:0 0 auto;
      background:rgba(255,255,255,0.12); color:#bdbdbd; }
    .h-ic.on { background:var(--pk-accent); color:#2b2b2b; }
    .h-txt { flex:1; min-width:0; }
    .h-name { font-size:20px; font-weight:700; }
    .h-sub { font-size:13px; color:#9a9a9a; margin-top:2px; }
    .h-sub b { color:#e6e6e6; font-weight:600; }
    .hbtn {
      height:40px; border-radius:20px; border:none; cursor:pointer; padding:0 14px; flex:0 0 auto;
      display:flex; align-items:center; gap:6px; font-size:13px; font-weight:600;
      background:rgba(255,255,255,0.1); color:#e0e0e0; font-family:inherit;
    }
    .hbtn:hover { background:rgba(255,255,255,0.16); }
    .hbtn.close { width:40px; padding:0; justify-content:center; }
    .hbtn ha-icon { --mdc-icon-size:20px; }
    .hbtn.spin ha-icon { animation:spin 1s linear infinite; }
    @keyframes spin { to { transform:rotate(360deg); } }

    .flt { display:flex; gap:6px; background:#1d1d1f; border-radius:16px; padding:5px; margin-bottom:16px; overflow-x:auto; scrollbar-width:none; }
    .flt::-webkit-scrollbar { display:none; }
    .fb { flex:1 0 auto; height:38px; border:none; border-radius:12px; cursor:pointer; font-size:13px; font-weight:700; padding:0 12px;
      font-family:inherit; background:none; color:#e6e6e6; transition:all .15s; display:flex; align-items:center; justify-content:center; gap:6px; white-space:nowrap; }
    .fb:hover { background:rgba(255,255,255,0.06); }
    .fb.act { background:var(--pk-akzent,#efeae2); color:var(--pk-akzent-text,#222); }
    .fb i { font-style:normal; min-width:20px; height:20px; border-radius:10px; padding:0 6px; font-size:11.5px;
      display:inline-flex; align-items:center; justify-content:center; background:rgba(255,255,255,0.12); }
    .fb.act i { background:rgba(0,0,0,0.12); }

    .sec { margin-bottom:18px; }
    .sec:last-child { margin-bottom:0; }
    .sec-h { display:flex; align-items:center; gap:8px; font-size:13px; font-weight:700; color:#bdbdbd; margin:0 4px 8px;
      text-transform:uppercase; letter-spacing:.5px; }
    .sec-h ha-icon { --mdc-icon-size:17px; color:var(--c,#bdbdbd); }
    .sec-h span { margin-left:auto; font-weight:600; color:#8a8a8e; text-transform:none; letter-spacing:0; }
    .day { font-size:12px; font-weight:700; color:#8a8a8e; margin:10px 4px 6px; }
    .list { display:flex; flex-direction:column; gap:8px; }

    .pk { display:flex; align-items:center; gap:12px; padding:12px; border-radius:18px; cursor:pointer;
      background:var(--pk-blockbg, rgba(255,255,255,0.05)); border:1px solid rgba(255,255,255,0.05); transition:border-color .15s, background .15s; }
    .pk:hover { border-color:rgba(255,255,255,0.16); background:var(--pk-blockbg, rgba(255,255,255,0.07)); }
    .pk.g-delivery { border-color:color-mix(in srgb, var(--pk-delivery) 45%, transparent); background:color-mix(in srgb, var(--pk-delivery) 8%, var(--pk-blockbg, rgba(255,255,255,0.04))); }
    .pk.g-pickup { border-color:color-mix(in srgb, var(--pk-pickup) 40%, transparent); }
    .pk.g-problem { border-color:color-mix(in srgb, var(--pk-problem) 45%, transparent); }
    .pk.g-delivered, .pk.g-cancelled { opacity:.72; }
    .badge { width:42px; height:42px; border-radius:13px; flex:0 0 auto; display:flex; align-items:center; justify-content:center;
      font-weight:900; font-size:18px; letter-spacing:-.5px; font-family:Arial, sans-serif; box-shadow:inset 0 0 0 1px rgba(255,255,255,0.08); }
    .badge.long { font-size:13px; }
    .badge ha-icon { --mdc-icon-size:22px; }
    .badge.big { width:52px; height:52px; border-radius:16px; font-size:22px; }
    .badge.big.long { font-size:16px; }
    .pk-txt { flex:1; min-width:0; }
    .pk-name { font-size:15px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .pk-name small { color:#9a9a9a; font-weight:600; font-size:12.5px; margin-left:4px; }
    .pk-name ha-icon { --mdc-icon-size:15px; color:#e0a63a; vertical-align:-2px; margin-right:3px; }
    .pk-eta { font-size:13px; color:#d6d6d6; margin-top:3px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .pk-eta b { color:#fff; }
    .pk-meta { font-size:12px; color:#8d8d8d; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .prog { display:grid; grid-template-columns:repeat(5,1fr); gap:3px; margin-top:8px; max-width:260px; }
    .prog i { height:4px; border-radius:2px; background:rgba(255,255,255,0.1); }
    .prog i.on { background:var(--c); }
    .pill { flex:0 0 auto; display:flex; align-items:center; gap:5px; height:28px; padding:0 10px; border-radius:14px; font-size:12px; font-weight:700;
      background:color-mix(in srgb, var(--c) 18%, transparent); color:var(--c); white-space:nowrap; }
    .pill ha-icon { --mdc-icon-size:15px; }
    .chev { color:#6d6d70; --mdc-icon-size:20px; flex:0 0 auto; }
    .none { text-align:center; color:#8d8d8d; font-size:14px; padding:34px 10px; }
    .none ha-icon { --mdc-icon-size:42px; color:#5f5f62; display:block; margin:0 auto 10px; }
    .foot { margin-top:16px; text-align:center; font-size:12px; color:#7d7d80; }
    .foot button { background:none; border:none; color:#9a9a9a; font:inherit; text-decoration:underline; cursor:pointer; }

    /* Paket-Pop-up */
    .dt-back { position:fixed; inset:0; z-index:10000; background:rgba(0,0,0,0.5);
      display:flex; align-items:center; justify-content:center; padding:16px; animation:fade .15s ease;
      font-family:Roboto, "Noto Sans", "Segoe UI", sans-serif; color:#fff; }
    .dt { width:min(640px,96vw); max-height:92vh; overflow:auto; background:#2a2a2c; border-radius:28px; padding:22px;
      border:1px solid rgba(255,255,255,0.08); box-shadow:0 20px 60px rgba(0,0,0,0.6); animation:pop .18s ease; }
    .dt-head { display:flex; align-items:center; gap:14px; margin-bottom:16px; }
    .dt-txt { flex:1; min-width:0; }
    .dt-name { font-size:19px; font-weight:700; line-height:1.25; }
    .dt-name small { color:#9a9a9a; font-weight:600; font-size:13px; }
    .dt-sub { font-size:13px; color:#9a9a9a; margin-top:3px; }
    .dt-close { width:40px; height:40px; border-radius:50%; border:none; cursor:pointer; flex:0 0 auto;
      background:rgba(255,255,255,0.1); color:#e0e0e0; display:flex; align-items:center; justify-content:center; }

    .hero { border-radius:22px; padding:16px; margin-bottom:12px; position:relative; overflow:hidden;
      background:var(--pk-blockbg, #232325); border:1px solid rgba(255,255,255,0.05); }
    .hero::before { content:""; position:absolute; inset:0; pointer-events:none;
      background:radial-gradient(circle at 100% 0%, color-mix(in srgb, var(--c) 30%, transparent) 0%, transparent 70%); }
    .hero > * { position:relative; }
    .hero-top { display:flex; justify-content:space-between; align-items:center; gap:10px; }
    .hero-l { font-size:12.5px; color:#9a9a9a; }
    .hero-d { font-size:26px; font-weight:800; margin-top:4px; line-height:1.15; }
    .hero-w { font-size:14px; color:#d6d6d6; margin-top:3px; }
    .steps { display:grid; grid-template-columns:repeat(5,1fr); gap:4px; margin-top:16px; }
    .st { text-align:center; font-size:10.5px; color:#7d7d80; }
    .st i { display:block; height:6px; border-radius:3px; background:rgba(255,255,255,0.1); margin-bottom:6px; }
    .st.on { color:#d6d6d6; }
    .st.on i { background:var(--c); }
    .st.cur { color:#fff; font-weight:700; }
    .st.cur i { box-shadow:0 0 10px var(--c); }

    .info { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:8px; margin-bottom:12px; }
    .it { background:var(--pk-blockbg, #232325); border-radius:16px; padding:11px 12px; border:1px solid rgba(255,255,255,0.05); min-width:0; }
    .it.click { cursor:pointer; }
    .it.click:hover { border-color:rgba(255,255,255,0.16); }
    .it .k { font-size:11.5px; color:#8d8d8d; display:flex; align-items:center; gap:5px; }
    .it .k ha-icon { --mdc-icon-size:14px; }
    .it .v { font-size:14px; font-weight:600; margin-top:4px; word-break:break-word; }
    .it.warn { border-color:rgba(224,166,58,0.5); }
    .it.warn .v { color:#e0a63a; }

    .tl-box { background:var(--pk-blockbg, #232325); border-radius:20px; padding:14px 14px 6px; border:1px solid rgba(255,255,255,0.05); margin-bottom:12px; }
    .tl-h { font-size:13px; color:#bdbdbd; font-weight:700; margin-bottom:10px; display:flex; justify-content:space-between; }
    .tl-h span { font-weight:600; color:#8d8d8d; }
    .tl { position:relative; }
    .ev { position:relative; padding:0 0 12px 22px; }
    .ev::before { content:""; position:absolute; left:5px; top:6px; bottom:-6px; width:2px; background:rgba(255,255,255,0.08); }
    .ev:last-child::before { display:none; }
    .ev::after { content:""; position:absolute; left:1px; top:3px; width:10px; height:10px; border-radius:50%;
      background:#4a4a4d; border:2px solid var(--pk-blockbg, #232325); }
    .ev:first-child::after { background:var(--c); box-shadow:0 0 8px var(--c); }
    .ev .et { font-size:13.5px; color:#e6e6e6; line-height:1.35; }
    .ev:not(:first-child) .et { color:#bdbdbd; }
    .ev .es { font-size:11.5px; color:#8d8d8d; margin-top:2px; }
    .ev-more { display:block; width:100%; background:none; border:none; color:#9a9a9a; font:inherit; font-size:12.5px;
      text-decoration:underline; cursor:pointer; padding:2px 0 10px; }
    .tl-empty { color:#7d7d80; font-size:13px; padding:6px 0 12px; }

    .acts { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:8px; }
    .act { height:46px; white-space:nowrap; overflow:hidden; padding:0 12px; border-radius:23px; border:none; cursor:pointer; font-family:inherit; font-size:13.5px; font-weight:700;
      display:flex; align-items:center; justify-content:center; gap:7px; background:rgba(255,255,255,0.1); color:#e6e6e6; }
    .act:hover { background:rgba(255,255,255,0.16); }
    .act ha-icon { --mdc-icon-size:19px; }
    .act.pri { background:var(--pk-akzent,#efeae2); color:var(--pk-akzent-text,#222); }
    .act.ok { background:color-mix(in srgb, var(--pk-delivered) 22%, transparent); color:var(--pk-delivered); }
    .act.spin ha-icon { animation:spin 1s linear infinite; }

    /* Rückfrage */
    .cf-back { position:fixed; inset:0; z-index:10001; background:rgba(0,0,0,0.5);
      display:flex; align-items:center; justify-content:center; padding:16px; animation:fade .15s ease;
      font-family:Roboto, "Noto Sans", "Segoe UI", sans-serif; color:#fff; }
    .cf { width:min(380px,92vw); background:#2f2f31; border-radius:24px; padding:24px 22px 20px; text-align:center;
      border:1px solid rgba(255,255,255,0.08); box-shadow:0 20px 50px rgba(0,0,0,0.55); animation:pop .18s ease; }
    .cf-ic { width:56px; height:56px; border-radius:50%; margin:0 auto 14px; display:flex; align-items:center; justify-content:center;
      background:color-mix(in srgb, var(--pk-delivered) 20%, transparent); color:var(--pk-delivered); }
    .cf-ic ha-icon { --mdc-icon-size:28px; }
    .cf-t { font-size:18px; font-weight:700; margin-bottom:6px; }
    .cf-s { font-size:13.5px; color:#a8a8a8; line-height:1.45; margin-bottom:20px; }
    .cf-s b { color:#e6e6e6; }
    .cf-b { display:flex; gap:10px; }
    .cf-b button { flex:1; height:44px; border-radius:22px; border:none; cursor:pointer; font-size:14px; font-weight:600; font-family:inherit; }
    .cf-no { background:rgba(255,255,255,0.1); color:#e6e6e6; }
    .cf-yes { background:var(--pk-delivered); color:#1e1e1e; }

    /* Helle Block-Farbe: dunkle Schrift in den Blöcken */
    .bl-hell .pk, .bl-hell .hero, .bl-hell .it, .bl-hell .tl-box { color:#1e1e1e; border-color:rgba(0,0,0,0.12); }
    .bl-hell .pk-eta, .bl-hell .hero-w, .bl-hell .ev .et, .bl-hell .ev:not(:first-child) .et, .bl-hell .tl-h { color:#2e2e2e; }
    .bl-hell .pk-eta b { color:#000; }
    .bl-hell .pk-name small, .bl-hell .pk-meta, .bl-hell .hero-l, .bl-hell .it .k, .bl-hell .ev .es, .bl-hell .tl-h span, .bl-hell .st { color:#5a5a5a; }
    .bl-hell .st.on, .bl-hell .st.cur { color:#1e1e1e; }
    .bl-hell .prog i, .bl-hell .st i, .bl-hell .ev::before { background:rgba(0,0,0,0.12); }

    @media (max-width:560px) {
      .backdrop, .dt-back { padding:8px; }
      .dlg, .dt { padding:16px; border-radius:22px; max-height:94vh; }
      .h-name { font-size:18px; }
      .hbtn.rf span { display:none; }
      .hbtn.rf { width:40px; padding:0; justify-content:center; }
      .pk { padding:10px; gap:10px; }
      .badge { width:38px; height:38px; font-size:16px; }
      .badge.long { font-size:12px; }
      .pill span { display:none; }
      .pill { padding:0 7px; }
      .hero-d { font-size:22px; }
    }
  `;

  /* ---------- Karte ---------- */
  class PaketKarte extends HTMLElement {
    static getConfigElement() {
      return document.createElement('paket-karte-editor');
    }

    static getStubConfig() {
      return { name: 'Pakete', icon: 'mdi:package-variant-closed' };
    }

    setConfig(config) {
      if (!config) throw new Error('Keine Konfiguration angegeben');
      this._config = {
        name: 'Pakete',
        icon: 'mdi:package-variant-closed',
        entity_prefix: 'sensor.paket_',
        count_announced: true,
        show_next: true,
        show_delivered: true,
        show_outgoing: true,
        show_cancelled: false,
        hide_gifts: false,
        gradient: true,
        gradient_strength: 30,
        gradient_position: 'oben_rechts',
        gradient_mode: 'status',
        ...config,
      };
      this._sig = null;
      this._built = false;
      this._renderTile();
      if (this._popup) this._renderPopup();
    }

    set hass(h) {
      this._hass = h;
      if (!this._config) return;
      const sig = this._signature();
      if (sig !== this._sig) {
        this._sig = sig;
        this._renderTile();
        if (this._popup) {
          this._renderPopup();
          this._renderDetail();
        }
      }
    }

    getCardSize() { return 3; }
    getGridOptions() { return { columns: 6, rows: 3, min_columns: 4, min_rows: 2 }; }

    connectedCallback() {
      if (!this._ro) this._ro = new ResizeObserver(() => this._layout());
      this._ro.observe(this);
      // Relative Tage ("Heute", "Morgen") nach Mitternacht aktualisieren
      this._tick = setInterval(() => {
        this._sig = null;
        if (this._hass) this.hass = this._hass;
      }, 60 * 1000);
    }

    disconnectedCallback() {
      clearInterval(this._tick);
      if (this._ro) this._ro.disconnect();
      this._closePopup();
    }

    /* ----- Daten ----- */
    _parcelIds() {
      const pre = this._config.entity_prefix || 'sensor.paket_';
      if (!this._hass) return [];
      return Object.keys(this._hass.states).filter((id) => {
        if (!id.startsWith(pre)) return false;
        const a = this._hass.states[id].attributes;
        return a && a.number != null && a.carrier != null;
      });
    }

    _signature() {
      const ids = this._parcelIds();
      this._ids = ids;
      return ids.map((id) => {
        const st = this._hass.states[id];
        return `${id}|${st.state}|${st.last_updated}`;
      }).join(';') + `|${startOfToday().getTime()}`;
    }

    _parcels() {
      if (!this._hass) return [];
      const c = this._config;
      return (this._ids || this._parcelIds())
        .map((id) => this._hass.states[id])
        .filter((st) => st && st.state !== 'unavailable')
        .map((st) => readParcel(st.entity_id, st))
        .filter((p) => !(c.hide_gifts && p.gift));
    }

    _summary(list) {
      const all = list || this._parcels();
      const inc = all.filter((p) => !p.outgoing);
      const shipped = inc.filter((p) => p.group === 'shipped' && (this._config.count_announced !== false || p.status !== 'pre_transit'));
      const delivery = inc.filter((p) => p.group === 'delivery');
      const next = shipped
        .filter((p) => p.eta)
        .sort((a, b) => a.eta - b.eta)[0];
      const stale = all.some((p) => p.stale && p.group !== 'delivered');
      return { all, shipped, delivery, next, stale };
    }

    _col(key, fallback) { return toCssColor(this._config[key], fallback); }

    _gradientColor(sum) {
      const c = this._config;
      const mode = c.gradient_mode || 'status';
      if (mode === 'eigene' && c.gradient_color) return toCssColor(c.gradient_color);
      if (mode === 'akzent') return this._col('accent_color', COLORS.accent);
      if (sum.delivery.length) return this._col('delivery_color', COLORS.delivery);
      if (sum.shipped.length) return this._col('shipped_color', COLORS.shipped);
      return null;
    }

    _glow(sum) {
      const c = this._config;
      if (c.gradient === false) return 'none';
      const col = this._gradientColor(sum);
      if (!col) return 'none';
      const st = clamp(Number(c.gradient_strength ?? 30), 0, 100);
      const pos = GRADIENT_POS[c.gradient_position] || GRADIENT_POS.oben_rechts;
      return `radial-gradient(circle at ${pos}, color-mix(in srgb, ${col} ${st}%, transparent) 0%, color-mix(in srgb, ${col} ${Math.round(st * 0.35)}%, transparent) 40%, transparent 80%)`;
    }

    _bg() {
      const c = this._config;
      const type = c.bg_type || 'standard';
      if (type === 'color') {
        const col = toCssColor(c.bg_color);
        if (col) return `linear-gradient(160deg, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0.18) 100%), ${col}`;
      }
      if (type === 'image' && c.bg_image) {
        const dim = clamp(Number(c.bg_dim ?? 40), 0, 90) / 100;
        const url = String(c.bg_image).replace(/"/g, '%22');
        return `linear-gradient(rgba(0,0,0,${dim}), rgba(0,0,0,${dim})), url("${url}") center / cover no-repeat`;
      }
      return '';
    }

    _vars(sum) {
      const v = {
        '--pk-accent': this._col('accent_color', COLORS.accent),
        '--pk-shipped': this._col('shipped_color', COLORS.shipped),
        '--pk-delivery': this._col('delivery_color', COLORS.delivery),
        '--pk-pickup': this._col('pickup_color', COLORS.pickup),
        '--pk-delivered': this._col('delivered_color', COLORS.delivered),
        '--pk-problem': this._col('problem_color', COLORS.problem),
        '--pk-glow': this._glow(sum),
      };
      const bg = this._bg();
      if (bg) v['--pk-bg'] = bg;
      const c = this._config;
      if (c.block_hintergrund === 'farbe' && colorOk(c.block_farbe)) {
        const f = toCssColor(c.block_farbe);
        const d = clamp(parseFloat(c.block_deckkraft ?? 100), 0, 100);
        v['--pk-blockbg'] = isNaN(d) || d >= 100 ? f : `color-mix(in srgb, ${f} ${d}%, transparent)`;
      }
      if (c.akzent === 'farbe' && colorOk(c.akzent_farbe)) {
        v['--pk-akzent'] = toCssColor(c.akzent_farbe);
        v['--pk-akzent-text'] = Array.isArray(c.akzent_farbe) || /^#?[0-9a-f]{6}/i.test(String(c.akzent_farbe).trim())
          ? (isLight(c.akzent_farbe) ? '#222' : '#fff') : '#222';
      }
      return v;
    }

    _blockHell() {
      const c = this._config;
      return c.block_hintergrund === 'farbe' && isLight(c.block_farbe) && parseFloat(c.block_deckkraft ?? 100) >= 50;
    }

    /* Variablen setzen und alte (nicht mehr gesetzte) entfernen */
    _applyVars(el, v) {
      ['--pk-bg', '--pk-blockbg', '--pk-akzent', '--pk-akzent-text'].forEach((k) => { if (!(k in v)) el.style.removeProperty(k); });
      Object.entries(v).forEach(([k, val]) => el.style.setProperty(k, val));
      el.classList.toggle('bl-hell', this._blockHell());
    }

    _groupColor(g) {
      return {
        delivery: 'var(--pk-delivery)',
        shipped: 'var(--pk-shipped)',
        pickup: 'var(--pk-pickup)',
        delivered: 'var(--pk-delivered)',
        problem: 'var(--pk-problem)',
        outgoing: 'var(--pk-shipped)',
        cancelled: '#8d8d8d',
      }[g] || '#8d8d8d';
    }

    /* ----- Kachel ----- */
    _buildTile() {
      if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
      this.shadowRoot.innerHTML = `
        <style>${TILE_CSS}</style>
        <ha-card class="tile">
          <div class="top">
            <div class="icon"><ha-icon></ha-icon></div>
            <div class="stale" title="Letzte Abfrage fehlgeschlagen – älterer Stand"><ha-icon icon="mdi:cloud-alert"></ha-icon><span>Alter Stand</span></div>
          </div>
          <div class="counts">
            <div class="cnt sh" data-g="shipped" style="--c:var(--pk-shipped)">
              <div class="ci"><ha-icon icon="mdi:truck-fast-outline"></ha-icon></div>
              <div class="cv"><div class="n">0</div><div class="l">Versendet</div></div>
            </div>
            <div class="cnt dl" data-g="delivery" style="--c:var(--pk-delivery)">
              <div class="ci"><ha-icon icon="mdi:truck-delivery"></ha-icon></div>
              <div class="cv"><div class="n">0</div><div class="l">In Zustellung</div></div>
            </div>
          </div>
          <div class="bottom">
            <div>
              <div class="name"></div>
              <div class="sub"></div>
            </div>
          </div>
        </ha-card>`;
      const card = this.shadowRoot.querySelector('ha-card');
      card.addEventListener('click', (e) => {
        const cnt = e.composedPath().find((n) => n.classList && n.classList.contains('cnt'));
        this._openPopup(cnt ? cnt.dataset.g : 'all');
      });
      this._built = true;
      this._layout();
    }

    _renderTile() {
      if (!this._config) return;
      if (!this._built) this._buildTile();
      const r = this.shadowRoot;
      const c = this._config;
      const sum = this._summary();
      const card = r.querySelector('ha-card');
      this._applyVars(card, this._vars(sum));

      const ic = r.querySelector('.icon');
      ic.classList.toggle('on', sum.delivery.length + sum.shipped.length > 0);
      ic.querySelector('ha-icon').setAttribute('icon', c.icon || 'mdi:package-variant-closed');
      r.querySelector('.stale').hidden = !sum.stale;

      const set = (sel, n) => {
        const el = r.querySelector(sel);
        el.classList.toggle('act', n > 0);
        el.querySelector('.n').textContent = n;
      };
      set('.cnt.sh', sum.shipped.length);
      set('.cnt.dl', sum.delivery.length);

      r.querySelector('.name').textContent = c.name || 'Pakete';
      const sub = r.querySelector('.sub');
      sub.hidden = c.show_next === false;
      sub.classList.remove('on', 'sh');
      if (!this._hass) {
        sub.textContent = '';
      } else if (!this._ids || !this._ids.length) {
        sub.textContent = 'Keine Pakete gefunden';
      } else if (sum.delivery.length) {
        sub.textContent = sum.delivery.length === 1 ? 'Kommt heute' : `${sum.delivery.length} kommen heute`;
        sub.classList.add('on');
      } else if (sum.next) {
        const d = fmtDay(sum.next.eta);
        sub.textContent = `Nächstes: ${d}`;
        sub.classList.add('sh');
      } else if (sum.shipped.length) {
        sub.textContent = 'Liefertag noch offen';
      } else {
        sub.textContent = 'Nichts unterwegs';
      }
    }

    /* automatische Größenanpassung */
    _layout() {
      const card = this.shadowRoot && this.shadowRoot.querySelector('ha-card');
      if (!card) return;
      const w = this.clientWidth, h = this.clientHeight;
      if (!w) return;
      let s = w / 300;
      if (h > 60) s = Math.min(s, h / 200);
      s = Math.round(clamp(s, 0.72, 1.45) * 100) / 100;
      if (s !== this._s) {
        this._s = s;
        card.style.setProperty('--s', s);
      }
    }

    /* ----- Pop-up ----- */
    _openPopup(filter = 'all') {
      this._filter = filter;
      if (this._popup) { this._renderPopup(); return; }
      const host = document.createElement('div');
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = `
        <style>${POPUP_CSS}</style>
        <div class="backdrop">
          <div class="dlg">
            <div class="head"></div>
            <div class="flt"></div>
            <div class="body"></div>
            <div class="foot"></div>
          </div>
        </div>
        <div class="dt-layer"></div>
        <div class="cf-layer"></div>`;
      document.body.appendChild(host);
      this._popup = { host, root };

      root.addEventListener('click', (e) => this._popupClick(e));
      this._onKey = (e) => {
        if (e.key !== 'Escape') return;
        if (this._pending) this._closeConfirm();
        else if (this._detail) this._closeDetail();
        else this._closePopup();
      };
      document.addEventListener('keydown', this._onKey);
      this._renderPopup();
    }

    _closePopup() {
      if (!this._popup) return;
      document.removeEventListener('keydown', this._onKey);
      this._popup.host.remove();
      this._popup = null;
      this._pending = null;
      this._detail = null;
    }

    _popupClick(e) {
      const path = e.composedPath();
      const target = path[0];
      const find = (cls) => path.find((n) => n.classList && n.classList.contains(cls));
      const isBg = (cls) => target.classList && target.classList.contains(cls);

      // Rückfrage
      if (find('cf-yes')) {
        const num = this._pending;
        this._closeConfirm();
        if (num) this._service('mark_delivered', { number: num }, 'Als erhalten markiert');
        return;
      }
      if (find('cf-no') || isBg('cf-back')) { this._closeConfirm(); return; }
      if (find('cf')) return;

      // Paket-Pop-up
      if (find('dt-close') || isBg('dt-back')) { this._closeDetail(); return; }
      const act = find('act');
      if (act) { this._detailAction(act.dataset.a); return; }
      if (find('ev-more')) { this._detail.all = true; this._renderDetail(); return; }
      const it = find('it');
      if (it && it.dataset.copy) { this._copy(it.dataset.copy); return; }
      if (find('dt')) return;

      // Haupt-Pop-up
      if (find('close')) { this._closePopup(); return; }
      if (find('rf')) { this._refresh(); return; }
      const fb = find('fb');
      if (fb) { this._filter = fb.dataset.f; this._renderPopup(); return; }
      const pk = find('pk');
      if (pk) { this._openDetail(pk.dataset.id); return; }
      if (find('ha-link')) {
        const id = 'sensor.pakete_unterwegs';
        this._closePopup();
        fire(this, 'hass-more-info', { entityId: id });
        return;
      }
      if (isBg('backdrop')) this._closePopup();
    }

    /* Domain der Integration (hasos_pakete, ältere Installationen: parcel_tracker) */
    _domain() {
      const sv = (this._hass && this._hass.services) || {};
      return sv.hasos_pakete || !sv.parcel_tracker ? 'hasos_pakete' : 'parcel_tracker';
    }

    _service(service, data, okMsg) {
      if (!this._hass) return Promise.resolve();
      return this._hass
        .callService(this._domain(), service, data)
        .then(() => { if (okMsg) fire(this, 'hass-notification', { message: okMsg }); })
        .catch((err) => fire(this, 'hass-notification', { message: `Fehler: ${err && err.message ? err.message : err}` }));
    }

    _refresh(number) {
      if (this._busy) return;
      this._busy = number || 'all';
      this._renderPopup();
      this._renderDetail();
      this._service('refresh', number ? { number } : {}).finally(() => {
        setTimeout(() => {
          this._busy = null;
          this._renderPopup();
          this._renderDetail();
        }, 1200);
      });
    }

    _copy(text) {
      const done = () => fire(this, 'hass-notification', { message: `Kopiert: ${text}` });
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(done).catch(() => this._copyFallback(text, done));
      } else this._copyFallback(text, done);
    }

    _copyFallback(text, done) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { /* egal */ }
      ta.remove();
    }

    _visible(all) {
      const c = this._config;
      return all.filter((p) => {
        if (p.group === 'delivered' && c.show_delivered === false) return false;
        if (p.group === 'outgoing' && c.show_outgoing === false) return false;
        if (p.group === 'cancelled' && !c.show_cancelled) return false;
        return true;
      });
    }

    _renderPopup() {
      if (!this._popup || !this._hass) return;
      const c = this._config;
      const r = this._popup.root;
      const all = this._parcels();
      const sum = this._summary(all);
      const vis = this._visible(all);
      const dlg = r.querySelector('.dlg');
      const vars = this._vars(sum);
      [dlg, r.querySelector('.dt-layer'), r.querySelector('.cf-layer')].forEach((el) => this._applyVars(el, vars));
      dlg.style.background = c.bg_popup && this._bg() ? this._bg() : '';

      const parts = [];
      parts.push(`<b>${sum.shipped.length}</b> versendet`);
      parts.push(`<b>${sum.delivery.length}</b> in Zustellung`);
      const pickupN = vis.filter((p) => p.group === 'pickup').length;
      if (pickupN) parts.push(`<b>${pickupN}</b> abholbereit`);

      r.querySelector('.head').innerHTML = `
        <div class="h-ic ${sum.shipped.length + sum.delivery.length ? 'on' : ''}"><ha-icon icon="${esc(c.icon)}"></ha-icon></div>
        <div class="h-txt">
          <div class="h-name">${esc(c.name || 'Pakete')}</div>
          <div class="h-sub">${parts.join(' · ')}</div>
        </div>
        <button class="hbtn rf ${this._busy === 'all' ? 'spin' : ''}" title="Alle Pakete und das Postfach jetzt abfragen"><ha-icon icon="mdi:refresh"></ha-icon><span>Aktualisieren</span></button>
        <button class="hbtn close" title="Schließen"><ha-icon icon="mdi:close"></ha-icon></button>`;

      // Filter
      const count = (g) => vis.filter((p) => p.group === g).length;
      const filters = [
        { f: 'all', label: 'Alle', n: vis.length },
        { f: 'delivery', label: 'In Zustellung', n: count('delivery') },
        { f: 'shipped', label: 'Versendet', n: count('shipped') },
        { f: 'pickup', label: 'Abholbereit', n: count('pickup'), hide: true },
        { f: 'problem', label: 'Problem', n: count('problem'), hide: true },
        { f: 'delivered', label: 'Zugestellt', n: count('delivered'), hide: true },
        { f: 'outgoing', label: 'Verschickt', n: count('outgoing'), hide: true },
      ].filter((x) => !x.hide || x.n > 0 || this._filter === x.f);
      if (!filters.some((x) => x.f === this._filter)) this._filter = 'all';
      r.querySelector('.flt').innerHTML = filters
        .map((x) => `<button class="fb ${x.f === this._filter ? 'act' : ''}" data-f="${x.f}">${x.label}<i>${x.n}</i></button>`)
        .join('');

      // Liste
      const groups = this._filter === 'all' ? GROUP_ORDER : [this._filter];
      let html = '';
      groups.forEach((g) => {
        let list = vis.filter((p) => p.group === g);
        if (!list.length) return;
        list = this._sort(g, list);
        const col = this._groupColor(g);
        html += `<div class="sec" style="--c:${col}">
          <div class="sec-h"><ha-icon icon="${GROUPS[g].icon}"></ha-icon>${GROUPS[g].title}<span>${list.length}</span></div>`;
        if (g === 'shipped') {
          // nach Liefertag gruppieren
          let last = null;
          html += '<div class="list">';
          list.forEach((p) => {
            const key = p.eta ? fmtDay(p.eta) : 'Ohne Liefertag';
            if (key !== last) {
              if (last !== null) html += '</div><div class="list">';
              html += `<div class="day">${esc(key)}</div>`;
              last = key;
            }
            html += this._row(p);
          });
          html += '</div>';
        } else {
          html += `<div class="list">${list.map((p) => this._row(p)).join('')}</div>`;
        }
        html += '</div>';
      });
      if (!html) {
        const msg = !this._ids || !this._ids.length
          ? 'Keine Pakete gefunden.<br>Ist die Integration „HasOS Pakete“ eingerichtet?'
          : this._filter === 'all' ? 'Gerade ist nichts unterwegs.' : 'In dieser Gruppe ist gerade nichts.';
        html = `<div class="none"><ha-icon icon="mdi:package-variant"></ha-icon>${msg}</div>`;
      }
      r.querySelector('.body').innerHTML = html;

      const lu = all.map((p) => parseTime(p.lastUpdate)).filter(Boolean).sort((a, b) => b - a)[0];
      r.querySelector('.foot').innerHTML = lu
        ? `Letzte Abfrage ${ago(lu.toISOString())} · <button class="ha-link">In Home Assistant öffnen</button>`
        : '';
    }

    _sort(g, list) {
      const t = (d) => (d ? d.getTime() : Infinity);
      if (g === 'delivered') {
        return list.sort((a, b) => (parseTime(b.deliveredAt) || 0) - (parseTime(a.deliveredAt) || 0));
      }
      if (g === 'pickup') return list.sort((a, b) => t(a.pickupUntil) - t(b.pickupUntil));
      return list.sort((a, b) => {
        const d = t(a.eta) - t(b.eta);
        if (d) return d;
        const fa = parseTime(a.etaFrom), fb = parseTime(b.etaFrom);
        if (fa && fb) return fa - fb;
        return (b.progress || 0) - (a.progress || 0);
      });
    }

    _row(p) {
      const col = this._groupColor(p.group);
      const meta = [];
      meta.push(p.viaCarrier ? `${p.carrierName} · via ${carrierInfo(p.viaCarrier).name}` : p.carrierName);
      if (p.group === 'pickup' && p.pickupPoint) meta.push(p.pickupPoint);
      else if (p.location) meta.push(p.location);
      else if (p.statusText && p.group !== 'delivered') meta.push(p.statusText);
      const steps = p.progress > 0 && p.group !== 'delivered'
        ? `<div class="prog" style="--c:${col}">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= p.progress ? 'on' : ''}"></i>`).join('')}</div>`
        : '';
      const name = `${p.gift ? '<ha-icon icon="mdi:gift"></ha-icon>' : ''}${esc(p.name)}${p.more ? `<small>(+${p.more})</small>` : ''}`;
      const eta = esc(etaText(p)).replace(/^(Heute|Morgen)/, '<b>$1</b>');
      return `
        <div class="pk g-${p.group}" data-id="${esc(p.id)}" style="--c:${col}">
          ${badge(p.carrier)}
          <div class="pk-txt">
            <div class="pk-name">${name}</div>
            <div class="pk-eta">${eta}</div>
            <div class="pk-meta">${esc(meta.join(' · '))}</div>
            ${steps}
          </div>
          <div class="pill"><ha-icon icon="${p.icon}"></ha-icon><span>${esc(p.label)}</span></div>
          <ha-icon class="chev" icon="mdi:chevron-right"></ha-icon>
        </div>`;
    }

    /* ----- Paket-Pop-up ----- */
    _openDetail(id) {
      this._detail = { id, all: false };
      this._renderDetail();
    }

    _closeDetail() {
      this._detail = null;
      if (this._popup) this._popup.root.querySelector('.dt-layer').innerHTML = '';
    }

    _detailAction(a) {
      const st = this._hass && this._detail && this._hass.states[this._detail.id];
      if (!st) return;
      const p = readParcel(st.entity_id, st);
      if (a === 'track' && p.trackingUrl) window.open(p.trackingUrl, '_blank', 'noopener');
      else if (a === 'refresh') this._refresh(p.number);
      else if (a === 'got') this._openConfirm(p);
      else if (a === 'info') {
        const id = p.id;
        this._closePopup();
        fire(this, 'hass-more-info', { entityId: id });
      }
    }

    _renderDetail() {
      if (!this._popup || !this._detail || !this._hass) return;
      const st = this._hass.states[this._detail.id];
      if (!st) return this._closeDetail();
      const p = readParcel(st.entity_id, st);
      const col = this._groupColor(p.group);

      // Hero: Liefertag
      let heroL = 'Voraussichtliche Zustellung';
      let heroD = '';
      let heroW = '';
      if (p.group === 'delivered') {
        heroL = p.manualDelivered ? 'Von Hand als erhalten markiert' : 'Zugestellt';
        const d = parseTime(p.deliveredAt);
        heroD = d ? fmtDay(new Date(d.getFullYear(), d.getMonth(), d.getDate())) : 'Zugestellt';
        heroW = d ? `${fmtClock(d)} Uhr` : '';
      } else if (p.group === 'pickup') {
        heroL = 'Liegt zur Abholung bereit';
        heroD = p.pickupPoint || 'Abholbereit';
        heroW = p.pickupUntil ? `Abholbar bis ${fmtDay(p.pickupUntil)}${dayDiff(p.pickupUntil) > 2 ? '' : ` (${fmtDayShort(p.pickupUntil)})`}` : '';
      } else if (p.group === 'outgoing') {
        heroL = 'Von dir verschickt';
        heroD = p.eta ? (p.etaLast ? `${fmtDay(p.eta)} – ${fmtDay(p.etaLast)}` : fmtDay(p.eta)) : p.label;
        heroW = fmtWindow(p.etaFrom, p.etaTo);
      } else if (p.status === 'out_for_delivery' && !p.eta) {
        heroD = 'Heute';
        heroW = fmtWindow(p.etaFrom, p.etaTo);
      } else if (p.eta) {
        const win = fmtWindow(p.etaFrom, p.etaTo);
        if (p.etaLast) {
          heroD = `${fmtDay(p.eta)} – ${fmtDay(p.etaLast)}`;
          heroW = win || 'Lieferspanne';
        } else if (dayDiff(p.eta) >= 0 && dayDiff(p.eta) <= 2) {
          heroD = fmtDay(p.eta);
          heroW = `${fmtDayShort(p.eta)} · ${win || 'Zeitfenster noch offen'}`;
        } else {
          heroD = `${DAYS_LONG[p.eta.getDay()]}, ${p.eta.getDate()}.${p.eta.getMonth() + 1}.`;
          heroW = win || (dayDiff(p.eta) < 0 ? 'Liefertag überschritten' : 'Zeitfenster noch offen');
        }
      } else {
        heroD = p.status === 'pre_transit' ? 'Noch offen' : 'Unbekannt';
        heroW = p.status === 'pre_transit' ? 'Der Versender hat das Paket angekündigt' : '';
      }

      const stepNames = ['Angekündigt', 'Unterwegs', 'Depot', p.status === 'awaiting_pickup' ? 'Abholbereit' : 'Zustellung', 'Zugestellt'];
      const steps = p.progress > 0
        ? `<div class="steps">${stepNames.map((n, k) => `<div class="st ${k + 1 <= p.progress ? 'on' : ''} ${k + 1 === p.progress ? 'cur' : ''}"><i></i>${n}</div>`).join('')}</div>`
        : '';

      // Infos
      const info = [];
      const add = (k, icon, v, extra = '') => { if (v) info.push(`<div class="it ${extra}"><div class="k"><ha-icon icon="${icon}"></ha-icon>${k}</div><div class="v">${v}</div></div>`); };
      info.push(`<div class="it click" data-copy="${esc(p.trackingRef || p.number)}" title="Antippen zum Kopieren"><div class="k"><ha-icon icon="mdi:barcode"></ha-icon>${p.trackingRef ? 'Sendungsnummer' : 'Nummer'}</div><div class="v">${esc(p.trackingRef || p.number)}</div></div>`);
      add('Paketdienst', 'mdi:truck-outline', esc(p.viaCarrier ? `${p.carrierName} · via ${carrierInfo(p.viaCarrier).name}` : p.carrierName));
      add('Status', 'mdi:information-outline', esc(p.statusText || p.label));
      add('Standort', 'mdi:map-marker-outline', esc(p.location));
      if (p.group !== 'pickup') add('Abholpunkt', 'mdi:store-marker-outline', esc(p.pickupPoint));
      if (p.customsAmount != null && p.customsAmount !== '') {
        const amt = Number(p.customsAmount).toLocaleString('de-DE', { style: 'currency', currency: p.customsCurrency || 'EUR' });
        add('Zoll bei Zustellung', 'mdi:cash', `${esc(amt)}${p.customsCash ? ' · bar' : ''}`, 'warn');
      }
      if (p.hasCode) add('Zustell-Code', 'mdi:key-outline', 'Vorhanden (in der HasOS-Pakete-Karte aufdecken)');
      if (p.owner && this._hass.states[p.owner]) add('Gehört', 'mdi:account-outline', esc(this._hass.states[p.owner].attributes.friendly_name || p.owner));
      add('Letzte Abfrage', p.stale ? 'mdi:cloud-alert' : 'mdi:update', esc(ago(p.lastUpdate)) + (p.stale ? ' · fehlgeschlagen' : ''), p.stale ? 'warn' : '');

      // Verlauf
      const evs = [...p.events].sort((a, b) => (parseTime(b.timestamp) || 0) - (parseTime(a.timestamp) || 0));
      const shown = this._detail.all ? evs : evs.slice(0, 6);
      const tl = evs.length
        ? `<div class="tl">${shown.map((ev) => `
            <div class="ev"><div class="et">${esc(ev.text)}</div>
              <div class="es">${esc([fmtStamp(ev.timestamp), ev.location].filter(Boolean).join(' · '))}</div></div>`).join('')}</div>
           ${evs.length > shown.length ? `<button class="ev-more">Alle ${evs.length} Ereignisse anzeigen</button>` : ''}`
        : '<div class="tl-empty">Noch keine Ereignisse vom Paketdienst.</div>';

      const acts = [];
      if (p.trackingUrl) acts.push('<button class="act pri" data-a="track"><ha-icon icon="mdi:open-in-new"></ha-icon>Verfolgen</button>');
      if (p.group !== 'delivered' && p.group !== 'cancelled') {
        acts.push(`<button class="act ${this._busy === p.number ? 'spin' : ''}" data-a="refresh"><ha-icon icon="mdi:refresh"></ha-icon>Aktualisieren</button>`);
        if (!p.outgoing) acts.push('<button class="act ok" data-a="got"><ha-icon icon="mdi:check"></ha-icon>Erhalten</button>');
      }
      acts.push('<button class="act" data-a="info"><ha-icon icon="mdi:information-outline"></ha-icon>Details</button>');

      const name = `${esc(p.name)}${p.more ? ` <small>(+${p.more})</small>` : ''}`;
      this._popup.root.querySelector('.dt-layer').innerHTML = `
        <div class="dt-back">
          <div class="dt" style="--c:${col}">
            <div class="dt-head">
              ${badge(p.carrier, 'big')}
              <div class="dt-txt">
                <div class="dt-name">${p.gift ? '🎁 ' : ''}${name}</div>
                <div class="dt-sub">${esc(p.carrierName)} · ${esc(p.label)}</div>
              </div>
              <button class="dt-close" title="Schließen"><ha-icon icon="mdi:close"></ha-icon></button>
            </div>
            <div class="hero">
              <div class="hero-top">
                <div>
                  <div class="hero-l">${esc(heroL)}</div>
                  <div class="hero-d">${esc(heroD)}</div>
                  ${heroW ? `<div class="hero-w">${esc(heroW)}</div>` : ''}
                </div>
                <div class="pill"><ha-icon icon="${p.icon}"></ha-icon><span>${esc(p.label)}</span></div>
              </div>
              ${steps}
            </div>
            <div class="info">${info.join('')}</div>
            <div class="tl-box">
              <div class="tl-h">Sendungsverlauf<span>${evs.length ? evs.length + ' Ereignisse' : ''}</span></div>
              ${tl}
            </div>
            <div class="acts">${acts.join('')}</div>
          </div>
        </div>`;
    }

    /* ----- Rückfrage "Erhalten" ----- */
    _openConfirm(p) {
      this._pending = p.number;
      this._popup.root.querySelector('.cf-layer').innerHTML = `
        <div class="cf-back">
          <div class="cf">
            <div class="cf-ic"><ha-icon icon="mdi:package-variant-closed-check"></ha-icon></div>
            <div class="cf-t">Paket erhalten?</div>
            <div class="cf-s"><b>${esc(p.name)}</b> wird als zugestellt markiert und nicht mehr abgefragt.</div>
            <div class="cf-b">
              <button class="cf-no">Abbrechen</button>
              <button class="cf-yes">Erhalten</button>
            </div>
          </div>
        </div>`;
    }

    _closeConfirm() {
      this._pending = null;
      if (this._popup) this._popup.root.querySelector('.cf-layer').innerHTML = '';
    }
  }

  /* ---------- Editor ---------- */
  const SCHEMA = [
    { name: 'name', selector: { text: {} } },
    { name: 'icon', selector: { icon: {} } },
    {
      type: 'expandable', name: '', flatten: true, title: 'Anzeige', icon: 'mdi:eye-outline',
      schema: [
        { name: 'count_announced', selector: { boolean: {} } },
        { name: 'show_next', selector: { boolean: {} } },
        { name: 'show_delivered', selector: { boolean: {} } },
        { name: 'show_outgoing', selector: { boolean: {} } },
        { name: 'show_cancelled', selector: { boolean: {} } },
        { name: 'hide_gifts', selector: { boolean: {} } },
        { name: 'entity_prefix', selector: { text: {} } },
      ],
    },
    {
      type: 'expandable', name: '', flatten: true, title: 'Hintergrund', icon: 'mdi:image-outline',
      schema: [
        {
          name: 'bg_type',
          selector: { select: { mode: 'dropdown', options: [
            { value: 'standard', label: 'Standard (grau)' },
            { value: 'color', label: 'Farbe' },
            { value: 'image', label: 'Bild' },
          ] } },
        },
        { name: 'bg_color', selector: { color_rgb: {} } },
        { name: 'bg_image', selector: { text: {} } },
        { name: 'bg_dim', selector: { number: { min: 0, max: 90, step: 5, mode: 'slider', unit_of_measurement: '%' } } },
        { name: 'bg_popup', selector: { boolean: {} } },
      ],
    },
    {
      type: 'expandable', name: '', flatten: true, title: 'Farbverlauf', icon: 'mdi:gradient-horizontal',
      schema: [
        { name: 'gradient', selector: { boolean: {} } },
        {
          name: 'gradient_mode',
          selector: { select: { mode: 'dropdown', options: [
            { value: 'status', label: 'Nach Status (Versendet / In Zustellung)' },
            { value: 'akzent', label: 'Symbolfarbe' },
            { value: 'eigene', label: 'Eigene Farbe' },
          ] } },
        },
        {
          type: 'grid', name: '',
          schema: [
            { name: 'gradient_color', selector: { color_rgb: {} } },
            {
              name: 'gradient_position',
              selector: { select: { mode: 'dropdown', options: [
                { value: 'oben_rechts', label: 'Oben rechts' },
                { value: 'oben_links', label: 'Oben links' },
                { value: 'unten_rechts', label: 'Unten rechts' },
                { value: 'unten_links', label: 'Unten links' },
                { value: 'oben', label: 'Oben' },
                { value: 'unten', label: 'Unten' },
                { value: 'mitte', label: 'Mitte' },
              ] } },
            },
          ],
        },
        { name: 'gradient_strength', selector: { number: { min: 0, max: 100, step: 1, mode: 'slider', unit_of_measurement: '%' } } },
      ],
    },
    {
      type: 'expandable', name: '', flatten: true, title: 'Farben', icon: 'mdi:palette',
      schema: [
        {
          type: 'grid', name: '',
          schema: [
            { name: 'accent_color', selector: { color_rgb: {} } },
            { name: 'shipped_color', selector: { color_rgb: {} } },
            { name: 'delivery_color', selector: { color_rgb: {} } },
            { name: 'pickup_color', selector: { color_rgb: {} } },
            { name: 'delivered_color', selector: { color_rgb: {} } },
            { name: 'problem_color', selector: { color_rgb: {} } },
          ],
        },
        { name: 'block_hintergrund', selector: { select: { mode: 'dropdown', options: [
          { value: 'standard', label: 'Standard (leicht transparent)' },
          { value: 'farbe', label: 'Eigene Farbe' },
        ] } } },
        { type: 'grid', name: '', only: 'block', schema: [
          { name: 'block_farbe', selector: { color_rgb: {} } },
          { name: 'block_deckkraft', selector: { number: { min: 0, max: 100, step: 5, mode: 'slider', unit_of_measurement: '%' } } },
        ] },
        { name: 'akzent', selector: { select: { mode: 'dropdown', options: [
          { value: 'standard', label: 'Standard (Creme)' },
          { value: 'farbe', label: 'Eigene Farbe' },
        ] } } },
        { name: 'akzent_farbe', only: 'akzent', selector: { color_rgb: {} } },
      ],
    },
  ];

  /* Felder nur zeigen, wenn die passende Auswahl aktiv ist */
  const schemaFor = (cfg, list = SCHEMA) => list
    .filter((s) => !(s.only === 'block' && cfg.block_hintergrund !== 'farbe') && !(s.only === 'akzent' && cfg.akzent !== 'farbe'))
    .map((s) => (s.schema ? { ...s, schema: schemaFor(cfg, s.schema) } : s));

  const LABELS = {
    name: 'Name',
    icon: 'Symbol',
    count_announced: '„Angekündigt“ bei Versendet mitzählen',
    show_next: 'Unter dem Namen den nächsten Liefertag zeigen',
    show_delivered: 'Zugestellte Pakete im Pop-up zeigen',
    show_outgoing: 'Von dir verschickte Pakete im Pop-up zeigen',
    show_cancelled: 'Stornierte Bestellungen im Pop-up zeigen',
    hide_gifts: 'Geschenke ausblenden',
    entity_prefix: 'Sensor-Präfix',
    bg_type: 'Hintergrund',
    bg_color: 'Hintergrundfarbe',
    bg_image: 'Bild-URL (z. B. /local/pakete.jpg)',
    bg_dim: 'Bild abdunkeln',
    bg_popup: 'Hintergrund auch im Pop-up verwenden',
    gradient: 'Farbverlauf anzeigen',
    gradient_mode: 'Farbe des Verlaufs',
    gradient_color: 'Eigene Verlaufsfarbe',
    gradient_position: 'Position',
    gradient_strength: 'Stärke',
    accent_color: 'Symbolfarbe',
    shipped_color: 'Versendet',
    delivery_color: 'In Zustellung',
    pickup_color: 'Abholbereit',
    delivered_color: 'Zugestellt',
    problem_color: 'Problem',
    block_hintergrund: 'Block-Hintergrund',
    block_farbe: 'Block-Farbe',
    block_deckkraft: 'Deckkraft',
    akzent: 'Akzentfarbe',
    akzent_farbe: 'Akzent-Farbe',
  };

  const HELPERS = {
    count_announced: 'Aus: nur Pakete, die wirklich unterwegs sind',
    entity_prefix: 'Standard: sensor.paket_ (nur ändern, wenn du die Sensoren umbenannt hast)',
    gradient_color: 'Nur bei Farbe des Verlaufs = Eigene Farbe',
    bg_color: 'Nur bei Hintergrund = Farbe',
    bg_image: 'Nur bei Hintergrund = Bild',
    block_hintergrund: 'Gilt für alle Blöcke: Zahlen auf der Kachel, Paketzeilen und alle Kästen im Paket-Pop-up',
    akzent_farbe: 'Aktiver Filter und „Verfolgen“-Knopf im Paket-Pop-up, die Schrift darauf passt sich an',
  };

  const EDITOR_DEFAULTS = {
    name: 'Pakete',
    icon: 'mdi:package-variant-closed',
    count_announced: true,
    show_next: true,
    show_delivered: true,
    show_outgoing: true,
    show_cancelled: false,
    hide_gifts: false,
    entity_prefix: 'sensor.paket_',
    bg_type: 'standard',
    bg_dim: 40,
    gradient: true,
    gradient_mode: 'status',
    gradient_position: 'oben_rechts',
    gradient_strength: 30,
    block_hintergrund: 'standard',
    block_farbe: [44, 44, 46],
    block_deckkraft: 100,
    akzent: 'standard',
    akzent_farbe: [239, 234, 226],
  };

  class PaketKarteEditor extends HTMLElement {
    setConfig(config) {
      this._config = { ...config };
      this._render();
    }

    set hass(h) {
      this._hass = h;
      if (this._form) this._form.hass = h;
      else this._render();
    }

    _render() {
      if (!this._hass || !this._config) return;
      if (!this._form) {
        this._form = document.createElement('ha-form');
        this._form.computeLabel = (s) => LABELS[s.name] || s.name;
        this._form.computeHelper = (s) => HELPERS[s.name] || (s.name.endsWith('_color') ? 'leer = Standardfarbe' : undefined);
        this._form.addEventListener('value-changed', (e) => {
          e.stopPropagation();
          this._config = e.detail.value;
          fire(this, 'config-changed', { config: this._config });
        });
        this.appendChild(this._form);
      }
      this._form.hass = this._hass;
      this._form.data = { ...EDITOR_DEFAULTS, ...this._config };
      this._form.schema = schemaFor({ ...EDITOR_DEFAULTS, ...this._config });
    }
  }

  /* ---------- Registrierung ---------- */
  if (!customElements.get('paket-karte')) customElements.define('paket-karte', PaketKarte);
  if (!customElements.get('paket-karte-editor')) customElements.define('paket-karte-editor', PaketKarteEditor);

  window.customCards = window.customCards || [];
  if (!window.customCards.find((c) => c.type === 'paket-karte')) {
    window.customCards.push({
      type: 'paket-karte',
      name: 'Paket-Karte',
      description: 'Pakete „Versendet“ und „In Zustellung“ auf der Kachel, alle Sendungen mit Liefertag und Verlauf im Pop-up (HasOS Pakete)',
      preview: true,
    });
  }

  console.info(`%c PAKET-KARTE %c v${VERSION} `, 'background:#e8a33d;color:#222;font-weight:700', 'background:#333;color:#fff');
})();
