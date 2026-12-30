'use strict';
/**
 * Node monitor panel for DeployVera (free plan).
 * Zero dependencies — Node built-ins only, so Railpack auto-detects
 * package.json and runs `npm start` with no build step.
 *
 * Monitors 4 servers ONLY. No credentials, UUIDs, passwords or
 * vmess links anywhere in this code. All targets come from env vars
 * with the defaults below, so this repo can be public.
 *
 * Checks (every 60s):
 *  - TCP connect, 5s timeout, for the TCP ports listed.
 *  - DNS lookup + HTTPS GET, 5s timeout, for Argo tunnel domains.
 *    Any HTTP status counts as "up" (the tunnel answers something);
 *    DNS failure / connection error / timeout counts as "down".
 *    The vmess protocol itself is NOT checked.
 *  - Hy2 is UDP: an arbitrary UDP packet gets no reliable reply, so
 *    it is shown as "unknown / cannot be checked" and not counted.
 *  - kaka's panel port 29617 is known-refused at the panel level and
 *    its node runs via Argo, so that port is NOT health-checked.
 *    kaka is only checked via KAKA_ARGO_DOMAIN, when set.
 */
const http = require('http');
const https = require('https');
const net = require('net');
const dns = require('dns');

const PORT = Number(process.env.PORT) || 3000;
const CHECK_INTERVAL_MS = Number(process.env.CHECK_INTERVAL_MS) || 60000;
const TIMEOUT_MS = 5000;

// ---- Targets: env vars with public defaults (hosts/ports only) ----
const CONFIG = {
  misty: {
    ip: process.env.MISTY_IP || '161.118.212.167',
    sshPort: Number(process.env.MISTY_SSH_PORT) || 23771,
    argoDomain: process.env.MISTY_ARGO_DOMAIN || 'hispanic-developers-larry-respondents.trycloudflare.com',
  },
  golden: {
    ip: process.env.GOLDEN_IP || '140.245.52.38',
    realityPort: Number(process.env.GOLDEN_REALITY_PORT) || 23984,
    sshPort: Number(process.env.GOLDEN_SSH_PORT) || 24088,
  },
  kaka: {
    host: process.env.KAKA_HOST || 'es.1.enzonic.com',
    panelPort: Number(process.env.KAKA_PANEL_PORT) || 29617,
    argoDomain: process.env.KAKA_ARGO_DOMAIN || '',
  },
  kk: {
    ipv6: process.env.KK_IPV6 || '2a06:9801:700::a0d2:f468:6db5:c2e5',
    realityPort: Number(process.env.KK_REALITY_PORT) || 443,
    hy2Port: Number(process.env.KK_HY2_PORT) || 55898,
  },
};

function nowIso() { return new Date().toISOString(); }

function emptyCheck(label, target, type) {
  return { label, target, type, status: 'unknown', latencyMs: null, lastCheck: null, error: null, httpStatus: null };
}

// ---- Low-level checks ----
function tcpCheck(host, port) {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = net.createConnection({ host, port, timeout: TIMEOUT_MS });
    const done = (ok, error) => {
      try { socket.destroy(); } catch (_) {}
      resolve({ ok, latencyMs: Date.now() - started, error: error || null });
    };
    socket.once('connect', () => done(true, null));
    socket.once('timeout', () => done(false, 'timeout after ' + TIMEOUT_MS + 'ms'));
    socket.once('error', (err) => done(false, err.code || err.message));
  });
}

function httpsCheck(domain) {
  return new Promise((resolve) => {
    const started = Date.now();
    dns.lookup(domain, (dnsErr) => {
      if (dnsErr) {
        resolve({ ok: false, latencyMs: Date.now() - started, error: 'DNS: ' + (dnsErr.code || dnsErr.message), httpStatus: null });
        return;
      }
      const req = https.get(
        { hostname: domain, path: '/', method: 'GET', timeout: TIMEOUT_MS },
        (res) => {
          // Any HTTP status means the tunnel endpoint answered.
          res.resume();
          resolve({ ok: true, latencyMs: Date.now() - started, error: null, httpStatus: res.statusCode });
        }
      );
      req.once('timeout', () => { req.destroy(new Error('timeout after ' + TIMEOUT_MS + 'ms')); });
      req.once('error', (err) => {
        resolve({ ok: false, latencyMs: Date.now() - started, error: err.code || err.message, httpStatus: null });
      });
    });
  });
}

// ---- Server definitions ----
function buildServers() {
  return [
    {
      id: 'misty-shore',
      name: 'misty-shore',
      location: 'Singapore 05 (Solare)',
      type: 'Solare KVM VPS — Argo',
      note: 'Argo tunnel domain changes on restart; set MISTY_ARGO_DOMAIN to update it.',
      checks: [
        { ...emptyCheck('SSH (TCP)', CONFIG.misty.ip + ':' + CONFIG.misty.sshPort, 'tcp'), run: () => tcpCheck(CONFIG.misty.ip, CONFIG.misty.sshPort) },
        { ...emptyCheck('Argo (HTTPS)', CONFIG.misty.argoDomain, 'https'), run: () => httpsCheck(CONFIG.misty.argoDomain) },
      ],
    },
    {
      id: 'golden-cove',
      name: 'golden-cove',
      location: 'Singapore 04 (Solare)',
      type: 'Solare KVM VPS — Reality + SSH',
      note: 'IP is blocked from China; this panel checks from outside China, so it may show up here even when unreachable from home.',
      checks: [
        { ...emptyCheck('Reality (TCP)', CONFIG.golden.ip + ':' + CONFIG.golden.realityPort, 'tcp'), run: () => tcpCheck(CONFIG.golden.ip, CONFIG.golden.realityPort) },
        { ...emptyCheck('SSH (TCP)', CONFIG.golden.ip + ':' + CONFIG.golden.sshPort, 'tcp'), run: () => tcpCheck(CONFIG.golden.ip, CONFIG.golden.sshPort) },
      ],
    },
    {
      id: 'kaka',
      name: 'kaka',
      location: 'Spain, Node 12 (Enzonic)',
      type: 'Enzonic Node.js — Argo only',
      note: 'Panel port ' + CONFIG.kaka.panelPort + ' is refused at the panel level (expected, not a failure) — the node runs via Argo. Set KAKA_ARGO_DOMAIN to enable the Argo check.',
      checks: CONFIG.kaka.argoDomain
        ? [{ ...emptyCheck('Argo (HTTPS)', CONFIG.kaka.argoDomain, 'https'), run: () => httpsCheck(CONFIG.kaka.argoDomain) }]
        : [{ ...emptyCheck('Argo (HTTPS)', '(not set — set KAKA_ARGO_DOMAIN)', 'https'), run: null }],
    },
    {
      id: 'kk',
      name: 'kk',
      location: 'Paris (NeoHeberg)',
      type: 'Pure-IPv6 VPS — Reality + Hy2',
      note: 'Hy2 is UDP ' + CONFIG.kk.hy2Port + ' and cannot be reliably checked with a probe packet, so it is listed as unknown, not counted as down.',
      checks: [
        { ...emptyCheck('Reality (TCP)', '[' + CONFIG.kk.ipv6 + ']:' + CONFIG.kk.realityPort, 'tcp'), run: () => tcpCheck(CONFIG.kk.ipv6, CONFIG.kk.realityPort) },
        { ...emptyCheck('Hy2 (UDP ' + CONFIG.kk.hy2Port + ')', 'UDP ' + CONFIG.kk.hy2Port, 'udp'), run: null, status: 'unknown', error: 'UDP cannot be reliably probed' },
      ],
    },
  ];
}

let servers = buildServers();

function serverStatus(server) {
  const checked = server.checks.filter((c) => c.run);
  if (checked.length === 0) return 'unknown';
  if (checked.some((c) => c.status === 'down')) return 'offline';
  if (checked.every((c) => c.status === 'up')) return 'online';
  return 'unknown';
}

async function runAllChecks() {
  const at = nowIso();
  for (const server of servers) {
    for (const check of server.checks) {
      if (!check.run) { check.lastCheck = at; continue; }
      try {
        const r = await check.run();
        check.status = r.ok ? 'up' : 'down';
        check.latencyMs = r.latencyMs;
        check.lastCheck = at;
        check.error = r.ok ? null : r.error;
        check.httpStatus = r.httpStatus != null ? r.httpStatus : null;
      } catch (err) {
        check.status = 'down';
        check.latencyMs = null;
        check.lastCheck = at;
        check.error = err.message;
      }
      // The runner is never serialised: publicState() maps each check
      // to a plain object without `run`, so it stays attached here.
    }
  }
}

function publicState() {
  return {
    generatedAt: nowIso(),
    checkIntervalSeconds: Math.round(CHECK_INTERVAL_MS / 1000),
    note: 'Checked from DeployVera (outside China). golden-cove / misty-shore may show online here even when blocked from China.',
    servers: servers.map((s) => ({
      id: s.id,
      name: s.name,
      location: s.location,
      type: s.type,
      note: s.note,
      status: serverStatus(s),
      checks: s.checks.map((c) => ({
        label: c.label,
        target: c.target,
        type: c.type,
        status: c.status,
        latencyMs: c.latencyMs,
        lastCheck: c.lastCheck,
        error: c.error,
        httpStatus: c.httpStatus,
      })),
    })),
  };
}

const PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>节点监控</title>
<style>
*{box-sizing:border-box}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;background:#0f172a;color:#e2e8f0}
main{max-width:920px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:22px;margin:0 0 4px}.sub{color:#94a3b8;font-size:13px;margin:0 0 16px;line-height:1.6}
.note{background:#1e293b;border:1px solid #334155;border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.6;color:#cbd5e1;margin-bottom:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(400px,1fr));gap:14px}
.card{background:#1e293b;border:1px solid #334155;border-radius:12px;padding:16px}
.card h2{font-size:17px;margin:0 0 2px}.meta{color:#94a3b8;font-size:12px;margin:0 0 10px}
.badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700}
.online{background:#14532d;color:#86efac}.offline{background:#7f1d1d;color:#fca5a5}.unknown{background:#334155;color:#cbd5e1}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:10px}
td,th{text-align:left;padding:6px 4px;border-top:1px solid #334155;vertical-align:top}
td.lat{white-space:nowrap}.err{color:#fca5a5;font-size:12px}
.card .note2{font-size:12px;color:#94a3b8;line-height:1.6;margin-top:10px}
footer{color:#64748b;font-size:12px;margin-top:18px}
</style></head><body><main>
<h1>节点监控</h1>
<p class="sub">每 60 秒检查一次 · 数据来自 <a style="color:#93c5fd" href="/api/status">/api/status</a></p>
<div class="note">本面板从 DeployVera（墙外）检查。golden-cove / misty-shore 在这里显示在线，不代表国内能连——它们在国内被墙，墙外是通的。kaka 的面板端口被拒是已知的，不计入健康；kk 的 Hy2 是 UDP，无法用探针可靠检测，显示为未知。</div>
<div class="grid" id="grid"><p>加载中…</p></div>
<footer id="foot"></footer>
<script>
async function load(){
  try{
    const r=await fetch('/api/status'); const d=await r.json();
    document.getElementById('foot').textContent='最后更新: '+d.generatedAt+' · 每 '+d.checkIntervalSeconds+' 秒检查一次';
    document.getElementById('grid').innerHTML=d.servers.map(s=>{
      const cls=s.status==='online'?'online':s.status==='offline'?'offline':'unknown';
      const label=s.status==='online'?'在线':s.status==='offline'?'离线':'未知';
      const rows=s.checks.map(c=>'<tr><td>'+c.label+'</td><td>'+c.target+'</td><td><span class="badge '+c.status+'">'+(c.status==='up'?'通':c.status==='down'?'不通':'未知')+'</span></td><td class="lat">'+(c.latencyMs==null?'—':c.latencyMs+' ms')+'</td><td>'+(c.httpStatus!=null?'HTTP '+c.httpStatus+'<br>':'')+(c.error?'<span class="err">'+c.error+'</span>':'')+'</td></tr>').join('');
      return '<div class="card"><h2>'+s.name+' <span class="badge '+cls+'">'+label+'</span></h2><p class="meta">'+s.location+' · '+s.type+'</p><table><tr><th>检查</th><th>目标</th><th>状态</th><th>延迟</th><th>详情</th></tr>'+rows+'</table><p class="note2">'+s.note+'</p></div>';
    }).join('');
  }catch(e){ document.getElementById('grid').innerHTML='<p>加载失败：'+e.message+'</p>'; }
}
load(); setInterval(load,30000);
</script></main></body></html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, uptimeSeconds: Math.round(process.uptime()) }));
  } else if (url.pathname === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(publicState(), null, 2));
  } else if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(PAGE);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Monitor listening on port ' + PORT);
  runAllChecks();
  setInterval(runAllChecks, CHECK_INTERVAL_MS);
});
