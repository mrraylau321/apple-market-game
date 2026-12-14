import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import QRCode from "qrcode";
import {
  Apple,
  ArrowRight,
  Link,
  LockKeyhole,
  Shuffle,
  Play,
  Square,
  Eye,
  EyeOff,
  Settings2,
  Users,
  ArrowUpRight,
  Check,
  X,
  Clock,
  Send,
} from "lucide-react";
import "./style.css";

const money = (n) =>
  (n / 100).toLocaleString("en-HK", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
const signed = (n) => (n >= 0 ? "+" : "−") + money(Math.abs(n));
const roleName = (r) =>
  r === "buyer" ? "買方" : r === "seller" ? "賣方" : "待抽籤";
const phaseName = {
  lobby: "等候入場",
  ready: "分組完成",
  live: "交易進行中",
  ended: "本回合已結束",
};
function readRoute() {
  const { pathname } = location;
  const match = pathname.match(/^\/(host|join)(?:\/([a-zA-Z2-9]{4}))?\/?$/);
  const entry = match?.[1];
  const room = match?.[2]?.toUpperCase() || "";
  let session = null;
  if (room) {
    try {
      const saved = JSON.parse(localStorage.getItem(`apple:${entry}:${room}`));
      const kind = entry === "host" ? "admin" : "player";
      if (saved?.room === room && saved.kind === kind && saved.token)
        session = saved;
    } catch {
      // A broken or unavailable storage entry should still allow signing in.
    }
  }
  return { pathname, entry, room, session };
}
async function api(url, data, auth) {
  const r = await fetch(url, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: `Bearer ${auth.token}` } : {}),
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  const b = await r.json();
  if (!r.ok) throw Error(b.error || "連線失敗，請重試");
  return b;
}
function Button({ children, icon: Icon, secondary = false, ...props }) {
  return (
    <button className={secondary ? "button secondary" : "button"} {...props}>
      {Icon && <Icon size={18} />}
      <span>{children}</span>
    </button>
  );
}
function App() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    function restore() {
      const next = readRoute();
      // Following the in-game offers anchor should preserve the current form.
      setRoute((prev) => (prev.pathname === next.pathname ? prev : next));
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  // Reset all room-specific UI and subscriptions together, including QR sign-in
  // where the path is identical before and after joining.
  return (
    <MarketPage
      key={`${route.pathname}:${!!route.session}`}
      route={route}
      setRoute={setRoute}
    />
  );
}

function MarketPage({ route, setRoute }) {
  const { session, room: initialRoom, pathname } = route;
  const hostEntry = route.entry === "host";
  const [state, setState] = useState(null),
    [error, setError] = useState(route.error || ""),
    [busy, setBusy] = useState(false),
    [connected, setConnected] = useState(false),
    [tab, setTab] = useState("game"),
    [room, setRoom] = useState(initialRoom),
    [name, setName] = useState(""),
    [notice, setNotice] = useState(""),
    [username, setUsername] = useState(""),
    [password, setPassword] = useState("");
  useEffect(() => {
    if (!session) return;
    function expired(message) {
      if (location.pathname !== pathname) return;
      const key = `apple:${route.entry}:${session.room}`;
      try {
        // Another tab may already have saved a replacement session.
        if (JSON.parse(localStorage.getItem(key))?.token === session.token)
          localStorage.removeItem(key);
      } catch {
        // The in-memory session still needs to be released.
      }
      if (hostEntry) history.replaceState(null, "", "/host");
      setRoute({ ...readRoute(), session: null, error: message });
    }
    // The server sends a fresh snapshot on every connection. A separate GET
    // could arrive later and overwrite a newer socket update.
    const socket = io({ auth: session });
    socket.on("connect", () => {
      setConnected(true);
      setError("");
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("session_expired", expired);
    socket.on("connect_error", (e) => {
      if (e.data?.code === "SESSION_EXPIRED") return expired(e.message);
      setConnected(false);
      setError(e.message);
    });
    socket.on("state", (s) => setState(s));
    return () => {
      socket.off();
      socket.disconnect();
    };
  }, [route, setRoute]);
  async function run(fn) {
    setBusy(true);
    setError("");
    try {
      return await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function enter(s) {
    if (location.pathname !== pathname) return;
    const entry = s.kind === "admin" ? "host" : "join";
    const target = `/${entry}/${s.room}`;
    try {
      localStorage.setItem(`apple:${entry}:${s.room}`, JSON.stringify(s));
    } catch {
      // Allow play for this visit even when storage is disabled.
    }
    if (route.entry === entry && initialRoom === s.room)
      history.replaceState(null, "", target);
    else history.pushState(null, "", target);
    setRoute({ pathname: target, entry, room: s.room, session: s });
  }
  function admin(action, data) {
    return run(() =>
      api(`/api/rooms/${session.room}/admin`, { action, data }, session),
    );
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("已複製連結");
      setTimeout(() => setNotice(""), 2500);
    } catch {
      setError("未能複製，請直接選取連結");
    }
  }
  const disabled = busy || !connected;
  return (
    <div className="shell">
      <header className="masthead">
        <a className="brand" href="/">
          <Apple aria-hidden="true" />
          <span>
            蘋果市場 <small>APPLE MARKET</small>
          </span>
        </a>
        <div className="connection">
          <i className={connected ? "dot online" : "dot"} />
          {session
            ? connected
              ? `已連線 · ${session.kind === "admin" ? "主持人" : "玩家"}`
              : "正在連線…"
            : "一場關於價格嘅遊戲"}
        </div>
      </header>
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {!session && hostEntry && (
        <main className="host-entry">
          <section
            className="panel host-login"
            aria-labelledby="host-login-title"
          >
            <span className="eyebrow">HOST ENTRANCE</span>
            <h2 id="host-login-title">主持人，準備開市。</h2>
            <p>登入後建立新場次，再設定今場規則。</p>
            <form
              className="login-form"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const fields = new FormData(e.currentTarget);
                  const s = await api("/api/rooms", {
                    username: String(fields.get("username") || "").trim(),
                    password: String(fields.get("password") || ""),
                  });
                  setPassword("");
                  enter(s);
                });
              }}
            >
              <label>
                主持人帳號
                <input
                  name="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </label>
              <label>
                主持人密碼
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </label>
              {error && (
                <p className="loss" role="alert">
                  {error}
                </p>
              )}
              <div className="actions">
                <a className="button secondary" href="/">返回</a>
                <Button type="submit" disabled={busy}>
                  {busy ? "正在建立場次…" : "登入並建立場次"}
                </Button>
              </div>
            </form>
          </section>
        </main>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
          <button aria-label="關閉提示" onClick={() => setError("")}>
            <X size={18} />
          </button>
        </div>
      )}
      {!session && !hostEntry ? (
        <main className="welcome">
          <div className="welcome-intro">
            <span className="eyebrow">THE MARKET IS YOURS</span>
            <h1>
              你嘅底牌。
              <br />
              你嘅好買賣。
            </h1>
            <p>
              一個秘密底價，一場自由交易。
              <br />
              搵個對手，傾個好價，睇吓邊個最識做生意。
            </p>
            <div className="welcome-stamp">
              <Apple size={44} />
              <span>
                自由議價
                <br />
                <b>真人對真人</b>
              </span>
            </div>
          </div>
          <section className="entry panel">
            <span className="eyebrow">
              {initialRoom ? "WELCOME TO THE MARKET" : "JOIN THE MARKET"}
            </span>
            <h2>{initialRoom ? "入場先，底牌等陣揭。" : "準備好入場？"}</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () =>
                  enter(
                    await api(`/api/rooms/${room.trim().toUpperCase()}/join`, {
                      name,
                    }),
                  ),
                );
              }}
            >
              <label>
                房間代碼
                <input
                  value={room}
                  onChange={(e) => setRoom(e.target.value.toUpperCase())}
                  placeholder="例如 A7K3"
                  maxLength={4}
                  required
                  pattern="[A-Z2-9]{4}"
                  autoComplete="off"
                />
              </label>
              <label>
                你嘅名字
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="大家點稱呼你？"
                  maxLength={24}
                  required
                  autoComplete="nickname"
                />
              </label>
              <Button disabled={busy} icon={ArrowRight}>
                {busy ? "正在入場…" : "加入市場"}
              </Button>
            </form>
            <div className="entry-divider" />
            <p className="muted">你係今場主持人？</p>
            <a className="button secondary" href="/host">
              <Users size={18} aria-hidden="true" />
              <span>建立新場次</span>
            </a>
            <small className="fineprint">
              唔使註冊。入場後留住呢個瀏覽器，就可以接返遊戲。
            </small>
          </section>
        </main>
      ) : !session ? null : !state ? (
        <main className="loading">
          <Apple />
          <h2>正在連接市場…</h2>
          <p>免費 demo 第一次開啟可能需要約一分鐘。</p>
          <a href="/">返回入口</a>
        </main>
      ) : (
        <>
          <div className="room-heading">
            <div>
              <span className="eyebrow">
                ROOM /{" "}
                {state.admin ? "現場交易" : `第 ${state.round || 1} 回合`}
              </span>
              <h1>
                {state.admin
                  ? {
                      lobby: "等齊人，就開市。",
                      ready: "底牌已派，準備開市。",
                      live: "好買賣，自己傾。",
                      ended: "收市，睇吓戰績。",
                    }[state.phase]
                  : state.phase === "lobby"
                    ? `你好，${state.me.name}。`
                    : state.phase === "ready"
                      ? "你嘅身份，揭盅。"
                      : state.phase === "ended"
                        ? "抖一抖，下一場再嚟。"
                        : "好價，就成交。"}
              </h1>
            </div>
            <div className="room-code">
              <span>房間代碼</span>
              <strong>{state.id}</strong>
            </div>
          </div>
          {state.admin ? (
            <>
              <nav className="tabs" aria-label="主持人頁面">
                <button
                  className={tab === "game" ? "active" : ""}
                  onClick={() => setTab("game")}
                >
                  遊戲大廳
                </button>
                <button
                  className={tab === "settings" ? "active" : ""}
                  onClick={() => setTab("settings")}
                >
                  <Settings2 size={17} />
                  遊戲設定
                </button>
              </nav>
              {tab === "settings" ? (
                <Settings
                  state={state}
                  save={(data) => admin("settings", data)}
                  disabled={disabled}
                />
              ) : (
                <Host
                  state={state}
                  admin={admin}
                  disabled={disabled}
                  copy={copy}
                />
              )}
            </>
          ) : (
            <Player
              state={state}
              session={session}
              run={run}
              disabled={disabled}
            />
          )}
        </>
      )}
      <footer>
        <div className="steps">
          <span>
            <b>01</b> 掃碼入場
          </span>
          <i />
          <span>
            <b>02</b> 抽籤分組
          </span>
          <i />
          <span>
            <b>03</b> 自由交易
          </span>
        </div>
        <span className="privacy">
          <LockKeyhole size={14} /> 底牌只屬於你
        </span>
      </footer>
    </div>
  );
}
function Timer({ state }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(state.serverTime - Date.now()), [state.serverTime]);
  const secs = state.endsAt
    ? Math.max(0, Math.ceil((state.endsAt - now - offset) / 1000))
    : 0;
  return (
    <div className="timer">
      <Clock size={20} />
      <strong>
        {String(Math.floor(secs / 60)).padStart(2, "0")}:
        {String(secs % 60).padStart(2, "0")}
      </strong>
      <span>剩餘時間</span>
    </div>
  );
}
function QR({ id, copy }) {
  const [qr, setQr] = useState("");
  const url = `${location.origin}/join/${id}`;
  useEffect(() => {
    QRCode.toDataURL(url, {
      width: 320,
      margin: 2,
      color: { dark: "#183e32", light: "#ffffff" },
    }).then(setQr);
  }, [url]);
  return (
    <section className="panel qr-panel">
      <span className="eyebrow">COME ON IN</span>
      <h2>掃碼入場</h2>
      {qr ? (
        <img src={qr} alt={`掃描加入房間 ${id}`} width="252" height="252" />
      ) : (
        <div className="qr-placeholder" />
      )}
      <p>打個名，等抽籤。</p>
      <a className="join-url" href={url}>
        {url}
      </a>
      <Button secondary icon={Link} onClick={() => copy(url)}>
        複製入場連結
      </Button>
    </section>
  );
}
function Roster({ state }) {
  const show = state.settings.showProfits || state.reveal;
  const list = show
    ? [...state.players].sort((a, b) => b.profit - a.profit)
    : state.players;
  return (
    <section className="panel roster">
      <div className="section-heading">
        <h2>
          {show ? "市場排行榜" : "入場名單"}{" "}
          <span>{String(state.players.length).padStart(2, "0")}</span>
        </h2>
        <span className="badge">{phaseName[state.phase]}</span>
      </div>
      {!list.length ? (
        <div className="empty">
          <Users size={36} />
          <h3>第一位玩家，會係邊個？</h3>
          <p>
            投影呢個畫面，叫大家掃 QR code 入場。
            <br />
            至少兩位玩家就可以抽籤。
          </p>
        </div>
      ) : (
        <div className={show ? "ranking" : "roster-grid"}>
          {list.map((p, i) => (
            <div className="person" key={p.id}>
              <span className="person-index">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="person-name">
                <strong>{p.name}</strong>
                <small>
                  {p.id} {p.role && `· ${roleName(p.role)}`}
                </small>
              </div>
              {show && (
                <div className="person-score">
                  <b className={p.profit < 0 ? "loss" : ""}>
                    {signed(p.profit)}
                  </b>
                  <small>結餘 {money(p.balance)}</small>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
function Host({ state, admin, disabled, copy }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <main>
      <div className="host-grid">
        {state.phase === "lobby" || state.phase === "ready" ? (
          <QR id={state.id} copy={copy} />
        ) : (
          <section className="panel round-panel">
            <span className="eyebrow">
              ROUND {String(state.round).padStart(2, "0")}
            </span>
            <h2>{state.phase === "live" ? "市場開放中" : "本回合收市"}</h2>
            {state.phase === "live" ? (
              <Timer state={state} />
            ) : (
              <div className="closed-mark">
                <Apple size={64} />
              </div>
            )}
            <div className="round-stats">
              <div>
                <strong>{state.tradeCount}</strong>
                <span>累計成交</span>
              </div>
              <div>
                <strong>{state.players.length}</strong>
                <span>場內玩家</span>
              </div>
            </div>
            <p className="muted">
              {state.phase === "live"
                ? "報價只會傳畀指定玩家。"
                : "繼續比賽會保留身份、底價同累計賺蝕。"}
            </p>
          </section>
        )}
        <Roster state={state} />
      </div>
      <div className="host-actions">
        {state.phase === "lobby" || state.phase === "ready" ? (
          <>
            <Button
              icon={Shuffle}
              disabled={
                disabled || state.players.length < 2 || state.phase !== "lobby"
              }
              onClick={() => admin("draw")}
            >
              抽籤分組
            </Button>
            <Button
              icon={Play}
              disabled={disabled || state.phase !== "ready"}
              onClick={() => admin("start")}
            >
              開始交易
            </Button>
          </>
        ) : state.phase === "live" ? (
          <>
            <div className="live-note">
              <i className="dot online" /> 第 {state.round} 回合 · 自由交易中
            </div>
            <Button
              secondary
              icon={Square}
              disabled={disabled}
              onClick={() => setConfirm(true)}
            >
              提前結束回合
            </Button>
          </>
        ) : (
          <>
            <Button
              secondary
              icon={state.reveal ? EyeOff : Eye}
              disabled={disabled}
              onClick={() => admin("reveal", { reveal: !state.reveal })}
            >
              {state.reveal ? "收起成績" : "公布大家賺蝕"}
            </Button>
            <Button
              icon={ArrowRight}
              disabled={disabled}
              onClick={() => admin("continue")}
            >
              繼續比賽
            </Button>
          </>
        )}
      </div>
      <div className="host-footnote">
        <LockKeyhole size={16} />
        <span>
          {state.settings.showTrades ? "成交明細公開" : "成交明細保密"} ·{" "}
          {state.settings.showProfits ? "賺蝕公開" : "賺蝕預設保密"} ·
          底價永不公開
        </span>
      </div>
      {state.settings.showTrades && <TradeList state={state} />}
      <details className="demo-note">
        <summary>主持人須知 · 免費 Demo</summary>
        <p>
          呢個瀏覽器保存主持人權限，請勿清除網站資料。每場最多 200
          位玩家。免費主機休眠或重啟會清空場次；活動開始前先開啟頁面。一般重新整理會自動接返。建議活動後即時匯出已公開成績。
        </p>
        <Button
          secondary
          onClick={() => {
            const safe = {
              room: state.id,
              round: state.round,
              players: state.players,
              trades: state.trades,
            };
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(safe, null, 2)], {
                type: "application/json",
              }),
            );
            const a = document.createElement("a");
            a.href = url;
            a.download = `apple-market-${state.id}.json`;
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          匯出目前可見資料
        </Button>
      </details>
      {confirm && (
        <div className="modal-backdrop">
          <section
            className="panel modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="end-title"
          >
            <h2 id="end-title">提早收市？</h2>
            <p>
              未接受嘅報價會失效。已成交嘅賺蝕會保留，之後可以繼續下一回合。
            </p>
            <div className="actions">
              <Button secondary onClick={() => setConfirm(false)}>
                繼續交易
              </Button>
              <Button
                onClick={() => {
                  setConfirm(false);
                  admin("end");
                }}
              >
                結束回合
              </Button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
function Settings({ state, save, disabled }) {
  const [s, setS] = useState(state.settings),
    [saved, setSaved] = useState(false);
  const locked = state.phase !== "lobby";
  const number = (key, label, hint, opts = {}) => (
    <label>
      {label}
      <input
        type="number"
        min="0"
        max="100000"
        step="1"
        {...opts}
        value={s[key]}
        disabled={locked}
        onChange={(e) => {
          setSaved(false);
          setS({
            ...s,
            [key]: e.target.value === "" ? "" : Number(e.target.value),
          });
        }}
        required
      />
      {hint && <small>{hint}</small>}
    </label>
  );
  const toggle = (key, label, hint) => (
    <label className="toggle-row">
      <div>
        <strong>{label}</strong>
        <small>{hint}</small>
      </div>
      <input
        type="checkbox"
        checked={s[key]}
        disabled={locked}
        onChange={(e) => {
          setSaved(false);
          setS({ ...s, [key]: e.target.checked });
        }}
      />
    </label>
  );
  return (
    <main className="settings">
      <div className="settings-intro">
        <span className="eyebrow">SET THE RULES</span>
        <h2>今場，點樣玩？</h2>
        <p>
          所有設定要喺抽籤前儲存。
          <br />
          買賣人數最多差一人；底價分層隨機分配，盡量平均涵蓋範圍。
        </p>
        {locked && <p className="badge">已抽籤 · 設定已鎖定</p>}
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await save(s);
          if (r) setSaved(true);
        }}
      >
        <section className="settings-section">
          <h3>01 / 秘密底價</h3>
          <p className="muted">
            買方係每個蘋果嘅估值；賣方係每個蘋果嘅成本。兩邊都只睇到自己嘅數字。
          </p>
          <div className="form-grid">
            {number("buyerMin", "買方最低估值")}
            {number("buyerMax", "買方最高估值")}
            {number("sellerMin", "賣方最低成本")}
            {number("sellerMax", "賣方最高成本")}
          </div>
          {toggle(
            "rerollAfterTrade",
            "每次成交後重新抽底價",
            "預設開啟。買賣雙方各自喺設定範圍重新隨機抽價；可以抽中相同數字。",
          )}
          <p className="muted">
            每次成交都會清空雙方所有未完成報價，包括同其他玩家嘅報價。
          </p>
        </section>
        <section className="settings-section">
          <h3>02 / 資金與交易</h3>
          <div className="form-grid">
            {number(
              "initialBalance",
              "每人起始結餘",
              "每單按賺蝕加減，唔會再扣成交本金。",
            )}
            {number(
              "fee",
              "每方每單手續費",
              "買賣雙方各自扣此金額，0 即免費。",
              { step: ".01", max: 10000 },
            )}
            {number("minutes", "每回合時限（分鐘）", "每次繼續比賽重新倒數。", {
              min: ".25",
              max: 120,
              step: ".25",
            })}
            {number(
              "tradeLimit",
              "每人每回合成交上限",
              "0 = 無限次；下一回合重置成交次數。",
            )}
          </div>
          {toggle(
            "allowNegative",
            "容許負結餘",
            "關閉時，只要任何一方成交後結餘低於 0，系統就會拒絕。",
          )}
        </section>
        <section className="settings-section">
          <h3>03 / 公開資料</h3>
          {toggle(
            "showTrades",
            "公開成交明細",
            "所有人可見買賣雙方 ID 及成交價。預設關閉。",
          )}
          {toggle(
            "showProfits",
            "即時公開所有人賺蝕",
            "所有人可見排行榜及結餘。預設關閉。",
          )}
          <p className="muted">
            <LockKeyhole size={14} />{" "}
            無論設定如何，秘密底價都唔會公開。收市後仍可單獨公布成績。
          </p>
        </section>
        <Button icon={Check} disabled={disabled || locked}>
          儲存設定
        </Button>
        {saved && (
          <span className="saved" role="status">
            設定已儲存
          </span>
        )}
      </form>
    </main>
  );
}
function Player({ state, session, run, disabled }) {
  const [to, setTo] = useState(""),
    [price, setPrice] = useState(""),
    [sent, setSent] = useState(false),
    [accepting, setAccepting] = useState(null),
    [privateVisible, setPrivateVisible] = useState(true);
  const me = state.me;
  useEffect(() => {
    setPrice("");
    setSent(false);
    setAccepting(null);
  }, [me.count]);
  useEffect(() => {
    if (
      accepting &&
      !state.offers.some((o) => o.id === accepting.id && o.status === "pending")
    ) {
      setAccepting(null);
    }
  }, [state.offers, accepting]);
  const opponents = state.players
    .filter((p) => p.role && p.role !== me.role)
    .sort((a, b) => Number(a.id) - Number(b.id));
  const gain =
    price === ""
      ? null
      : Math.round(
          (me.role === "buyer"
            ? me.value - Number(price)
            : Number(price) - me.value) *
            100 -
            state.settings.fee * 100,
        );
  const pending = state.offers.filter((o) => o.status === "pending");
  const incoming = pending.filter((o) => o.to === me.id),
    outgoing = pending.filter((o) => o.from === me.id);
  const person = (id) => state.players.find((p) => p.id === id)?.name || id;
  const respond = (id, decision) =>
    run(() => api(`/api/rooms/${state.id}/respond`, { id, decision }, session));
  return (
    <main className="player-main">
      {state.phase === "live" && (
        <div className="player-topline">
          <span className="badge">第 {state.round} 回合 · 交易中</span>
          <Timer state={state} />
        </div>
      )}
      {incoming.length > 0 && state.phase === "live" && (
        <a className="incoming-alert" href="#incoming-offers" role="status">
          <Send size={18} />
          <strong>收到 {incoming.length} 個新報價</strong>
          <span>睇報價 →</span>
        </a>
      )}
      <section className="identity panel">
        <div className="identity-top">
          <span className="eyebrow">YOUR MARKET PASS</span>
          <span className="badge">{roleName(me.role)}</span>
        </div>
        <div className="pass-name">
          <div>
            <h2>{me.name}</h2>
            <span className="muted">同對手交換呢個 ID</span>
          </div>
          <strong className="player-id">{me.id}</strong>
        </div>
        {me.role ? (
          <>
            <div className="private-heading">
              <span>
                <LockKeyhole size={14} /> 只有你睇到
              </span>
              <button
                className="text-button"
                onClick={() => setPrivateVisible(!privateVisible)}
              >
                {privateVisible ? <EyeOff size={16} /> : <Eye size={16} />}{" "}
                {privateVisible ? "遮住底牌" : "睇返底牌"}
              </button>
            </div>
            <div className="private-stats">
              <div>
                <span>
                  {me.role === "buyer" ? "每個蘋果估值" : "每個蘋果成本"}
                </span>
                <strong>{privateVisible ? me.value : "••"}</strong>
              </div>
              <div>
                <span>目前結餘</span>
                <strong>{privateVisible ? money(me.balance) : "••"}</strong>
              </div>
              <div>
                <span>累計賺蝕</span>
                <strong className={me.profit < 0 ? "loss" : ""}>
                  {privateVisible ? signed(me.profit) : "••"}
                </strong>
              </div>
            </div>
            <p className="formula">
              {me.role === "buyer"
                ? "每單賺蝕 = 你嘅估值 − 成交價 − 手續費"
                : "每單賺蝕 = 成交價 − 你嘅成本 − 手續費"}
              <br />
              每方手續費 {state.settings.fee} · 本回合已成交 {me.roundCount}
              {state.settings.tradeLimit
                ? ` / ${state.settings.tradeLimit}`
                : " 單 · 無上限"}
              <br />
              {state.settings.rerollAfterTrade
                ? "每次成交後重新抽底價（可能抽中相同數字）。"
                : "今場底價固定。"}
              成交後雙方所有未完成報價會清空。
            </p>
            {me.count > 0 && state.settings.rerollAfterTrade && (
              <p className="saved" role="status">
                第 {me.count} 單已入帳，底價已重新抽籤。下一單請按目前底價議價。
              </p>
            )}
          </>
        ) : (
          <div className="waiting-message">
            <Shuffle size={28} />
            <h3>你已經喺名單入面。</h3>
            <p>
              等主持人抽籤，先知道你係買方定賣方。
              <br />
              而家有 {state.players.length} 位玩家入場。
            </p>
          </div>
        )}
      </section>
      {state.phase === "ready" && (
        <div className="status-note">
          <Clock size={22} />
          <div>
            <strong>身份已派好，等主持人開市。</strong>
            <p>記住你嘅底價，唔好畀對手睇到。</p>
          </div>
        </div>
      )}
      {state.phase === "live" && (
        <div className="trading-grid">
          <section className="panel offer-panel">
            <span className="eyebrow">MAKE A DEAL</span>
            <h2>傾好價，就出手。</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await api(
                    `/api/rooms/${state.id}/offers`,
                    { to, price: Number(price) },
                    session,
                  );
                  setSent(true);
                  setPrice("");
                  setTimeout(() => setSent(false), 4000);
                });
              }}
            >
              <div className="form-grid">
                <label>
                  選擇交易對手
                  <select
                    value={to}
                    disabled={disabled}
                    onChange={(e) => {
                      setTo(e.target.value);
                      setSent(false);
                    }}
                    required
                  >
                    <option value="">
                      揀一位{me.role === "buyer" ? "賣方" : "買方"}
                    </option>
                    {opponents.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id} · {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  成交價
                  <input
                    type="number"
                    min="0"
                    max="100000"
                    step=".01"
                    placeholder="0"
                    value={price}
                    disabled={disabled}
                    onChange={(e) => {
                      setPrice(e.target.value);
                      setSent(false);
                    }}
                    required
                  />
                </label>
              </div>
              <div className="quote-preview">
                <span>呢單你會{gain !== null && gain < 0 ? "蝕" : "賺"}</span>
                <strong className={gain !== null && gain < 0 ? "loss" : ""}>
                  {gain === null ? "—" : signed(gain)}
                </strong>
              </div>
              {gain !== null && gain < 0 && (
                <p className="loss">呢個報價會令你蝕錢，確認後先送出。</p>
              )}
              <Button
                icon={Send}
                disabled={
                  disabled ||
                  (!!state.settings.tradeLimit &&
                    me.roundCount >= state.settings.tradeLimit)
                }
              >
                送出報價
              </Button>
              {sent && (
                <p className="saved" role="status">
                  報價已送出，等對方確認。
                </p>
              )}
            </form>
          </section>
          <section className="panel inbox" id="incoming-offers">
            <div className="section-heading">
              <h2>
                收到嘅報價 <span>{incoming.length}</span>
              </h2>
            </div>
            {incoming.length ? (
              incoming.map((o) => {
                const g = Math.round(
                  (me.role === "buyer"
                    ? me.value * 100 - o.price
                    : o.price - me.value * 100) -
                    state.settings.fee * 100,
                );
                return (
                  <div className="offer-row" key={o.id}>
                    <div>
                      <strong>
                        {person(o.from)} <small>· {o.from}</small>
                      </strong>
                      <p>
                        成交價 <b>{money(o.price)}</b> · 你嘅賺蝕{" "}
                        <b className={g < 0 ? "loss" : ""}>{signed(g)}</b>
                      </p>
                    </div>
                    <div className="actions">
                      <Button
                        secondary
                        disabled={disabled}
                        onClick={() => respond(o.id, "reject")}
                      >
                        婉拒
                      </Button>
                      <Button
                        disabled={disabled}
                        onClick={() => setAccepting({ ...o, g })}
                      >
                        接受
                      </Button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="empty small">
                <ArrowUpRight size={30} />
                <h3>好買賣，通常由傾偈開始。</h3>
                <p>
                  去搵{me.role === "buyer" ? "賣方" : "買方"}，交換 ID
                  同傾個價。
                  <br />
                  對方送出報價後，呢度會即時收到。
                </p>
              </div>
            )}
          </section>
        </div>
      )}
      {outgoing.length > 0 && (
        <section className="panel sent-offers">
          <h3>等對方回覆</h3>
          {outgoing.map((o) => (
            <div className="sent-row" key={o.id}>
              <span>
                {person(o.to)} · {o.to}
              </span>
              <strong>{money(o.price)}</strong>
              <button
                className="text-button"
                disabled={disabled}
                onClick={() => respond(o.id, "cancel")}
              >
                撤回
              </button>
            </div>
          ))}
        </section>
      )}
      {state.phase === "ended" && (
        <div className="status-note">
          <Check />
          <div>
            <strong>今個回合完成，賺蝕已入帳。</strong>
            <p>
              {state.reveal
                ? "主持人已公布大家嘅成績。"
                : "你嘅成績只會按主持人嘅公開設定展示。"}{" "}
              等主持人決定幾時繼續。
            </p>
          </div>
        </div>
      )}
      {(state.settings.showProfits || state.reveal) && <Roster state={state} />}
      {me.role && <TradeList state={state} />}
      {accepting && (
        <div className="modal-backdrop">
          <section
            className="panel modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="accept-title"
          >
            <span className="eyebrow">CONFIRM YOUR DEAL</span>
            <h2 id="accept-title">確認呢單買賣？</h2>
            <p>
              同 {person(accepting.from)}（{accepting.from}）以{" "}
              <b>{money(accepting.price)}</b> 成交。
            </p>
            <div className="quote-preview">
              <span>你嘅賺蝕（已扣費）</span>
              <strong className={accepting.g < 0 ? "loss" : ""}>
                {signed(accepting.g)}
              </strong>
            </div>
            <p>成交後無法撤銷。</p>
            <div className="actions">
              <Button secondary onClick={() => setAccepting(null)}>
                再諗諗
              </Button>
              <Button
                disabled={disabled}
                onClick={async () => {
                  await respond(accepting.id, "accept");
                  setAccepting(null);
                }}
              >
                確認成交
              </Button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
function TradeList({ state }) {
  return (
    <section className="panel trade-list">
      <div className="section-heading">
        <h2>{state.settings.showTrades ? "市場成交紀錄" : "我嘅成交紀錄"}</h2>
        <LockKeyhole size={17} />
      </div>
      {!state.trades.length ? (
        <p className="muted">未有成交。成功交易後，紀錄會即時出現。</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>回合</th>
                <th>買方 → 賣方</th>
                <th>成交價</th>
                {state.me && <th>我嘅賺蝕</th>}
              </tr>
            </thead>
            <tbody>
              {[...state.trades].reverse().map((t) => (
                <tr key={t.id}>
                  <td>{t.round}</td>
                  <td>
                    {t.buyer} → {t.seller}
                  </td>
                  <td>{money(t.price)}</td>
                  {state.me && (
                    <td className={t.myProfit < 0 ? "loss" : ""}>
                      {t.myProfit === null ? "—" : signed(t.myProfit)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <small className="fineprint">
        顯示最近 100 筆可見成交；累計分數涵蓋全場。
      </small>
    </section>
  );
}
createRoot(document.getElementById("root")).render(<App />);
