import { test } from "node:test";
import assert from "node:assert/strict";
import { io } from "socket.io-client";
import { createApp } from "../server/index.js";
test("HTTP and WebSocket: isolated rooms, live state, concurrent accepts settle once", async () => {
  const app = createApp();
  await new Promise((r) => app.http.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.http.address().port}`;
  const post = async (path, data, auth) => {
    const r = await fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(auth ? { Authorization: `Bearer ${auth.token}` } : {}),
      },
      body: JSON.stringify(data),
    });
    return { ok: r.ok, data: await r.json() };
  };
  let socket;
  try {
    const denied = await post("/api/rooms", {
      username: "apple",
      password: "wrong",
    });
    assert.equal(denied.ok, false);
    assert.match(denied.data.error, /密碼/);
    const anonymous = await post("/api/rooms", {});
    assert.equal(anonymous.ok, false);
    const a = (
        await post("/api/rooms", { username: "apple", password: "marketadmin" })
      ).data,
      prefix = `/api/rooms/${a.room}`;
    const p1 = (await post(prefix + "/join", { name: "甲" })).data,
      p2 = (await post(prefix + "/join", { name: "乙" })).data;
    socket = io(base, { auth: p1, transports: ["websocket"] });
    const states = [];
    socket.on("state", (s) => states.push(s));
    await new Promise((resolve, reject) => {
      socket.on("connect", resolve);
      socket.on("connect_error", reject);
    });
    await post(prefix + "/admin", { action: "draw" }, a);
    await post(prefix + "/admin", { action: "start" }, a);
    const r = app.market.room(a.room),
      seller = r.players.find((p) => p.role === "seller"),
      buyer = r.players.find((p) => p.role === "buyer");
    const offer = (
      await post(
        prefix + "/offers",
        { to: buyer.id, price: 25 },
        { token: seller.token },
      )
    ).data;
    const results = await Promise.all(
      [1, 2].map(() =>
        post(
          prefix + "/respond",
          { id: offer.id, decision: "accept" },
          { token: buyer.token },
        ),
      ),
    );
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(r.trades.length, 1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(states.some((s) => s.phase === "live"));
    assert.ok(states.some((s) => s.tradeCount === 1));
    assert.ok(
      states.every((s) =>
        s.players.every((p) => !("token" in p) && !("value" in p)),
      ),
    );
    const stranger = (
      await post("/api/rooms", { username: "apple", password: "marketadmin" })
    ).data;
    const bad = await fetch(base + prefix, {
      headers: { Authorization: `Bearer ${stranger.token}` },
    });
    assert.equal(bad.status, 400);
  } finally {
    socket?.disconnect();
    app.close();
  }
});
