// Snapshot chart B Lengkap untuk WhatsApp: PNG digambar server secara
// deterministik dari geometri anotasi yang sama dengan pop-up/jurnal.
// Tanpa font sistem / sharp SVG text (rawan tofu di server): label
// memakai bitmap font kecil bawaan modul ini.

import { deflateSync } from 'node:zlib';
import type { ScannerJournalEntry } from '../src/types/trading.ts';
import { dayTradeSymbolSpec, isDayTradeSymbol } from '../src/engine/daytrade.ts';

type RGB = [number, number, number];
const BG: RGB = [11, 11, 16];
const GRID: RGB = [38, 38, 51];
const GOLD: RGB = [245, 197, 66];
const WHITE: RGB = [229, 231, 235];
const MUTED: RGB = [148, 163, 184];
const GREEN: RGB = [34, 197, 94];
const RED: RGB = [239, 68, 68];
const BLUE: RGB = [56, 189, 248];
const PURPLE: RGB = [192, 132, 252];

// Bitmap font 5x7 (huruf kapital, angka, tanda baca dasar).
const FONT: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '01010', '00100', '00100', '00100', '01010', '10001'],
  Y: ['10001', '01010', '00100', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '01100', '00100', '01000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
  '+': ['00000', '00100', '00100', '01110', '00100', '00100', '00000'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return BLUE;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

class Canvas {
  width: number;
  height: number;
  data: Uint8Array;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      this.data[i * 3] = BG[0];
      this.data[i * 3 + 1] = BG[1];
      this.data[i * 3 + 2] = BG[2];
    }
  }
  set(x: number, y: number, color: RGB, alpha = 1): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height) return;
    const o = (yi * this.width + xi) * 3;
    this.data[o] = Math.round(this.data[o] * (1 - alpha) + color[0] * alpha);
    this.data[o + 1] = Math.round(this.data[o + 1] * (1 - alpha) + color[1] * alpha);
    this.data[o + 2] = Math.round(this.data[o + 2] * (1 - alpha) + color[2] * alpha);
  }
  rect(x: number, y: number, w: number, h: number, color: RGB, alpha = 1): void {
    for (let yy = Math.floor(y); yy < y + h; yy++) {
      for (let xx = Math.floor(x); xx < x + w; xx++) this.set(xx, yy, color, alpha);
    }
  }
  line(x1: number, y1: number, x2: number, y2: number, color: RGB, width = 2, dash = 0): void {
    const dist = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
    const steps = Math.ceil(dist * 2);
    for (let i = 0; i <= steps; i++) {
      if (dash > 0 && Math.floor((i / steps) * dist) % (dash * 2) >= dash) continue;
      const x = x1 + ((x2 - x1) * i) / steps;
      const y = y1 + ((y2 - y1) * i) / steps;
      for (let dy = -width / 2; dy <= width / 2; dy++) {
        for (let dx = -width / 2; dx <= width / 2; dx++) this.set(x + dx, y + dy, color);
      }
    }
  }
  circle(cx: number, cy: number, r: number, color: RGB, width = 3): void {
    for (let a = 0; a < Math.PI * 2; a += 0.02) {
      for (let w = 0; w < width; w++) {
        this.set(cx + Math.cos(a) * (r + w), cy + Math.sin(a) * (r + w), color);
      }
    }
  }
  text(raw: string, x: number, y: number, color: RGB, scale = 2): number {
    const text = String(raw || '')
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    let cx = x;
    for (const ch of text) {
      const glyph = FONT[ch] || FONT[' '];
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (glyph[row][col] === '1') {
            this.rect(cx + col * scale, y + row * scale, scale, scale, color);
          }
        }
      }
      cx += 6 * scale;
    }
    return cx - x;
  }
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(canvas: Canvas): Buffer {
  const raw = Buffer.alloc(canvas.height * (1 + canvas.width * 3));
  for (let y = 0; y < canvas.height; y++) {
    const rowStart = y * (1 + canvas.width * 3);
    raw[rowStart] = 0;
    raw.set(canvas.data.subarray(y * canvas.width * 3, (y + 1) * canvas.width * 3), rowStart + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(canvas.width, 0);
  ihdr.writeUInt32BE(canvas.height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function fmtPrice(v: number | null | undefined, symbol?: string | null): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-';
  if (isDayTradeSymbol(symbol)) return v.toFixed(dayTradeSymbolSpec(symbol).decimals);
  const abs = Math.abs(v);
  return abs >= 100 ? v.toFixed(2) : abs >= 10 ? v.toFixed(3) : v.toFixed(5);
}

export interface ScannerSnapshotOptions {
  /**
   * Banner arah bacaan untuk saluran WhatsApp: hijau = NAIK, merah =
   * TURUN. Garis support/resistance ikut sewarna banner. Tanpa opsi
   * ini snapshot pelanggan tidak berubah.
   */
  bannerDirection?: 'up' | 'down';
}

export function renderScannerSnapshotPng(
  entry: ScannerJournalEntry,
  options?: ScannerSnapshotOptions
): Buffer {
  const candles = (entry.candles || []).filter((c) => c && c.close > 0).slice(-80);
  if (candles.length < 5) throw new Error('Candle snapshot scanner tidak cukup.');
  const W = 1080;
  const H = 720;
  const canvas = new Canvas(W, H);
  const padL = 24;
  const padR = 190;
  const banner = options?.bannerDirection;
  const bannerColor = banner === 'up' ? GREEN : banner === 'down' ? RED : null;
  const padT = banner ? 150 : 86;
  const padB = 76;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = candles.length;
  const prices: number[] = [];
  for (const c of candles) prices.push(c.high, c.low);
  const ann = entry.annotation;
  for (const v of [
    entry.entryPrice, entry.stopLoss, entry.takeProfit,
    ann?.support, ann?.resistance, ann?.sessionRange?.high, ann?.sessionRange?.low,
  ]) {
    if (v !== null && v !== undefined && Number.isFinite(v) && v > 0) prices.push(v);
  }
  for (const s of ann?.indicatorSeries || []) {
    for (const v of s.values) if (v !== null && Number.isFinite(v)) prices.push(v);
  }
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const range = maxP - minP || 1;
  const x = (i: number) => padL + (i / Math.max(1, n - 1)) * plotW;
  const y = (p: number) => padT + ((maxP - p) / range) * plotH;

  for (const f of [0.25, 0.5, 0.75]) {
    canvas.line(padL, padT + plotH * f, padL + plotW, padT + plotH * f, GRID, 1);
  }
  if (ann?.sessionRange) {
    canvas.rect(
      padL,
      y(ann.sessionRange.high),
      plotW,
      Math.max(3, y(ann.sessionRange.low) - y(ann.sessionRange.high)),
      GOLD,
      0.12
    );
    canvas.text(ann.sessionRange.label, padL + 8, y(ann.sessionRange.high) - 24, GOLD, 2);
  }
  const hLine = (p: number | null | undefined, color: RGB, label: string, dash = 10) => {
    if (p === null || p === undefined || !Number.isFinite(p) || p <= 0) return;
    canvas.line(padL, y(p), padL + plotW, y(p), color, 2, dash);
    canvas.text(label, padL + plotW + 12, y(p) - 16, color, 2);
    canvas.text(fmtPrice(p, entry.symbol), padL + plotW + 12, y(p) + 4, MUTED, 2);
  };
  hLine(ann?.resistance, bannerColor || GOLD, 'RESISTANCE');
  hLine(ann?.support, bannerColor || BLUE, 'SUPPORT');
  for (const s of ann?.indicatorSeries || []) {
    const color = hexToRgb(s.color);
    let prev: { x: number; y: number } | null = null;
    s.values.forEach((v, i) => {
      if (v === null || !Number.isFinite(v) || i >= n) {
        prev = null;
        return;
      }
      const point = { x: x(i), y: y(v) };
      if (prev) canvas.line(prev.x, prev.y, point.x, point.y, color, 2);
      prev = point;
    });
  }
  if (ann?.trendline) {
    canvas.line(
      x(Math.min(ann.trendline.x1, n - 1)), y(ann.trendline.y1),
      x(Math.min(ann.trendline.x2, n - 1)), y(ann.trendline.y2),
      GOLD, 4
    );
  }
  if (ann?.pattern) {
    const pts = ann.pattern.points;
    for (let i = 1; i < pts.length; i++) {
      canvas.line(x(Math.min(pts[i - 1].x, n - 1)), y(pts[i - 1].y),
        x(Math.min(pts[i].x, n - 1)), y(pts[i].y), PURPLE, 4);
    }
  }
  const candleW = Math.max(4, Math.min(12, plotW / n - 2));
  candles.forEach((c, i) => {
    const color = c.close >= c.open ? GREEN : RED;
    canvas.line(x(i), y(c.high), x(i), y(c.low), color, 2);
    canvas.rect(
      x(i) - candleW / 2,
      y(Math.max(c.open, c.close)),
      candleW,
      Math.max(3, Math.abs(y(c.open) - y(c.close))),
      color
    );
  });
  if (!banner) hLine(entry.takeProfit, GREEN, 'TP', 0);
  hLine(entry.entryPrice, WHITE, banner ? 'HARGA SCAN' : 'ENTRY', 0);
  if (!banner) hLine(entry.stopLoss, RED, 'SL', 0);
  canvas.circle(x(Math.max(0, n - 2)), y(entry.entryPrice), 12, WHITE, 3);

  if (banner && bannerColor) {
    canvas.rect(0, 0, W, 64, bannerColor);
    canvas.text(
      banner === 'up' ? 'ARAH BACAAN: NAIK' : 'ARAH BACAAN: TURUN',
      24, 18, [255, 255, 255], 4
    );
    canvas.text('BUKAN AJAKAN BUY/SELL - AKUN DEMO', W - 470, 24, [255, 255, 255], 2);
  }
  canvas.text(
    banner
      ? `${entry.symbol} ${entry.timeframe} AKUN DEMO`
      : `${entry.symbol} ${entry.timeframe} ${entry.side} ${entry.executionMode === 'demo' ? 'DEMO' : 'REAL'}`,
    24, banner ? 84 : 20, WHITE, 3
  );
  canvas.text('MIRATRADE', W - 190, banner ? 84 : 20, GOLD, 3);
  canvas.text(
    `${entry.strategyName} - SKOR KUALITAS SINYAL ${entry.score}/100`,
    24, banner ? 116 : 52, GOLD, 2
  );
  const patternText = ann?.pattern
    ? `POLA: ${ann.pattern.name}`
    : 'POLA: TIDAK ADA POLA JELAS';
  canvas.text(patternText, 24, H - 58, ann?.pattern ? PURPLE : MUTED, 2);
  canvas.text(
    `TRENDLINE ${ann?.trendline ? ann.trendline.direction : '-'} - RISIKO $${entry.riskUsd.toFixed(2)} - LOT ${entry.lot}`,
    24, H - 32, MUTED, 2
  );
  const indicators = (ann?.indicatorSeries || []).map((s) => s.label).join(' ');
  if (indicators) canvas.text(indicators.slice(0, 52), W - 560, H - 32, MUTED, 2);
  return encodePng(canvas);
}

export function scannerSnapshotDataUrl(
  entry: ScannerJournalEntry,
  options?: ScannerSnapshotOptions
): string {
  const png = renderScannerSnapshotPng(entry, options);
  if (png.length > 2 * 1024 * 1024) throw new Error('Snapshot scanner terlalu besar.');
  return `data:image/png;base64,${png.toString('base64')}`;
}

// ---------------------------------------------------------------------------
// Snapshot Mira DayTrade Sprint 4: chart candle + Entry/SL/TP rencana yang
// dieksekusi di AKUN DEMO, untuk satu pesan gambar+caption WhatsApp grup
// pelanggan sendiri. Label demo + edukasi selalu tampil di gambar.
// ---------------------------------------------------------------------------

export interface DayTradeSnapshotInput {
  symbol?: string;
  side: 'BUY' | 'SELL';
  setupLabel: string;
  sessionLabel: string;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  lot: number;
  maxLossUsd: number;
  fillPrice?: number;
  accountKind?: 'demo' | 'real';
  candles: Array<{ open: number; high: number; low: number; close: number }>;
}

export function renderDayTradeSnapshotPng(input: DayTradeSnapshotInput): Buffer {
  const candles = (input.candles || []).filter((c) => c && c.close > 0).slice(-80);
  if (candles.length < 5) throw new Error('Candle snapshot DayTrade tidak cukup.');
  const W = 1080;
  const H = 720;
  const canvas = new Canvas(W, H);
  const padL = 24;
  const padR = 210;
  const padT = 150;
  const padB = 76;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = candles.length;
  const prices: number[] = [input.entry, input.stopLoss, input.takeProfit];
  if (input.fillPrice) prices.push(input.fillPrice);
  for (const c of candles) prices.push(c.high, c.low);
  const rawMin = Math.min(...prices);
  const rawMax = Math.max(...prices);
  const padPrice = Math.max((rawMax - rawMin) * 0.08, dayTradeSymbolSpec(input.symbol).point * 10);
  const minP = rawMin - padPrice;
  const maxP = rawMax + padPrice;
  const range = maxP - minP;
  const x = (i: number) => padL + (i / Math.max(1, n - 1)) * plotW;
  const y = (p: number) => padT + ((maxP - p) / range) * plotH;

  const real = input.accountKind === 'real';
  canvas.rect(0, 0, W, 64, real ? RED : GOLD);
  canvas.text(
    real ? 'MIRA DAYTRADE - AKUN REAL - UANG ASLI' : 'MIRA DAYTRADE - AKUN DEMO',
    24, 18, real ? [255, 255, 255] : [20, 16, 0], 4
  );
  canvas.text(
    `${input.symbol || 'XAUUSD'} ${input.side} - ${input.setupLabel} - SESI ${input.sessionLabel}`,
    24, 84, WHITE, 3
  );
  canvas.text('EDUKASI, BUKAN SARAN INVESTASI', 24, 116, GOLD, 2);
  canvas.text('MIRATRADE', W - 190, 84, GOLD, 3);

  for (const f of [0.25, 0.5, 0.75]) {
    canvas.line(padL, padT + plotH * f, padL + plotW, padT + plotH * f, GRID, 1);
  }
  const candleW = Math.max(4, Math.min(12, plotW / n - 2));
  candles.forEach((c, i) => {
    const color = c.close >= c.open ? GREEN : RED;
    canvas.line(x(i), y(c.high), x(i), y(c.low), color, 2);
    canvas.rect(
      x(i) - candleW / 2,
      y(Math.max(c.open, c.close)),
      candleW,
      Math.max(3, Math.abs(y(c.open) - y(c.close))),
      color
    );
  });
  const labelQueue: Array<{ p: number; color: RGB; label: string }> = [];
  const hLine = (p: number, color: RGB, label: string, dash = 0) => {
    canvas.line(padL, y(p), padL + plotW, y(p), color, 3, dash);
    labelQueue.push({ p, color, label });
  };
  const flushLabels = () => {
    const sorted = [...labelQueue].sort((a, b) => y(a.p) - y(b.p));
    let lastY = -Infinity;
    for (const item of sorted) {
      const ly = Math.max(y(item.p) - 16, lastY + 40);
      lastY = ly;
      canvas.text(item.label, padL + plotW + 12, ly, item.color, 2);
      canvas.text(fmtPrice(item.p, input.symbol), padL + plotW + 12, ly + 20, MUTED, 2);
    }
  };
  hLine(input.takeProfit, GREEN, 'TP');
  hLine(input.entry, WHITE, 'ENTRY');
  if (input.fillPrice && Math.abs(input.fillPrice - input.entry) > 0.005) {
    hLine(input.fillPrice, GOLD, 'TERISI', 8);
  }
  hLine(input.stopLoss, RED, 'SL');
  flushLabels();
  canvas.circle(x(n - 1), y(input.fillPrice || input.entry), 12, GOLD, 3);

  canvas.text(
    `LOT ${input.lot.toFixed(2)} - MAX RUGI $${input.maxLossUsd.toFixed(2)} - ${real ? 'AKUN REAL' : 'AKUN DEMO'}`,
    24, H - 58, WHITE, 2
  );
  canvas.text(
    real
      ? 'UANG ASLI BISA RUGI SAMPAI MAX LOSS - BUKAN JANJI PROFIT'
      : 'DEMO DULU, PAHAM DULU, BARU REAL - BUKAN JANJI PROFIT',
    24, H - 32, MUTED, 2
  );
  return encodePng(canvas);
}

export function dayTradeSnapshotDataUrl(input: DayTradeSnapshotInput): string {
  const png = renderDayTradeSnapshotPng(input);
  if (png.length > 2 * 1024 * 1024) throw new Error('Snapshot DayTrade terlalu besar.');
  return `data:image/png;base64,${png.toString('base64')}`;
}
