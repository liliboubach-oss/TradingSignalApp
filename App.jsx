import { useState, useEffect, useCallback } from "react";

const API_KEY = "94d877b3c2eb44ed8e79f5a14995440e"; // Twelve Data API Key

const INSTRUMENTS = {
  "XAU/USD": {
    symbol: "XAU/USD",
    name: "Or / Gold",
    emoji: "🥇",
    sessions: [{ start: 14.5, end: 18 }],
    sessionLabel: "14h30 – 18h00 (Session US)",
    decimals: 2,
  },
  "EUR/USD": {
    symbol: "EUR/USD",
    name: "Euro / Dollar",
    emoji: "🇪🇺",
    sessions: [{ start: 9, end: 11 }, { start: 14.5, end: 17 }],
    sessionLabel: "9h–11h | 14h30–17h (Londres & US)",
    decimals: 5,
  },
  "NAS100": {
    symbol: "QQQ",
    name: "Nasdaq 100 (QQQ)",
    emoji: "📈",
    sessions: [{ start: 14.5, end: 17 }],
    sessionLabel: "14h30 – 17h00 (Session US)",
    decimals: 2,
  },
};

function isInSession(sessions) {
  const now = new Date();
  const h = now.getHours() + now.getMinutes() / 60;
  return sessions.some((s) => h >= s.start && h < s.end);
}

function getNextSession(sessions) {
  const now = new Date();
  const h = now.getHours() + now.getMinutes() / 60;
  for (const s of sessions) {
    if (h < s.start) {
      const diff = s.start - h;
      const hh = Math.floor(diff);
      const mm = Math.round((diff - hh) * 60);
      return `Dans ${hh}h${mm > 0 ? mm + "min" : ""}`;
    }
  }
  const diff = 24 - h + sessions[0].start;
  const hh = Math.floor(diff);
  const mm = Math.round((diff - hh) * 60);
  return `Demain dans ${hh}h${mm > 0 ? mm + "min" : ""}`;
}

function calcVWAP(candles) {
  let sumTPV = 0, sumV = 0;
  for (const c of candles) {
    const tp = (parseFloat(c.high) + parseFloat(c.low) + parseFloat(c.close)) / 3;
    const v = parseFloat(c.volume) || 1;
    sumTPV += tp * v;
    sumV += v;
  }
  return sumTPV / sumV;
}

function calcATR(candles, period = 10) {
  const slice = candles.slice(0, Math.min(period, candles.length));
  const sum = slice.reduce((acc, c) => acc + (parseFloat(c.high) - parseFloat(c.low)), 0);
  return sum / slice.length;
}

function detectStructure(candles) {
  if (candles.length < 6) return "RANGE";
  const highs = candles.map((c) => parseFloat(c.high));
  const lows = candles.map((c) => parseFloat(c.low));
  let hh = 0, hl = 0, ll = 0, lh = 0;
  for (let i = 1; i < 6; i++) {
    if (highs[i] > highs[i - 1]) hh++;
    if (lows[i] > lows[i - 1]) hl++;
    if (lows[i] < lows[i - 1]) ll++;
    if (highs[i] < highs[i - 1]) lh++;
  }
  if (hh >= 2 && hl >= 2) return "BULLISH";
  if (ll >= 2 && lh >= 2) return "BEARISH";
  return "RANGE";
}

function checkVolume(candles) {
  if (candles.length < 6) return false;
  const vols = candles.map((c) => parseFloat(c.volume) || 0);
  const avg = vols.slice(1, 11).reduce((a, b) => a + b, 0) / Math.min(10, vols.length - 1);
  return vols[0] > avg * 1.15;
}

function checkCandleQuality(candle) {
  const body = Math.abs(parseFloat(candle.close) - parseFloat(candle.open));
  const range = parseFloat(candle.high) - parseFloat(candle.low);
  if (range === 0) return false;
  return body / range > 0.45;
}

function generateSignal(candles, instrument) {
  if (!candles || candles.length < 12) return null;

  const price = parseFloat(candles[0].close);
  const vwap = calcVWAP(candles);
  const atr = calcATR(candles);
  const structure = detectStructure(candles);
  const volOk = checkVolume(candles);
  const candleOk = checkCandleQuality(candles[0]);
  const aboveVwap = price > vwap;

  const recent = candles.slice(1, 11);
  const recentHigh = Math.max(...recent.map((c) => parseFloat(c.high)));
  const recentLow = Math.min(...recent.map((c) => parseFloat(c.low)));

  const prevHigh = parseFloat(candles[1].high);
  const prevLow = parseFloat(candles[1].low);

  // MODE B: False breakout detection
  const falseBullish = prevHigh > recentHigh && price < recentHigh - atr * 0.1;
  const falseBearish = prevLow < recentLow && price > recentLow + atr * 0.1;

  // MODE A: Real breakout
  const bullBreak = price > recentHigh - atr * 0.05 && !falseBullish;
  const bearBreak = price < recentLow + atr * 0.05 && !falseBearish;

  let direction = null, mode = null, confirmations = [];

  if (falseBullish) {
    direction = "SELL"; mode = "B";
    confirmations = [
      { ok: true, label: "✅ Fausse cassure haussière (piège haussier)" },
      { ok: true, label: "✅ Rejet au-dessus du niveau clé" },
      { ok: volOk, label: volOk ? "✅ Volume présent sur le rejet" : "⚠️ Volume faible — prudence" },
      { ok: !aboveVwap, label: !aboveVwap ? "✅ VWAP — Bias vendeur confirmé" : "⚠️ VWAP — Encore au-dessus" },
    ];
  } else if (falseBearish) {
    direction = "BUY"; mode = "B";
    confirmations = [
      { ok: true, label: "✅ Fausse cassure baissière (piège baissier)" },
      { ok: true, label: "✅ Rejet en dessous du niveau clé" },
      { ok: volOk, label: volOk ? "✅ Volume présent sur le rejet" : "⚠️ Volume faible — prudence" },
      { ok: aboveVwap, label: aboveVwap ? "✅ VWAP — Bias acheteur confirmé" : "⚠️ VWAP — Encore en dessous" },
    ];
  } else if (bullBreak) {
    direction = "BUY"; mode = "A";
    confirmations = [
      { ok: aboveVwap, label: aboveVwap ? "✅ VWAP — Au-dessus (bias acheteur)" : "❌ VWAP — En dessous (pas aligné)" },
      { ok: structure === "BULLISH", label: structure === "BULLISH" ? "✅ Structure HH/HL haussière" : "❌ Structure — Pas haussière" },
      { ok: volOk, label: volOk ? "✅ Volume croissant sur la cassure" : "❌ Volume — Insuffisant" },
      { ok: candleOk, label: candleOk ? "✅ Bougie propre — Corps plein" : "❌ Bougie — Mèches importantes" },
    ];
  } else if (bearBreak) {
    direction = "SELL"; mode = "A";
    confirmations = [
      { ok: !aboveVwap, label: !aboveVwap ? "✅ VWAP — En dessous (bias vendeur)" : "❌ VWAP — Au-dessus (pas aligné)" },
      { ok: structure === "BEARISH", label: structure === "BEARISH" ? "✅ Structure LH/LL baissière" : "❌ Structure — Pas baissière" },
      { ok: volOk, label: volOk ? "✅ Volume croissant sur la cassure" : "❌ Volume — Insuffisant" },
      { ok: candleOk, label: candleOk ? "✅ Bougie propre — Corps plein" : "❌ Bougie — Mèches importantes" },
    ];
  }

  if (!direction) return null;

  const valid = confirmations.filter((c) => c.ok).length;
  if (valid < 3) return null;

  const slDist = atr * 1.5;
  const tpDist = slDist * 1.5;
  const sl = direction === "BUY" ? price - slDist : price + slDist;
  const tp = direction === "BUY" ? price + tpDist : price - tpDist;

  return { direction, mode, confirmations, valid, price, vwap, sl, tp, atr, structure };
}

export default function App() {
  const [tab, setTab] = useState("XAU/USD");
  const [data, setData] = useState({});
  const [loading, setLoading] = useState({});
  const [errors, setErrors] = useState({});
  const [lastUpdate, setLastUpdate] = useState(null);
  const [clock, setClock] = useState(new Date());

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const fetchInstrument = useCallback(async (key) => {
    const inst = INSTRUMENTS[key];
    setLoading((p) => ({ ...p, [key]: true }));
    try {
      const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(inst.symbol)}&interval=15min&outputsize=30&apikey=${API_KEY}`;
      const res = await fetch(url);
      const json = await res.json();
      if (json.status === "error" || !json.values) throw new Error(json.message || "Erreur API Twelve Data");
      const candles = json.values;
      const price = parseFloat(candles[0].close);
      const vwap = calcVWAP(candles);
      const structure = detectStructure(candles);
      const atr = calcATR(candles);
      const signal = generateSignal(candles, inst);
      setData((p) => ({ ...p, [key]: { price, vwap, structure, atr, signal } }));
      setErrors((p) => ({ ...p, [key]: null }));
    } catch (e) {
      setErrors((p) => ({ ...p, [key]: e.message }));
    } finally {
      setLoading((p) => ({ ...p, [key]: false }));
      setLastUpdate(new Date());
    }
  }, []);

  useEffect(() => {
    Object.keys(INSTRUMENTS).forEach((k) => fetchInstrument(k));
    const t = setInterval(() => Object.keys(INSTRUMENTS).forEach((k) => fetchInstrument(k)), 180000);
    return () => clearInterval(t);
  }, [fetchInstrument]);

  const inst = INSTRUMENTS[tab];
  const d = data[tab];
  const inSession = isInSession(inst.sessions);
  const fmt = (v) => v != null ? v.toFixed(inst.decimals) : "—";

  const styles = {
    root: { minHeight: "100vh", background: "#080c14", fontFamily: "'DM Mono', 'Courier New', monospace", color: "#c9d8f0" },
    header: { background: "linear-gradient(180deg,#0c1628 0%,#080c14 100%)", borderBottom: "1px solid #1a2e4a", padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center" },
    logo: { fontSize: "11px", fontWeight: 700, color: "#5b9bd5", letterSpacing: "4px" },
    title: { fontSize: "18px", fontWeight: 700, color: "#7ec8ff", marginTop: "2px" },
    clock: { fontSize: "26px", fontWeight: 700, color: "#7ec8ff", textAlign: "right" },
    subClock: { fontSize: "10px", color: "#3a5878", textAlign: "right", marginTop: "2px" },
    tabs: { display: "flex", background: "#0c1220", borderBottom: "1px solid #1a2e4a" },
    tab: (active) => ({ flex: 1, padding: "13px 8px", background: active ? "#0e1c30" : "transparent", border: "none", borderBottom: active ? "2px solid #5b9bd5" : "2px solid transparent", color: active ? "#7ec8ff" : "#3a5878", cursor: "pointer", fontFamily: "'DM Mono','Courier New',monospace", fontSize: "12px", letterSpacing: "1px", transition: "all 0.2s" }),
    body: { padding: "18px 20px" },
    sessionBar: (on) => ({ background: on ? "rgba(34,197,94,0.08)" : "rgba(239,68,68,0.08)", border: `1px solid ${on ? "#22c55e" : "#ef4444"}`, borderRadius: "8px", padding: "11px 16px", marginBottom: "16px", display: "flex", justifyContent: "space-between", alignItems: "center" }),
    grid3: { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px", marginBottom: "16px" },
    card: { background: "#0c1628", border: "1px solid #1a2e4a", borderRadius: "8px", padding: "14px" },
    label: { fontSize: "9px", color: "#3a5878", letterSpacing: "2.5px", marginBottom: "6px", textTransform: "uppercase" },
    val: (color) => ({ fontSize: "20px", fontWeight: 700, color: color || "#7ec8ff" }),
    sub: (color) => ({ fontSize: "10px", color: color || "#3a5878", marginTop: "3px" }),
    signalBox: (dir) => ({ background: dir === "BUY" ? "rgba(34,197,94,0.07)" : "rgba(239,68,68,0.07)", border: `2px solid ${dir === "BUY" ? "#22c55e" : "#ef4444"}`, borderRadius: "12px", padding: "22px", marginBottom: "16px" }),
    noSignal: { background: "#0c1628", border: "1px solid #1a2e4a", borderRadius: "12px", padding: "36px", textAlign: "center", marginBottom: "16px" },
    rulesBar: { background: "#0c1628", border: "1px solid #1a2e4a", borderRadius: "8px", padding: "14px" },
    ruleGrid: { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px", marginTop: "10px", fontSize: "11px", color: "#5b9bd5" },
    dot: (on) => ({ width: "7px", height: "7px", borderRadius: "50%", background: on ? "#22c55e" : "#ef4444", display: "inline-block", marginRight: "6px" }),
    refreshBtn: { background: "transparent", border: "1px solid #1a2e4a", borderRadius: "6px", color: "#3a5878", padding: "4px 10px", cursor: "pointer", fontFamily: "'DM Mono','Courier New',monospace", fontSize: "10px" },
  };

  return (
    <div style={styles.root}>
      {/* Header */}
      <div style={styles.header}>
        <div>
          <div style={styles.logo}>INES TRADING SYSTEM</div>
          <div style={styles.title}>⚡ SIGNAL ASSISTANT v1.0</div>
        </div>
        <div>
          <div style={styles.clock}>{clock.toLocaleTimeString("fr-BE")}</div>
          <div style={styles.subClock}>
            {lastUpdate ? `Màj: ${lastUpdate.toLocaleTimeString("fr-BE")} · Actualisation: 3 min` : "Chargement..."}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={styles.tabs}>
        {Object.entries(INSTRUMENTS).map(([key, inst]) => {
          const sess = isInSession(inst.sessions);
          const active = key === tab;
          return (
            <button key={key} onClick={() => setTab(key)} style={styles.tab(active)}>
              <span style={styles.dot(sess)} />
              {key}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div style={styles.body}>

        {/* Session */}
        <div style={styles.sessionBar(inSession)}>
          <div>
            <div style={{ fontSize: "9px", color: "#3a5878", letterSpacing: "2px" }}>SESSION {inst.name.toUpperCase()}</div>
            <div style={{ fontWeight: 700, color: inSession ? "#22c55e" : "#ef4444", fontSize: "13px" }}>
              {inSession ? "🟢 ACTIVE — TRADING AUTORISÉ" : `🔴 FERMÉE — ${getNextSession(inst.sessions).toUpperCase()}`}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px" }}>
            <div style={{ fontSize: "10px", color: "#3a5878" }}>{inst.sessionLabel}</div>
            <button style={styles.refreshBtn} onClick={() => fetchInstrument(tab)}>
              {loading[tab] ? "↻ Chargement..." : "↻ Actualiser"}
            </button>
          </div>
        </div>

        {/* Error */}
        {errors[tab] && (
          <div style={{ background: "rgba(239,68,68,0.1)", border: "1px solid #ef4444", borderRadius: "8px", padding: "14px", color: "#ef4444", marginBottom: "14px", fontSize: "13px" }}>
            ⚠️ {errors[tab]}
          </div>
        )}

        {/* Loading */}
        {loading[tab] && !d && (
          <div style={{ textAlign: "center", padding: "40px", color: "#3a5878" }}>
            ↻ Connexion à Twelve Data...
          </div>
        )}

        {/* Market Data */}
        {d && (
          <>
            <div style={styles.grid3}>
              <div style={styles.card}>
                <div style={styles.label}>Prix Actuel (M15)</div>
                <div style={styles.val()}>{fmt(d.price)}</div>
              </div>
              <div style={styles.card}>
                <div style={styles.label}>VWAP</div>
                <div style={styles.val(d.price > d.vwap ? "#22c55e" : "#ef4444")}>{fmt(d.vwap)}</div>
                <div style={styles.sub(d.price > d.vwap ? "#22c55e" : "#ef4444")}>
                  {d.price > d.vwap ? "▲ Bias ACHETEUR" : "▼ Bias VENDEUR"}
                </div>
              </div>
              <div style={styles.card}>
                <div style={styles.label}>Structure</div>
                <div style={styles.val(d.structure === "BULLISH" ? "#22c55e" : d.structure === "BEARISH" ? "#ef4444" : "#f59e0b")}>
                  {d.structure === "BULLISH" ? "HH/HL" : d.structure === "BEARISH" ? "LH/LL" : "RANGE"}
                </div>
                <div style={styles.sub()}>
                  {d.structure === "BULLISH" ? "📈 Tendance haussière" : d.structure === "BEARISH" ? "📉 Tendance baissière" : "↔ Sans tendance claire"}
                </div>
              </div>
            </div>

            {/* Signal */}
            {d.signal ? (
              <div style={styles.signalBox(d.signal.direction)}>
                {/* Signal Header */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "18px" }}>
                  <div>
                    <div style={{ fontSize: "9px", color: "#3a5878", letterSpacing: "3px", marginBottom: "4px" }}>
                      SIGNAL DÉTECTÉ · MODE {d.signal.mode} · {d.signal.valid}/4 CONFIRMATIONS
                    </div>
                    <div style={{ fontSize: "30px", fontWeight: 700, color: d.signal.direction === "BUY" ? "#22c55e" : "#ef4444" }}>
                      {d.signal.direction === "BUY" ? "⬆ BUY" : "⬇ SELL"}
                    </div>
                    <div style={{ fontSize: "11px", color: "#3a5878", marginTop: "2px" }}>
                      {d.signal.mode === "A" ? "Breakout + Confirmation" : "Fausse cassure — Retournement"}
                    </div>
                  </div>
                  <div style={{
                    background: inSession ? "rgba(34,197,94,0.15)" : "rgba(239,68,68,0.15)",
                    border: `1px solid ${inSession ? "#22c55e" : "#ef4444"}`,
                    borderRadius: "8px", padding: "8px 14px",
                    fontSize: "11px", color: inSession ? "#22c55e" : "#ef4444", textAlign: "center"
                  }}>
                    {inSession ? "✅ Dans la fenêtre" : "⚠️ Hors session"}
                  </div>
                </div>

                {/* SL/TP */}
                <div style={styles.grid3}>
                  <div style={{ background: "#080c14", borderRadius: "8px", padding: "12px", textAlign: "center" }}>
                    <div style={styles.label}>Entrée</div>
                    <div style={styles.val()}>{fmt(d.signal.price)}</div>
                  </div>
                  <div style={{ background: "#080c14", borderRadius: "8px", padding: "12px", textAlign: "center" }}>
                    <div style={{ ...styles.label, color: "#ef4444" }}>Stop Loss</div>
                    <div style={styles.val("#ef4444")}>{fmt(d.signal.sl)}</div>
                    <div style={styles.sub()}>Basé sur structure</div>
                  </div>
                  <div style={{ background: "#080c14", borderRadius: "8px", padding: "12px", textAlign: "center" }}>
                    <div style={{ ...styles.label, color: "#22c55e" }}>Take Profit</div>
                    <div style={styles.val("#22c55e")}>{fmt(d.signal.tp)}</div>
                    <div style={styles.sub()}>RR 1.5 · TP partiel ici</div>
                  </div>
                </div>

                {/* Confirmations */}
                <div style={{ marginTop: "16px" }}>
                  <div style={styles.label}>Confirmations</div>
                  {d.signal.confirmations.map((c, i) => (
                    <div key={i} style={{
                      padding: "7px 0",
                      fontSize: "12px",
                      color: c.ok ? "#22c55e" : c.label.startsWith("⚠️") ? "#f59e0b" : "#ef4444",
                      borderBottom: "1px solid #1a2e4a"
                    }}>
                      {c.label}
                    </div>
                  ))}
                </div>

                {/* Hors session warning */}
                {!inSession && (
                  <div style={{ marginTop: "14px", background: "rgba(239,68,68,0.1)", border: "1px solid #ef4444", borderRadius: "6px", padding: "10px", fontSize: "11px", color: "#ef4444" }}>
                    ⚠️ Signal détecté hors fenêtre horaire — Attends la session avant d'exécuter sur TradeLocker
                  </div>
                )}

                {/* Reminder */}
                <div style={{ marginTop: "12px", background: "rgba(91,155,213,0.08)", border: "1px solid #1a2e4a", borderRadius: "6px", padding: "10px", fontSize: "11px", color: "#5b9bd5" }}>
                  💡 Tu exécutes manuellement sur TradeLocker — Place le SL EN PREMIER
                </div>
              </div>
            ) : (
              <div style={styles.noSignal}>
                <div style={{ fontSize: "36px", marginBottom: "10px" }}>⏳</div>
                <div style={{ color: "#3a5878", fontSize: "14px", fontWeight: 700 }}>Aucun setup valide détecté</div>
                <div style={{ color: "#1a2e4a", fontSize: "11px", marginTop: "8px" }}>
                  Moins de 3 confirmations — Patience, attends le bon moment
                </div>
              </div>
            )}
          </>
        )}

        {/* Rules Bar */}
        <div style={styles.rulesBar}>
          <div style={styles.label}>Règles Top One Trader — Toujours actives</div>
          <div style={styles.ruleGrid}>
            <div>📊 Risque standard: 0.05%</div>
            <div>📊 Risque max A+: 0.10%</div>
            <div>📊 RR minimum: 1.5</div>
            <div>🔴 SL: Toujours en premier</div>
            <div>✂️ TP partiel à RR 1.5</div>
            <div>⏰ 1 trade/jour max</div>
          </div>
        </div>

      </div>
    </div>
  );
}
