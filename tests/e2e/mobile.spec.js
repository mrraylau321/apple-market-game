import { test as base, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { createApp } from "../../server/index.js";

const require = createRequire(import.meta.url);
const test = base.extend({
  game: async ({}, use) => {
    const app = createApp();
    await new Promise((resolve) => app.http.listen(0, "127.0.0.1", resolve));
    try {
      await use({
        ...app,
        origin: `http://127.0.0.1:${app.http.address().port}`,
      });
    } finally {
      app.close();
    }
  },
});

test.beforeEach(async ({ context }) => {
  await context.route("https://fonts.googleapis.com/**", (route) =>
    route.abort(),
  );
});

async function connected(page, room, role) {
  await expect(page.locator(".connection")).toHaveText(`已連線 · ${role}`);
  await expect(page.locator(".room-code strong")).toHaveText(room);
}

async function login(page, origin) {
  await page.goto(origin);
  await page.getByRole("link", { name: "建立新場次" }).tap();
  await expect(page).toHaveURL(origin + "/host");
  await page
    .getByLabel("主持人帳號")
    .fill(process.env.ADMIN_USERNAME || "apple");
  await page
    .getByLabel("主持人密碼")
    .fill(process.env.ADMIN_PASSWORD || "marketadmin");
  await page.getByRole("button", { name: "登入並建立場次" }).tap();
  await expect(page).toHaveURL(/\/host\/[A-Z2-9]{4}$/);
  const room = page.url().split("/").pop();
  await connected(page, room, "主持人");
  return room;
}

async function join(page, origin, room) {
  await page.getByLabel("你嘅名字").fill("阿晴");
  await page.getByRole("button", { name: "加入市場" }).tap();
  await expect(page).toHaveURL(`${origin}/join/${room}`);
  await connected(page, room, "玩家");
  await expect(page.locator(".pass-name h2")).toHaveText("阿晴");
  return page.locator(".player-id").innerText();
}

test("host back exits the lobby, forward and reload resume the same room", async ({
  page,
  game,
}) => {
  const room = await login(page, game.origin);
  await page.getByRole("button", { name: "遊戲設定" }).tap();
  await page.goBack();
  await expect(page).toHaveURL(game.origin + "/host");
  await expect(page.getByLabel("主持人密碼")).toHaveValue("");
  await expect(page.locator(".room-heading")).toHaveCount(0);
  await expect.poll(() => game.io.sockets.sockets.size).toBe(0);
  await page.goForward();
  await connected(page, room, "主持人");
  await expect(page.locator(".join-url")).toBeVisible();
  await page.reload();
  await connected(page, room, "主持人");
  await page.goBack();
  await expect(page.getByLabel("主持人密碼")).toHaveValue("");
  await page.goForward();
  await connected(page, room, "主持人");
  expect(game.market.rooms.size).toBe(1);
});

test("manual entry back clears the player UI, forward restores identity", async ({
  page,
  game,
}) => {
  const { room } = game.market.create();
  await page.goto(game.origin);
  await page.getByLabel("房間代碼").fill(room);
  const id = await join(page, game.origin, room);
  await page.goBack();
  await expect(page).toHaveURL(game.origin + "/");
  await expect(page.getByLabel("房間代碼")).toHaveValue("");
  await expect(page.locator(".player-main")).toHaveCount(0);
  await page.goForward();
  await connected(page, room, "玩家");
  await expect(page.locator(".player-id")).toHaveText(id);
  expect(game.market.room(room).players).toHaveLength(1);
});

test("scan the real QR, join once and return without a duplicate history entry", async ({
  page,
  game,
  context,
}) => {
  const room = await login(page, game.origin);
  await page.addScriptTag({ path: require.resolve("jsqr") });
  const url = await page
    .getByRole("img", { name: `掃描加入房間 ${room}` })
    .evaluate(async (img) => {
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const { data, width, height } = ctx.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      );
      return window.jsQR(data, width, height).data;
    });
  expect(url).toBe(`${game.origin}/join/${room}`);
  await expect(page.locator(".join-url")).toHaveAttribute("href", url);
  const player = await context.newPage();
  await player.goto(game.origin);
  await player.goto(url);
  await expect(player.getByLabel("房間代碼")).toHaveValue(room);
  const id = await join(player, game.origin, room);
  await expect(page.locator(".person-name strong")).toHaveText("阿晴");
  await player.goBack();
  await expect(player).toHaveURL(game.origin + "/");
  await player.goForward();
  await connected(player, room, "玩家");
  await player.reload();
  await expect(player.locator(".player-id")).toHaveText(id);
  await page.reload();
  await connected(page, room, "主持人");
  expect(game.market.room(room).players).toHaveLength(1);
});

test("a dropped transport reconnects and receives changes made offline", async ({
  page,
  game,
}) => {
  const room = await login(page, game.origin);
  const [socket] = game.io.sockets.sockets.values();
  socket.conn.close();
  await expect(page.locator(".connection")).toHaveText("正在連線…");
  game.market.join(room, "阿晴");
  await connected(page, room, "主持人");
  await expect(page.locator(".person-name strong")).toHaveText("阿晴");
  expect(game.io.sockets.sockets.has(socket.id)).toBe(false);
});

test("a deleted room on reload returns to login and clears only that session", async ({
  page,
  game,
}) => {
  const room = await login(page, game.origin);
  const other = game.market.create();
  await page.evaluate(
    (s) => localStorage.setItem(`apple:host:${s.room}`, JSON.stringify(s)),
    other,
  );
  game.market.rooms.delete(room);
  await page.reload();
  await expect(page.getByLabel("主持人帳號")).toBeVisible();
  await expect(page).toHaveURL(game.origin + "/host");
  await expect(page.locator(".error")).toContainText("搵唔到呢個房間");
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([
    `apple:host:${other.room}`,
  ]);
  await page.goto(`${game.origin}/host/${other.room}`);
  await connected(page, other.room, "主持人");
});

test("expiry while connected releases the player and keeps the QR code editable", async ({
  page,
  game,
}) => {
  const { room } = game.market.create();
  await page.goto(`${game.origin}/join/${room}`);
  await join(page, game.origin, room);
  game.market.room(room).createdAt -= 25 * 3600000;
  await expect(page.getByLabel("房間代碼")).toHaveValue(room);
  await expect(page.locator(".error")).toContainText("房間已過期");
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  const next = game.market.create();
  await page.getByLabel("房間代碼").fill(next.room);
  await join(page, game.origin, next.room);
  await expect(page.locator(".error")).toHaveCount(0);
});

test("player reconnect after room loss clears stale identity and allows a retry", async ({
  page,
  game,
}) => {
  const { room } = game.market.create();
  await page.goto(`${game.origin}/join/${room}`);
  await join(page, game.origin, room);
  const [socket] = game.io.sockets.sockets.values();
  socket.conn.close();
  game.market.rooms.delete(room);
  await expect(page.getByLabel("房間代碼")).toHaveValue(room);
  await expect(page.locator(".player-main")).toHaveCount(0);
  await expect(page.locator(".error")).toContainText("搵唔到呢個房間");
  await page.reload();
  await expect(page.getByLabel("房間代碼")).toHaveValue(room);
  await page.getByLabel("你嘅名字").fill("阿晴");
  await page.getByRole("button", { name: "加入市場" }).tap();
  await expect(page.locator(".error")).toContainText("搵唔到呢個房間");
  await expect(page.locator(".loading")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test("incorrect host password stays on the login page without creating a session", async ({
  page,
  game,
}) => {
  await page.goto(game.origin + "/host");
  await page
    .getByLabel("主持人帳號")
    .fill(process.env.ADMIN_USERNAME || "apple");
  await page
    .getByLabel("主持人密碼")
    .fill("invalid-" + (process.env.ADMIN_PASSWORD || "marketadmin"));
  await page.getByRole("button", { name: "登入並建立場次" }).tap();
  await expect(page.locator(".login-form [role=alert]")).toContainText(
    "主持人帳號或密碼不正確",
  );
  await expect(page).toHaveURL(game.origin + "/host");
  await expect(
    page.getByRole("button", { name: "登入並建立場次" }),
  ).toBeEnabled();
  expect(game.market.rooms.size).toBe(0);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});
