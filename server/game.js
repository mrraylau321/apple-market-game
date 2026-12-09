import { randomInt, randomBytes } from "node:crypto";

export const defaults = {
  buyerMin: 20,
  buyerMax: 40,
  sellerMin: 10,
  sellerMax: 30,
  minutes: 5,
  tradeLimit: 0,
  initialBalance: 100,
  allowNegative: false,
  fee: 0,
  showTrades: false,
  showProfits: false,
  rerollAfterTrade: true,
};
const fail = (message) => {
  throw new Error(message);
};
const token = () => randomBytes(24).toString("hex");
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const code = (n) =>
  Array.from({ length: n }, () => alphabet[randomInt(alphabet.length)]).join(
    "",
  );
export function settings(input = {}) {
  const s = { ...defaults };
  for (const key of Object.keys(s)) {
    if (input[key] === undefined) continue;
    if (typeof s[key] === "boolean") {
      if (typeof input[key] !== "boolean") fail("設定格式不正確");
      s[key] = input[key];
    } else {
      if (typeof input[key] !== "number" || !Number.isFinite(input[key]))
        fail("請輸入有效數字");
      s[key] = input[key];
    }
  }
  for (const key of [
    "buyerMin",
    "buyerMax",
    "sellerMin",
    "sellerMax",
    "tradeLimit",
    "initialBalance",
  ])
    if (!Number.isInteger(s[key]) || s[key] < 0 || s[key] > 100000)
      fail("底價、資金及交易上限須為 0–100000 整數");
  if (s.buyerMin > s.buyerMax || s.sellerMin > s.sellerMax)
    fail("最低值不能高於最高值");
  if (s.minutes < 0.25 || s.minutes > 120) fail("回合時間須為 0.25–120 分鐘");
  if (
    s.fee < 0 ||
    s.fee > 10000 ||
    Math.abs(Math.round(s.fee * 100) - s.fee * 100) > 1e-6
  )
    fail("手續費須為 0–10000，最多兩位小數");
  return s;
}
const cents = (n) => Math.round(n * 100);
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// Stratified random sampling: even coverage of each side's price range,
// then a cryptographic shuffle assigns those values independently of names.
function prices(n, min, max) {
  return shuffle(
    Array.from({ length: n }, (_, i) =>
      Math.min(
        max,
        min +
          Math.floor(
            ((i + randomInt(1000000) / 1000000) * (max - min + 1)) / n,
          ),
      ),
    ),
  );
}
export class Market {
  constructor() {
    this.rooms = new Map();
  }
  create(input = {}) {
    if (this.rooms.size >= 200) fail("場次已滿，請稍後再試");
    let id;
    do {
      id = code(4);
    } while (this.rooms.has(id));
    const r = {
      id,
      adminToken: token(),
      settings: settings(input),
      phase: "lobby",
      round: 0,
      players: [],
      offers: [],
      trades: [],
      endsAt: null,
      reveal: false,
      createdAt: Date.now(),
    };
    this.rooms.set(id, r);
    return { room: id, token: r.adminToken, kind: "admin" };
  }
  room(id) {
    return (
      this.rooms.get(String(id).toUpperCase()) ||
      fail("搵唔到呢個房間，可能已結束或伺服器已重新啟動")
    );
  }
  join(id, name) {
    const r = this.room(id);
    if (r.phase !== "lobby") fail("已停止入場，請聯絡主持人");
    if (typeof name !== "string" || !name.trim() || name.trim().length > 24)
      fail("請輸入 1–24 字嘅名字");
    if (r.players.length >= 200) fail("房間人數已滿");
    if (
      r.players.some((p) => p.name.toLowerCase() === name.trim().toLowerCase())
    )
      fail("呢個名已有人用，加個花名再試");
    let idp;
    do {
      idp = String(randomInt(100, 1000));
    } while (r.players.some((p) => p.id === idp));
    const p = {
      id: idp,
      name: name.trim(),
      token: token(),
      role: null,
      value: null,
      profit: 0,
      balance: cents(r.settings.initialBalance),
      count: 0,
      roundCount: 0,
    };
    r.players.push(p);
    return { room: r.id, token: p.token, kind: "player" };
  }
  auth(id, t) {
    const r = this.room(id);
    if (t === r.adminToken) return { r, admin: true };
    const p = r.players.find((p) => p.token === t);
    if (!p) fail("登入已失效，請重新入場");
    return { r, p, admin: false };
  }
  expire(r, now = Date.now()) {
    if (r.phase === "live" && now >= r.endsAt) {
      r.phase = "ended";
      r.endsAt = null;
      this.closeOffers(r);
      return true;
    }
    return false;
  }
  closeOffers(r) {
    for (const o of r.offers) if (o.status === "pending") o.status = "expired";
  }
  adminAction(id, t, action, input = {}) {
    const { r, admin } = this.auth(id, t);
    if (!admin) fail("只有主持人可以操作");
    this.expire(r);
    if (action === "settings") {
      if (r.phase !== "lobby") fail("抽籤前先可以修改設定");
      r.settings = settings(input);
      for (const p of r.players) p.balance = cents(r.settings.initialBalance);
    } else if (action === "draw") {
      if (r.phase !== "lobby" || r.players.length < 2)
        fail("至少兩位玩家入場先可以抽籤");
      const shuffled = shuffle([...r.players]);
      const buyers =
        Math.floor(r.players.length / 2) +
        (r.players.length % 2 ? randomInt(2) : 0);
      const b = prices(buyers, r.settings.buyerMin, r.settings.buyerMax),
        s = prices(
          shuffled.length - buyers,
          r.settings.sellerMin,
          r.settings.sellerMax,
        );
      shuffled.forEach((p, i) => {
        p.role = i < buyers ? "buyer" : "seller";
        p.value = i < buyers ? b.pop() : s.pop();
      });
      r.phase = "ready";
    } else if (action === "start" || action === "continue") {
      if (
        (action === "start" && r.phase !== "ready") ||
        (action === "continue" && r.phase !== "ended")
      )
        fail("目前未能開始回合");
      r.phase = "live";
      r.round++;
      r.reveal = false;
      r.endsAt = Date.now() + r.settings.minutes * 60000;
      for (const p of r.players) p.roundCount = 0;
    } else if (action === "end") {
      if (r.phase !== "live") fail("交易未開始");
      r.phase = "ended";
      r.endsAt = null;
      this.closeOffers(r);
    } else if (action === "reveal") {
      if (r.phase !== "ended") fail("回合結束後先可以公布成績");
      r.reveal = !!input.reveal;
    } else fail("未知操作");
  }
  offer(id, t, toId, price) {
    const { r, p, admin } = this.auth(id, t);
    this.expire(r);
    if (admin || r.phase !== "live") fail("目前唔係交易時間");
    if (
      typeof price !== "number" ||
      !Number.isFinite(price) ||
      price < 0 ||
      price > 100000 ||
      Math.abs(price * 100 - Math.round(price * 100)) > 1e-6
    )
      fail("價格須為 0–100000，最多兩位小數");
    const to = r.players.find(
      (q) => q.id === String(toId).trim().toUpperCase(),
    );
    if (!to) fail("搵唔到呢位玩家，請核對 ID");
    if (to.role === p.role) fail("要搵另一方嘅玩家交易");
    if (
      r.offers.filter((o) => o.from === p.id && o.status === "pending")
        .length >= 10
    )
      fail("最多同時有 10 個待回覆報價");
    this.check(r, p, to, cents(price));
    const o = {
      id: token().slice(0, 16),
      from: p.id,
      to: to.id,
      price: cents(price),
      status: "pending",
      round: r.round,
      createdAt: Date.now(),
    };
    r.offers.push(o);
    return o.id;
  }
  check(r, a, b, price) {
    const buyer = a.role === "buyer" ? a : b,
      seller = a.role === "seller" ? a : b;
    const fee = cents(r.settings.fee),
      bp = cents(buyer.value) - price - fee,
      sp = price - cents(seller.value) - fee;
    for (const p of [a, b])
      if (r.settings.tradeLimit && p.roundCount >= r.settings.tradeLimit)
        fail("其中一方已達本回合成交上限");
    if (
      !r.settings.allowNegative &&
      (buyer.balance + bp < 0 || seller.balance + sp < 0)
    )
      fail("呢個價格令其中一方結餘低於 0，未能成交");
    return { buyer, seller, bp, sp };
  }
  respond(id, t, offerId, decision) {
    const { r, p, admin } = this.auth(id, t);
    this.expire(r);
    if (admin || r.phase !== "live") fail("目前唔係交易時間");
    const o = r.offers.find((o) => o.id === offerId);
    if (!o || o.status !== "pending") fail("報價已處理或已過期");
    if (decision === "cancel") {
      if (o.from !== p.id) fail("只可以撤回自己嘅報價");
      o.status = "cancelled";
      return;
    }
    if (o.to !== p.id) fail("只可以回覆發畀你嘅報價");
    if (decision === "reject") {
      o.status = "rejected";
      return;
    }
    if (decision !== "accept") fail("未知操作");
    const from = r.players.find((q) => q.id === o.from);
    const { buyer, seller, bp, sp } = this.check(r, from, p, o.price);
    // Synchronous validation + commit means concurrent accepts cannot double settle.
    o.status = "accepted";
    for (const [q, gain] of [
      [buyer, bp],
      [seller, sp],
    ]) {
      q.profit += gain;
      q.balance += gain;
      q.count++;
      q.roundCount++;
    }
    r.trades.push({
      id: o.id,
      buyer: buyer.id,
      seller: seller.id,
      price: o.price,
      buyerProfit: bp,
      sellerProfit: sp,
      fee: cents(r.settings.fee),
      round: r.round,
      at: Date.now(),
    });
    if (r.settings.rerollAfterTrade) {
      // Settle with the old private values, then independently draw the next
      // values. A fresh random draw can legitimately repeat the same number.
      buyer.value = randomInt(r.settings.buyerMin, r.settings.buyerMax + 1);
      seller.value = randomInt(r.settings.sellerMin, r.settings.sellerMax + 1);
    }
    // Every settlement invalidates BOTH participants' incoming AND outgoing
    // pending offers, including offers with third parties. This is unconditional,
    // even when hosts turn off value redraw. Unrelated offers remain valid.
    for (const pending of r.offers) {
      if (
        pending.status === "pending" &&
        [buyer, seller].some(
          (q) => pending.from === q.id || pending.to === q.id,
        )
      ) {
        pending.status = "expired";
      }
    }
  }
  view(id, t) {
    const { r, p, admin } = this.auth(id, t);
    this.expire(r);
    const publicProfits = r.settings.showProfits || r.reveal;
    const roster = r.players.map((q) => ({
      id: q.id,
      name: q.name,
      role: q.role,
      ...(publicProfits
        ? { profit: q.profit, balance: q.balance, count: q.count }
        : {}),
    }));
    const trades = r.trades
      .filter(
        (d) =>
          r.settings.showTrades ||
          (p && (d.buyer === p.id || d.seller === p.id)),
      )
      .slice(-100)
      .map((d) => {
        const out = {
          id: d.id,
          buyer: d.buyer,
          seller: d.seller,
          price: d.price,
          round: d.round,
          at: d.at,
          fee: d.fee,
        };
        if (publicProfits) {
          out.buyerProfit = d.buyerProfit;
          out.sellerProfit = d.sellerProfit;
        }
        if (p)
          out.myProfit =
            d.buyer === p.id
              ? d.buyerProfit
              : d.seller === p.id
                ? d.sellerProfit
                : null;
        return out;
      });
    const me = p
      ? {
          id: p.id,
          name: p.name,
          role: p.role,
          value: p.value,
          profit: p.profit,
          balance: p.balance,
          count: p.count,
          roundCount: p.roundCount,
        }
      : null;
    return {
      id: r.id,
      phase: r.phase,
      round: r.round,
      endsAt: r.endsAt,
      serverTime: Date.now(),
      settings: r.settings,
      reveal: r.reveal,
      players: roster,
      me,
      trades,
      tradeCount: r.trades.length,
      offers: p
        ? r.offers.filter((o) => o.from === p.id || o.to === p.id).slice(-100)
        : [],
      admin,
    };
  }
}
