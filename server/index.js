import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { fileURLToPath } from "node:url";
import { createHash, timingSafeEqual } from "node:crypto";
import { Market } from "./game.js";

export function createApp() {
  const app = express(),
    http = createServer(app),
    market = new Market();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "8kb" }));
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Frame-Options", "DENY");
    if (req.path.startsWith("/api")) res.setHeader("Cache-Control", "no-store");
    next();
  });
  const rate = new Map();
  app.use("/api", (req, res, next) => {
    const key = req.ip,
      now = Date.now();
    let b = rate.get(key);
    if (!b || now - b.at > 60000) {
      b = { at: now, n: 0 };
      rate.set(key, b);
    }
    if (++b.n > 1000)
      return res.status(429).json({ error: "操作太頻密，請稍後再試" });
    next();
  });
  const io = new Server(http, { maxHttpBufferSize: 8192 });
  const creds = (req) => [
    req.params.room,
    req.headers.authorization?.replace(/^Bearer /, ""),
  ];
  function publish(id) {
    for (const s of io.sockets.sockets.values())
      if (s.data.room === id) {
        try {
          s.emit("state", market.view(id, s.data.token));
        } catch {
          s.disconnect(true);
        }
      }
  }
  const wrap = (fn) => (req, res) => {
    try {
      const result = fn(req);
      res.json(result ?? { ok: true });
      if (req.params.room) publish(req.params.room);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  };
  app.get("/health", (_, res) => res.json({ ok: true }));
  const hash = (value) =>
    createHash("sha256")
      .update(typeof value === "string" ? value : "")
      .digest();
  const same = (a, b) => timingSafeEqual(hash(a), hash(b));
  app.post(
    "/api/rooms",
    wrap((req) => {
      if (
        !same(req.body.username, process.env.ADMIN_USERNAME || "apple") ||
        !same(req.body.password, process.env.ADMIN_PASSWORD || "marketadmin")
      )
        throw Error("主持人帳號或密碼不正確");
      return market.create(req.body.settings);
    }),
  );
  app.post(
    "/api/rooms/:room/join",
    wrap((req) => market.join(req.params.room, req.body.name)),
  );
  app.get(
    "/api/rooms/:room",
    wrap((req) => market.view(...creds(req))),
  );
  app.post(
    "/api/rooms/:room/admin",
    wrap((req) =>
      market.adminAction(...creds(req), req.body.action, req.body.data),
    ),
  );
  app.post(
    "/api/rooms/:room/offers",
    wrap((req) => ({
      id: market.offer(...creds(req), req.body.to, req.body.price),
    })),
  );
  app.post(
    "/api/rooms/:room/respond",
    wrap((req) =>
      market.respond(...creds(req), req.body.id, req.body.decision),
    ),
  );
  io.use((s, next) => {
    try {
      const { room, token } = s.handshake.auth;
      market.auth(room, token);
      s.data = { room, token };
      next();
    } catch (e) {
      e.data = { code: "SESSION_EXPIRED" };
      next(e);
    }
  });
  io.on("connection", (s) =>
    s.emit("state", market.view(s.data.room, s.data.token)),
  );
  const timer = setInterval(() => {
    for (const r of market.rooms.values()) {
      if (market.expire(r)) publish(r.id);
      if (Date.now() - r.createdAt > 24 * 3600000 && r.phase !== "live") {
        market.rooms.delete(r.id);
        for (const s of io.sockets.sockets.values()) {
          if (s.data.room !== r.id) continue;
          s.emit("session_expired", "房間已過期，請重新入場");
          s.disconnect(true);
        }
      }
    }
    for (const [key, b] of rate)
      if (Date.now() - b.at > 60000) rate.delete(key);
  }, 500);
  timer.unref();
  app.use(express.static(fileURLToPath(new URL("../dist", import.meta.url))));
  app.get("/{*path}", (_, res) =>
    res.sendFile(fileURLToPath(new URL("../dist/index.html", import.meta.url))),
  );
  return {
    http,
    io,
    market,
    close: () => {
      clearInterval(timer);
      io.close();
      http.close();
    },
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { http } = createApp();
  http.listen(Number(process.env.PORT) || 3000, "0.0.0.0", () =>
    console.log("Apple Market ready"),
  );
}
