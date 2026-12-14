# 蘋果市場 · Apple Market

AI-free, Cantonese classroom market game. Node.js + React + Socket.IO. No AI APIs, accounts, paid services, or database required.

## Run

Node 22+ (24 recommended).

```sh
npm ci
npm run build
npm start
```

Open http://localhost:3000. `npm run dev` rebuilds and starts the server; rebuild after edits. Run `npm test` for market/protocol tests. The portable esbuild WebAssembly compiler avoids native executable requirements on managed Windows machines.

## Mobile regression tests

After `npm ci`, run the following from the project root.

```sh
npx playwright install --with-deps webkit chromium
npm run test:e2e
```

Playwright rebuilds the client and runs the suite with iPhone 13 (WebKit) and Pixel 7 (Chromium) emulation. Each test starts its own in-memory server on a random loopback port. The suite covers host login, manual and QR entry (decoding the rendered QR), back/forward, reload, dropped connections and missing or expired rooms. To run just one project, use `npm run test:e2e -- --project=webkit` or `--project=chromium`.

## Host flow

Choose 建立新場次 and sign in with the public demo credentials **apple / marketadmin**. Override these defaults using `ADMIN_USERNAME` and `ADMIN_PASSWORD` environment variables if desired. The login creates a room-specific host session; it does not grant access to other hosts' rooms.

Choose rules under 遊戲設定, return to 遊戲大廳 and display the QR. Players enter a name only. Draw roles once everyone joins, then start the round. Stop manually or let the timer expire. Reveal or hide results, then continue with the same roles, values and cumulative balances. Per-round limits reset on continuation.

Defaults: buyer values 20–40; seller costs 10–30; 5 minutes; unlimited trades; initial balance 100; no negative balances; zero fee; secret trades and profits. Players receive unique three-digit IDs and choose an opposite-role participant from a selector. After each accepted deal, both participants redraw their private values by default (the host can disable this). A random redraw may repeat the previous value. Fee, when enabled, is charged to **each** participant per trade. One accepted offer exchanges one apple. Buyer gain = value − price − fee; seller gain = price − cost − fee, using the values before the redraw. Balance = initial balance + accumulated gains. Settlement does not separately deduct sale principal. A loss is allowed if the resulting balance stays nonnegative, unless negative balances are enabled.

Buyers/sellers differ by at most one participant. The extra role on odd-sized rooms is randomized. Each side's configured interval is divided into equal strata, a value sampled in each, then shuffled. This balances coverage; it does not promise equal profit opportunity for arbitrary ranges.

## Privacy and demo boundaries

Random 192-bit bearer credentials identify hosts/players; short display IDs alone never authorize actions. Browser localStorage keeps sessions on refresh. Credentials are not put in QR codes or share links. Values never leave the server except to their owner. Hidden profits and trades are omitted from other participants' and the host's payloads, not just visually hidden. Results reveal only profits/balances, never private values. React escapes player names.

Server validates role, ownership, deadline, numeric price, balance and trade cap on every settlement. Integer cents and synchronous commit avoid rounding and duplicate-accept races. Every accepted deal expires all other pending incoming and outgoing offers involving either participant, even when redraw is disabled. Unrelated offers and completed trade history are retained. Pending offers also expire at round end; rejections and cancellations are supported.

This is an **ephemeral, single-instance demo**: rooms are in memory, are removed after 24 hours when inactive, and disappear on service restart/redeploy/idle shutdown. Free Render instances sleep after inactivity and can take about one minute to wake. Normal browser reconnect/refresh preserves the session while the server survives. No account-based host recovery. Do not use this demo for real money or as durable event storage. 200 players per room is an enforced limit, not a tested capacity guarantee. A local integration test covers 60 simultaneous WebSocket clients and 30 concurrent accepted trades. Export visible results before leaving. Anyone knowing the public demo login can create an isolated room.

Deploy a Node web service on Render: build `npm ci && npm run build`, start `npm start`, free plan, Singapore region, `PORT` assigned by Render. Health endpoint `/health`. Use one instance; scaling requires shared authoritative state. For long-term event use, add durable storage and host authentication before deployment.

## UI

Project-local UI Taste installed under `.agents/skills/ui-taste` (excluded from Git). Warm paper, forest ink, tomato action accent. Desktop QR lobby and mobile private trade pass. Generated design target and real browser verification captures are kept in local `artifacts/`, excluded from app/public assets.
