'use strict';
/**
 * Node monitor panel for DeployVera (free plan).
 * Zero dependencies — Node built-ins only, so Railpack auto-detects
 * package.json and runs `npm start` with no build step.
 *
 * Monitors 4 servers ONLY. No credentials, UUIDs, passwords or
 * link links anywhere in this code. All targets come from env vars
 * with the defaults below, so this repo can be public.
 *
 * Checks (every 60s):
 *  - TCP connect, 5s timeout, for the TCP ports listed.
 *  - DNS lookup + HTTPS GET, 5s timeout, for web endpoint domains.
 *    Any HTTP status counts as "up" (the web endpoint answers something);
 *    DNS failure / connection error / timeout counts as "down".
 *    The link protocol itself is NOT checked.
 *  - UDP service is UDP: an arbitrary UDP packet gets no reliable reply, so
 *    it is shown as "unknown / cannot be checked" and not counted.
 *  - kaka's panel port 29617 is known-refused at the panel level and
 *    its node is reachable via its web endpoint, so that port is NOT health-checked.
 *    kaka is only checked via KAKA_WEB_DOMAIN, when set.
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
    webDomain: process.env.MISTY_WEB_DOMAIN || '',
  },
  golden: {
    ip: process.env.GOLDEN_IP || '140.245.52.38',
    tcpPort: Number(process.env.GOLDEN_TCP_PORT) || 23984,
    sshPort: Number(process.env.GOLDEN_SSH_PORT) || 24088,
  },
  kaka: {
    host: process.env.KAKA_HOST || 'es.1.enzonic.com',
    panelPort: Number(process.env.KAKA_PANEL_PORT) || 29617,
    webDomain: process.env.KAKA_WEB_DOMAIN || '',
  },
  kk: {
    ipv6: process.env.KK_IPV6 || '2a06:9801:700::a0d2:f468:6db5:c2e5',
    tcpPort: Number(process.env.KK_TCP_PORT) || 443,
    udpPort: Number(process.env.KK_UDP_PORT) || 55898,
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
          // Any HTTP status means the web endpoint answered.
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
      type: 'Solare KVM VPS — Web',
      note: 'web endpoint domain changes on restart; set MISTY_WEB_DOMAIN to update it.',
      checks: [
        { ...emptyCheck('SSH (TCP)', CONFIG.misty.ip + ':' + CONFIG.misty.sshPort, 'tcp'), run: () => tcpCheck(CONFIG.misty.ip, CONFIG.misty.sshPort) },
        CONFIG.misty.webDomain
          ? { ...emptyCheck('Web (HTTPS)', CONFIG.misty.webDomain, 'https'), run: () => httpsCheck(CONFIG.misty.webDomain) }
          : { ...emptyCheck('Web (HTTPS)', '(not set — set MISTY_WEB_DOMAIN)', 'https'), run: null },
      ],
    },
    {
      id: 'golden-cove',
      name: 'golden-cove',
      location: 'Singapore 04 (Solare)',
      type: 'Solare KVM VPS — TCP + SSH',
      note: 'Checked from the host region.',
      checks: [
        { ...emptyCheck('TCP', CONFIG.golden.ip + ':' + CONFIG.golden.tcpPort, 'tcp'), run: () => tcpCheck(CONFIG.golden.ip, CONFIG.golden.tcpPort) },
        { ...emptyCheck('SSH (TCP)', CONFIG.golden.ip + ':' + CONFIG.golden.sshPort, 'tcp'), run: () => tcpCheck(CONFIG.golden.ip, CONFIG.golden.sshPort) },
      ],
    },
    {
      id: 'kaka',
      name: 'kaka',
      location: 'Spain, Node 12 (Enzonic)',
      type: 'Enzonic Node.js — Web only',
      note: 'Panel port ' + CONFIG.kaka.panelPort + ' is refused at the panel level (expected, not a failure) — the server is reachable via its web endpoint. Set KAKA_WEB_DOMAIN to enable the Web check.',
      checks: CONFIG.kaka.webDomain
        ? [{ ...emptyCheck('Web (HTTPS)', CONFIG.kaka.webDomain, 'https'), run: () => httpsCheck(CONFIG.kaka.webDomain) }]
        : [{ ...emptyCheck('Web (HTTPS)', '(not set — set KAKA_WEB_DOMAIN)', 'https'), run: null }],
    },
    {
      id: 'kk',
      name: 'kk',
      location: 'Paris (NeoHeberg)',
      type: 'Pure-IPv6 VPS — TCP + UDP',
      note: 'UDP service is UDP ' + CONFIG.kk.udpPort + ' and cannot be reliably checked with a probe packet, so it is listed as unknown, not counted as down.',
      checks: [
        { ...emptyCheck('TCP', '[' + CONFIG.kk.ipv6 + ']:' + CONFIG.kk.tcpPort, 'tcp'), run: () => tcpCheck(CONFIG.kk.ipv6, CONFIG.kk.tcpPort) },
        { ...emptyCheck('UDP service (UDP ' + CONFIG.kk.udpPort + ')', 'UDP ' + CONFIG.kk.udpPort, 'udp'), run: null, status: 'unknown', error: 'UDP cannot be reliably probed' },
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
    note: 'Checked from the host region.',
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
<title>小岛监控</title>
<style>
*{box-sizing:border-box}body{font-family:"Comic Sans MS","Chalkboard SE",system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;background:#f7ead1;color:#5b4a3a;background-image:radial-gradient(#e8d5a8 1.2px,transparent 1.2px);background-size:26px 26px}
main{max-width:960px;margin:0 auto;padding:28px 18px 56px}
.hero{background:#fffdf5;border:3px solid #e8d5a8;border-radius:28px;padding:22px 24px 18px;box-shadow:0 8px 0 #e8d5a8;margin-bottom:18px}
h1{font-size:28px;margin:0 0 4px;color:#4a7c59}.sub{color:#8a7a68;font-size:14px;margin:0;line-height:1.7}
.sub a{color:#4a7c59}
.note{background:#eef6e3;border:2px dashed #a8c686;border-radius:18px;padding:12px 16px;font-size:13px;line-height:1.7;color:#5b6b4a;margin-bottom:18px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(400px,1fr));gap:16px}
.card{background:#fffdf5;border:3px solid #e8d5a8;border-radius:24px;padding:18px 18px 14px;box-shadow:0 6px 0 #e8d5a8}
.card h2{font-size:19px;margin:0 0 2px;color:#4a3f35}.meta{color:#a08b74;font-size:12px;margin:0 0 10px}
.badge{display:inline-block;padding:3px 12px;border-radius:999px;font-size:12px;font-weight:700;border:2px solid transparent}
.online{background:#dff0d8;color:#3e7d4e;border-color:#a8c686}.offline{background:#fde8e3;color:#c05a4a;border-color:#e8a89a}.unknown{background:#f0e6d2;color:#8a7a68;border-color:#d9c7a5}
.badge.up{background:#dff0d8;color:#3e7d4e}.badge.down{background:#fde8e3;color:#c05a4a}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:10px}
td,th{text-align:left;padding:7px 4px;border-top:2px dashed #e8d5a8;vertical-align:top;color:#6b5d4f}
th{color:#a08b74;font-weight:600}
td.lat{white-space:nowrap}.err{color:#c05a4a;font-size:12px}
.card .note2{font-size:12px;color:#a08b74;line-height:1.7;margin-top:10px}
footer{color:#a08b74;font-size:12px;margin-top:20px;text-align:center}
</style></head><body><main>
<div class="hero"><h1>🌿 小岛监控</h1>
<p class="sub">暖暖的服务器小岛 · 每 60 秒检查一次 · 数据来自 <a href="/api/status">/api/status</a></p></div>
<div class="note">本面板从 DeployVera 检查服务器。kaka 的面板端口被拒是已知的，不计入健康；kk 的 UDP service 是 UDP，无法用探针可靠检测，显示为未知。</div>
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
