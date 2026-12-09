import { test } from "node:test";
import assert from "node:assert/strict";
import { io } from "socket.io-client";
import { createApp } from "../server/index.js";
test("60 live clients receive all 30 concurrent trades without leaking other values", async () => {
  const app = createApp();
  await new Promise((r) => app.http.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.http.address().port}`,
    a = app.market.create(),
    clients = [],
    latest = new Map();
  try {
    for (let i = 0; i < 60; i++) {
      const auth = app.market.join(a.room, `Crowd ${i}`),
        s = io(base, { auth, transports: ["websocket"] });
      clients.push(s);
      s.on("state", (v) => latest.set(v.me.id, v));
      await new Promise((resolve, reject) => {
        s.on("connect", resolve);
        s.on("connect_error", reject);
      });
    }
    app.market.adminAction(a.room, a.token, "draw");
    app.market.adminAction(a.room, a.token, "start");
    const r = app.market.room(a.room),
      buyers = r.players.filter((p) => p.role === "buyer"),
      sellers = r.players.filter((p) => p.role === "seller");
    await Promise.all(
      buyers.map(async (b, i) => {
        const s = sellers[i],
          id = app.market.offer(a.room, s.token, b.id, 25);
        const res = await fetch(`${base}/api/rooms/${a.room}/respond`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${b.token}`,
          },
          body: JSON.stringify({ id, decision: "accept" }),
        });
        assert.equal(res.status, 200);
      }),
    );
    const deadline = Date.now() + 5000;
    while (
      [...latest.values()].some((v) => v.tradeCount !== 30) &&
      Date.now() < deadline
    )
      await new Promise((r) => setTimeout(r, 20));
    assert.equal(r.trades.length, 30);
    assert.equal(latest.size, 60);
    for (const v of latest.values()) {
      assert.equal(v.tradeCount, 30);
      assert.equal(v.trades.length, 1);
      assert.equal(v.me.count, 1);
      assert.ok(
        v.players.every(
          (p) => !("value" in p) && !("profit" in p) && !("token" in p),
        ),
      );
    }
  } finally {
    for (const s of clients) s.disconnect();
    app.close();
  }
});
