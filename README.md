# 节点监控面板 (DeployVera)

A simple Node.js monitoring panel. Zero dependencies (Node built-ins
only), so DeployVera's Railpack auto-detect works with no build step:
it installs nothing and runs `npm start` → `node index.js`.

## What it monitors (4 servers only)

| Server | Location | Checks |
|---|---|---|
| misty-shore | Singapore 05 (Solare) | TCP `161.118.212.167:23771` (SSH), HTTPS Argo domain |
| golden-cove | Singapore 04 (Solare) | TCP `140.245.52.38:23984` (Reality), TCP `140.245.52.38:24088` (SSH) |
| kaka | Spain, Node 12 (Enzonic) | HTTPS Argo domain only, when set |
| kk | Paris (NeoHeberg) | TCP `[2a06:9801:700::a0d2:f468:6db5:c2e5]:443` (Reality) |

NOT monitored: Enzonic free subscription, VPN Gate pool.

Checks run every 60 seconds: TCP connect with a 5 s timeout, and
DNS lookup + HTTPS GET with a 5 s timeout for Argo domains (any HTTP
status counts as up; the vmess protocol itself is not checked).

Known limitations, shown in the UI as well:
- kaka's panel port 29617 is refused at the panel level (expected,
  not a failure) — the node runs via Argo, so that port is not checked.
- kk's Hy2 is UDP 55898 and cannot be reliably probed, so it is
  shown as unknown, not down.
- This panel checks from DeployVera (outside China). golden-cove /
  misty-shore may show online here even when blocked from China.

## No secrets in this repo

No credentials, UUIDs, passwords or vmess links anywhere in the code.
All targets come from environment variables with the public defaults
above, so this repo can be public.

## Deploy on DeployVera (free plan)

1. Push this folder to a public GitHub repo (root must contain
   `package.json` and `index.js`).
2. In DeployVera clientarea: + Create Project → Connect your own
   project → Public repo tab → paste the repo URL, branch `main`.
3. Settings: app name e.g. `node-monitor`, service port `3000`,
   build Auto-detect (Railpack), Node.js 22, root directory `/`.
   No build/start command needed — Railpack runs `npm start`.
4. Environment variables (only set the ones you need to override):
   - `KAKA_ARGO_DOMAIN` — kaka's current Argo tunnel domain, e.g.
     `xxxx.trycloudflare.com`. Empty (default) means kaka shows as
     unknown / not checked. The domain changes on restart.
   - `MISTY_ARGO_DOMAIN` — misty-shore's Argo tunnel domain.
     Default is the last known one; override it when it changes.
   - `PORT` is set by DeployVera itself; the app listens on
     `process.env.PORT || 3000`.

## Endpoints

- `/` — single-page UI (table/cards, refreshes every 30 s)
- `/api/status` — JSON with the same data
- `/health` — `{"ok":true}`

## Env vars (all optional, defaults in `index.js`)

| Var | Default |
|---|---|
| `PORT` | `3000` |
| `CHECK_INTERVAL_MS` | `60000` |
| `MISTY_IP` | `161.118.212.167` |
| `MISTY_SSH_PORT` | `23771` |
| `MISTY_ARGO_DOMAIN` | `hispanic-developers-larry-respondents.trycloudflare.com` |
| `GOLDEN_IP` | `140.245.52.38` |
| `GOLDEN_REALITY_PORT` | `23984` |
| `GOLDEN_SSH_PORT` | `24088` |
| `KAKA_HOST` | `es.1.enzonic.com` |
| `KAKA_PANEL_PORT` | `29617` (display only, not checked) |
| `KAKA_ARGO_DOMAIN` | `` (empty = not checked) |
| `KK_IPV6` | `2a06:9801:700::a0d2:f468:6db5:c2e5` |
| `KK_REALITY_PORT` | `443` |
| `KK_HY2_PORT` | `55898` (display only, not checked) |

## Local test

```sh
node --check index.js
PORT=3001 node index.js
# in another terminal:
curl -s localhost:3001/health
curl -s localhost:3001/api/status | head -c 2000
```
