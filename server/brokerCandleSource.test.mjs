// Regresi perintah pengguna 1 Jan 2027: Yahoo dihapus sepenuhnya.
// Analisis/keputusan (Scan Pasar, Autopilot, DayTrade) wajib candle
// broker Exness via TickerAll; tanpa akun terhubung ditahan jujur dan
// Autopilot tidak memanggil Astra (kuota tidak terbakar).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = [
  path.join(root, 'server.ts'),
  ...walk(path.join(root, 'server')),
  ...walk(path.join(root, 'src')),
].filter((f) => !f.endsWith('brokerCandleSource.test.mjs'));

for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(
    !/yahoo/i.test(text),
    `${path.relative(root, file)} masih menyebut Yahoo`
  );
  assert.ok(
    !text.includes('query1.finance'),
    `${path.relative(root, file)} masih memanggil feed umum lama`
  );
}

const server = read('server.ts');
// Scan broker-only + pesan jujur tanpa akun terhubung.
assert.ok(server.includes('BROKER_CANDLE_UNAVAILABLE'));
assert.ok(
  server.includes(
    "'Candle broker belum tersedia, hubungkan akun Exness Anda dulu (Reconnect Broker), lalu coba lagi.'"
  )
);
assert.ok(server.includes("dataSource: 'broker Exness via TickerAll'"));
assert.ok(
  server.includes(
    'sourceLabel: `Candle H1/M15/M5 ${marketScanPairLabel(symbolRaw)} (${brokerSymbol}) dari broker Exness via TickerAll'
  )
);
// Autopilot: scan gagal -> tahan sebelum Astra dipanggil, kuota aman.
// Tahap 4: autopilot scan lewat scanAutopilotMarket, yang tetap hanya
// runMarketScanForUid candle broker (satu pair preset / radar 6 pair).
assert.ok(server.includes('async function scanAutopilotMarket'));
assert.ok(server.includes("runMarketScanForUid(record.uid, preset.symbol, prefer, opts)"));
assert.ok(server.includes('runMarketScanForUid(record.uid, symbol, prefer, opts)'));
const decisionFn = server.slice(server.indexOf('async function runAutopilotDecision'));
assert.ok(
  decisionFn.indexOf("if ('error' in scanResult") <
    decisionFn.indexOf('callAutopilotAstra(record, scan'),
  'scan gagal harus ditahan sebelum Astra dipanggil'
);
assert.ok(decisionFn.includes('quotaCharged: false'));
// DayTrade analyze + Time Machine wajib sesi broker.
assert.ok(server.includes("code: 'broker_candle_unavailable'"));
assert.ok(server.includes('fetchBrokerCandlesForSession(brokerSession, symbol'));
assert.ok(server.includes('backfillDayTradeCandles(plan.symbol'));
// Store Time Machine broker-only, riwayat feed umum lama tidak dipakai.
const store = read('server/daytrade.ts');
assert.ok(store.includes('daytrade-broker-candles-'));
assert.ok(store.includes("'broker_exness_tickerall'"));

console.log('brokerCandleSource.test.mjs OK');
