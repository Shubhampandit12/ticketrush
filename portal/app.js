const INVENTORY_URL = window.TICKETRUSH_INVENTORY_URL || 'http://localhost:4001';
const WS_URL = window.TICKETRUSH_WS_URL || 'ws://localhost:4002/ws';

const counterEl = document.getElementById('counter');
const statusEl = document.getElementById('status');
const successEl = document.getElementById('successCount');
const rejectedEl = document.getElementById('rejectedCount');
const erroredEl = document.getElementById('erroredCount');
const rushBtn = document.getElementById('rush');
const nInput = document.getElementById('n');

function renderCounter(remaining) {
  if (remaining === null || remaining === undefined) return;
  counterEl.textContent = remaining;
  counterEl.classList.toggle('zero', remaining <= 0);
}

function connectWebSocket() {
  const ws = new WebSocket(WS_URL);
  ws.onopen = () => { statusEl.textContent = 'live'; };
  ws.onclose = () => {
    statusEl.textContent = 'disconnected — retrying...';
    setTimeout(connectWebSocket, 1500);
  };
  ws.onerror = () => ws.close();
  ws.onmessage = (msg) => {
    const data = JSON.parse(msg.data);
    renderCounter(data.remaining);
  };
}

async function fetchRemaining() {
  try {
    const res = await fetch(`${INVENTORY_URL}/remaining`);
    const data = await res.json();
    renderCounter(data.remaining);
  } catch (err) {
    statusEl.textContent = 'could not reach inventory-service';
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Resets stock to the server's fixed default on every page load, so each
// visitor sees a fresh demo regardless of what a previous visitor did.
// The Rush button stays disabled until the server has confirmed the reset,
// so a slow reset (e.g. a free-tier cold start taking 30-60s) can never
// land in the middle of this viewer's rush. If the server answers 409, a
// rush is in progress right now (another viewer); wait and retry instead
// of rewinding their count. Returns the confirmed stock, or null on give-up.
async function resetOnLoad() {
  const deadline = Date.now() + 120000;
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt += 1;
    try {
      const res = await fetch(`${INVENTORY_URL}/demo/reset`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        return data.remaining;
      }
      if (res.status === 409) {
        const data = await res.json().catch(() => ({}));
        statusEl.textContent = 'another rush is in progress — waiting for it to finish...';
        await sleep(Math.max(500, data.retryAfterMs || 1000));
        continue;
      }
    } catch (err) {
      // Cold start or a transient network blip — keep retrying.
    }
    statusEl.textContent = `waking up the server (attempt ${attempt})...`;
    await sleep(2000);
  }
  return null;
}

// A request lands in exactly one bucket: the server said yes (201), the
// server said no (409, a real sold-out), or we never got a clean answer at
// all (network error, timeout, non-2xx/409 status). That third bucket is
// not the same claim as "sold out" — the server may well have processed
// the reservation and we just never heard back — so it's tracked and shown
// separately rather than folded into "sold out".
async function reserveOnce() {
  try {
    const res = await fetch(`${INVENTORY_URL}/reserve`, { method: 'POST' });
    if (res.status === 201) return 'reserved';
    if (res.status === 409) return 'soldOut';
    return 'errored';
  } catch (err) {
    return 'errored';
  }
}

async function simulateRush() {
  const n = Math.max(1, Math.min(5000, Number(nInput.value) || 500));
  rushBtn.disabled = true;
  successEl.textContent = '0';
  rejectedEl.textContent = '0';
  erroredEl.textContent = '0';
  statusEl.textContent = `firing ${n} concurrent requests...`;

  const results = await Promise.all(Array.from({ length: n }, reserveOnce));

  const reserved = results.filter((r) => r === 'reserved').length;
  const soldOut = results.filter((r) => r === 'soldOut').length;
  const errored = results.filter((r) => r === 'errored').length;

  successEl.textContent = reserved;
  rejectedEl.textContent = soldOut;
  erroredEl.textContent = errored;
  statusEl.textContent = errored > 0
    ? `done — ${reserved} reserved, ${soldOut} sold out, ${errored} no response (may still have succeeded server-side — check /remaining)`
    : `done — ${reserved} reserved, ${soldOut} sold out`;
  rushBtn.disabled = false;
  fetchRemaining();
}

rushBtn.disabled = true;
rushBtn.addEventListener('click', simulateRush);
statusEl.textContent = 'resetting stock...';
resetOnLoad().then((stock) => {
  if (stock === null) {
    statusEl.textContent = 'could not reset the stock — refresh the page to try again';
    return;
  }
  renderCounter(stock);
  statusEl.textContent = `ready — ${stock} tickets in stock`;
  rushBtn.disabled = false;
  connectWebSocket();
  fetchRemaining();
});
