import { test } from "node:test";
import assert from "node:assert/strict";
import { Market, settings } from "../server/game.js";
function setup(s = {}, n = 4) {
  const m = new Market(),
    a = m.create(s),
    users = Array.from({ length: n }, (_, i) => m.join(a.room, `Player ${i}`));
  m.adminAction(a.room, a.token, "draw");
  const r = m.room(a.room);
  m.adminAction(a.room, a.token, "start");
  return {
    m,
    a,
    r,
    users,
    b: r.players.find((p) => p.role === "buyer"),
    s: r.players.find((p) => p.role === "seller"),
  };
}
test("balanced draws, hidden roles before draw, stratified values, no duplicate IDs", () => {
  for (const n of [2, 3, 11, 100, 199]) {
    const m = new Market(),
      a = m.create();
    for (let i = 0; i < n; i++) m.join(a.room, `P${i}`);
    assert.ok(m.view(a.room, a.token).players.every((p) => p.role === null));
    m.adminAction(a.room, a.token, "draw");
    const r = m.room(a.room),
      b = r.players.filter((p) => p.role === "buyer"),
      s = r.players.filter((p) => p.role === "seller");
    assert.ok(Math.abs(b.length - s.length) <= 1);
    assert.equal(new Set(r.players.map((p) => p.id)).size, n);
    assert.ok(r.players.every((p) => /^\d{3}$/.test(p.id)));
    assert.ok(b.every((p) => p.value >= 20 && p.value <= 40));
    assert.ok(s.every((p) => p.value >= 10 && p.value <= 30));
    if (n > 50) {
      assert.equal(Math.min(...b.map((p) => p.value)), 20);
      assert.equal(Math.max(...b.map((p) => p.value)), 40);
    }
  }
});
test("settlement fees, integer cents, unlimited repeat trades, duplicate accept blocked", () => {
  const { m, a, r, b, s } = setup({
    buyerMin: 30,
    buyerMax: 30,
    sellerMin: 10,
    sellerMax: 10,
    fee: 1.25,
  });
  const id = m.offer(a.room, s.token, b.id, 20.5);
  m.respond(a.room, b.token, id, "accept");
  assert.equal(b.profit, 825);
  assert.equal(s.profit, 925);
  assert.equal(b.balance, 10825);
  assert.equal(r.trades.length, 1);
  assert.throws(() => m.respond(a.room, b.token, id, "accept"));
  for (let i = 0; i < 12; i++) {
    const next = m.offer(a.room, b.token, s.id, 20);
    m.respond(a.room, s.token, next, "accept");
  }
  assert.equal(r.trades.length, 13);
});
test("private payloads: outsiders and host never receive private values or hidden trades/profits", () => {
  const { m, a, r, b, s } = setup();
  const id = m.offer(a.room, s.token, b.id, 25);
  m.respond(a.room, b.token, id, "accept");
  const host = m.view(a.room, a.token);
  assert.equal(host.trades.length, 0);
  assert.ok(
    host.players.every(
      (p) =>
        !("value" in p) &&
        !("balance" in p) &&
        !("profit" in p) &&
        !("token" in p),
    ),
  );
  const other = r.players.find((p) => p !== b && p !== s);
  assert.equal(m.view(a.room, other.token).trades.length, 0);
  const mine = m.view(a.room, b.token);
  assert.equal(mine.me.value, b.value);
  assert.equal(mine.trades.length, 1);
  assert.ok(!("sellerProfit" in mine.trades[0]));
  assert.equal(mine.trades[0].myProfit, b.profit);
  m.adminAction(a.room, a.token, "end");
  m.adminAction(a.room, a.token, "reveal", { reveal: true });
  const revealed = m.view(a.room, other.token);
  assert.ok(revealed.players.every((p) => "profit" in p && !("value" in p)));
  assert.equal(revealed.trades.length, 0);
  m.adminAction(a.room, a.token, "reveal", { reveal: false });
  assert.ok(m.view(a.room, a.token).players.every((p) => !("profit" in p)));
});
test("reject forged identities, wrong roles, unauthorised acceptance and bad prices", () => {
  const { m, a, r, b, s } = setup();
  assert.throws(() => m.view(a.room, b.id));
  assert.throws(() => m.adminAction(a.room, b.token, "end"));
  assert.throws(() => m.offer(a.room, b.token, b.id, 20));
  assert.throws(() => m.offer(a.room, b.token, "???", 20));
  for (const p of [NaN, Infinity, -1, 1.001, "20"])
    assert.throws(() => m.offer(a.room, s.token, b.id, p));
  const id = m.offer(a.room, s.token, b.id, 20);
  assert.throws(() => m.respond(a.room, s.token, id, "accept"));
  const other = r.players.find((p) => p !== b && p !== s);
  assert.throws(() => m.respond(a.room, other.token, id, "accept"));
  m.respond(a.room, s.token, id, "cancel");
  assert.throws(() => m.respond(a.room, b.token, id, "accept"));
});
test("negative balances opt-in and losing trades allowed within funds", () => {
  const { m, a, b, s } = setup({
    buyerMin: 20,
    buyerMax: 20,
    sellerMin: 10,
    sellerMax: 10,
    initialBalance: 5,
  });
  assert.throws(() => m.offer(a.room, s.token, b.id, 26));
  const id = m.offer(a.room, s.token, b.id, 24);
  m.respond(a.room, b.token, id, "accept");
  assert.equal(b.balance, 100);
  const x = setup({
    buyerMin: 20,
    buyerMax: 20,
    initialBalance: 5,
    allowNegative: true,
  });
  const o = x.m.offer(x.a.room, x.s.token, x.b.id, 30);
  x.m.respond(x.a.room, x.b.token, o, "accept");
  assert.equal(x.b.balance, -500);
});
test("cap checked again on acceptance; continuation retains money and resets round quota", () => {
  const { m, a, r, b, s } = setup({ tradeLimit: 1 });
  const id = m.offer(a.room, s.token, b.id, 25),
    id2 = m.offer(a.room, s.token, b.id, 25);
  m.respond(a.room, b.token, id, "accept");
  assert.throws(() => m.respond(a.room, b.token, id2, "accept"));
  const balance = b.balance,
    value = b.value;
  m.adminAction(a.room, a.token, "end");
  m.adminAction(a.room, a.token, "reveal", { reveal: true });
  m.adminAction(a.room, a.token, "continue");
  assert.equal(r.round, 2);
  assert.equal(r.reveal, false);
  assert.equal(b.balance, balance);
  assert.equal(b.value, value);
  assert.equal(b.roundCount, 0);
  const next = m.offer(a.room, b.token, s.id, 25);
  m.respond(a.room, s.token, next, "accept");
  assert.equal(b.count, 2);
});
test("deadline enforced without waiting for interval; pending offers expire", () => {
  const { m, a, r, b, s } = setup();
  const id = m.offer(a.room, s.token, b.id, 25);
  r.endsAt = Date.now() - 1;
  assert.throws(() => m.respond(a.room, b.token, id, "accept"));
  assert.equal(r.phase, "ended");
  assert.equal(r.offers[0].status, "expired");
  assert.equal(r.trades.length, 0);
});
test("invalid settings, late joins, duplicate names, redraw and midgame edits fail", () => {
  assert.throws(() => settings({ buyerMin: 50, buyerMax: 20 }));
  assert.throws(() => settings({ allowNegative: "true" }));
  assert.throws(() => settings({ minutes: 0 }));
  const { m, a } = setup();
  assert.throws(() => m.join(a.room, "Late"));
  assert.throws(() => m.adminAction(a.room, a.token, "draw"));
  assert.throws(() => m.adminAction(a.room, a.token, "settings", {}));
  const x = new Market(),
    c = x.create();
  x.join(c.room, "Ray");
  assert.throws(() => x.join(c.room, "ray"));
});
test("public trades do not accidentally expose profits or secret values", () => {
  const { m, a, b, s } = setup({ showTrades: true });
  const id = m.offer(a.room, b.token, s.id, 20);
  m.respond(a.room, s.token, id, "accept");
  const v = m.view(a.room, a.token);
  assert.equal(v.trades.length, 1);
  assert.ok(!("buyerProfit" in v.trades[0]));
  assert.ok(v.players.every((p) => !("value" in p)));
});
test("cent fees accept normal decimal floating representations", () => {
  assert.equal(settings({ fee: 0.29 }).fee, 0.29);
  assert.throws(() => settings({ fee: 0.291 }));
});

for (const rerollAfterTrade of [true, false]) {
  test(`six players: clear every incoming/outgoing offer for both parties (reroll=${rerollAfterTrade})`, () => {
    const { m, a, r } = setup({ rerollAfterTrade }, 6);
    const [b1, b2, b3] = r.players.filter((p) => p.role === "buyer");
    const [s1, s2, s3] = r.players.filter((p) => p.role === "seller");
    const offer = (from, to) => m.offer(a.room, from.token, to.id, 25);
    const accepted = offer(s1, b1);
    const stale = [
      offer(b1, s1),
      offer(b1, s2),
      offer(s3, b1),
      offer(s1, b2),
      offer(b3, s1),
    ];
    const unrelated = offer(s2, b2);
    const before = r.players.map((p) => ({
      id: p.id,
      value: p.value,
      balance: p.balance,
    }));
    m.respond(a.room, b1.token, accepted, "accept");
    assert.equal(
      r.trades[0].buyerProfit,
      (before.find((p) => p.id === b1.id).value - 25) * 100,
    );
    assert.equal(
      r.trades[0].sellerProfit,
      (25 - before.find((p) => p.id === s1.id).value) * 100,
    );
    assert.ok(
      stale.every(
        (id) => r.offers.find((o) => o.id === id).status === "expired",
      ),
    );
    assert.equal(r.offers.find((o) => o.id === unrelated).status, "pending");
    for (const p of [b1, s1])
      assert.equal(
        m.view(a.room, p.token).offers.filter((o) => o.status === "pending")
          .length,
        0,
      );
    for (const p of [b2, b3, s2, s3])
      assert.equal(p.value, before.find((q) => q.id === p.id).value);
    assert.ok(b1.value >= 20 && b1.value <= 40);
    assert.ok(s1.value >= 10 && s1.value <= 30);
    if (!rerollAfterTrade) {
      assert.equal(b1.value, before.find((p) => p.id === b1.id).value);
      assert.equal(s1.value, before.find((p) => p.id === s1.id).value);
    }
    assert.throws(() => m.respond(a.room, s2.token, stale[1], "accept"));
    m.respond(a.room, b2.token, unrelated, "accept");
    assert.equal(r.trades.length, 2);
  });
}
test("redraw uses the configured range after settlement, including repeated values", () => {
  const { m, a, r, b, s } = setup({
    buyerMin: 30,
    buyerMax: 30,
    sellerMin: 10,
    sellerMax: 10,
  });
  // Give the participants old values outside the singleton next-draw range.
  b.value = 40;
  s.value = 5;
  const id = m.offer(a.room, s.token, b.id, 20);
  m.respond(a.room, b.token, id, "accept");
  assert.equal(b.profit, 2000);
  assert.equal(s.profit, 1500);
  assert.equal(b.value, 30);
  assert.equal(s.value, 10);
  const next = m.offer(a.room, s.token, b.id, 20);
  m.respond(a.room, b.token, next, "accept");
  assert.equal(b.value, 30);
  assert.equal(s.value, 10);
  assert.equal(r.trades[0].buyerProfit, 2000);
  assert.equal(r.trades[1].buyerProfit, 1000);
});
