import {
  DEFAULT_BOT_CONFIG,
  type BotConfig,
  type SymbolCode,
} from '../types/trading.ts';
import { getMarketSessionStatus } from '../utils/marketHours.ts';
import {
  buildDefaultBotName,
  getPresetOverrides,
  pointsToAccountMoney,
} from './gridEngine.ts';

export interface BeginnerDemoPlan {
  config: BotConfig;
  symbol: SymbolCode;
  /** Alasan pair dipilih, untuk ditampilkan ke pengguna. */
  reasonId: string;
  reasonEn: string;
  /** Nilai uang TP/SL per order pada lot terpilih. */
  tpMoneyPerOrder: number;
  slMoneyPerOrder: number;
  /**
   * Perkiraan kerugian maksimum bila semua tingkat grid terbuka lalu
   * semuanya kena SL: tingkat x SL per order. Ini perkiraan kasar
   * (spread/slippage tidak dihitung), bukan janji batas pasti.
   */
  estimatedMaxLoss: number;
  /** Batas SL ekuitas dalam mata uang (persen x saldo demo). */
  equityStopMoney: number;
}

/**
 * Mode Pemula 1 ketuk: konfigurasi demo aman dari preset Konservatif
 * yang sudah ada, tanpa mengubah angka dasar preset.
 *
 * Pair: XAUUSD (emas) saat pasarnya buka — pair utama aplikasi dan
 * geraknya relatif mudah diikuti pemula. Saat pasar emas tutup
 * (akhir pekan/jeda harian), BTCUSDT karena kripto buka 24/7 sehingga
 * pemula tetap bisa melihat bot bekerja.
 *
 * Lot: 0,01 (lot terkecil yang diizinkan panel, sama dengan preset
 * Konservatif) berapa pun saldo demonya — tujuannya belajar, bukan
 * mengejar hasil. Tingkat grid 2 dan SL ekuitas 4% dari preset.
 */
export function buildBeginnerDemoPlan(
  demoBalance: number,
  nowMs: number = Date.now()
): BeginnerDemoPlan {
  const goldOpen = getMarketSessionStatus('XAUUSD', nowMs).isOpen;
  const symbol: SymbolCode = goldOpen ? 'XAUUSD' : 'BTCUSDT';

  const overrides = getPresetOverrides('CONSERVATIVE', symbol);
  const config: BotConfig = {
    ...DEFAULT_BOT_CONFIG,
    ...overrides,
    id: `cfg-beginner-${symbol.toLowerCase()}-${nowMs}`,
    botType: 'GRID',
    symbol,
    strategyMode: 'CONSERVATIVE',
    // Lot terkecil; preset konservatif sudah 0,01 — ditegaskan di sini
    // supaya mode pemula tidak pernah lebih besar dari itu.
    baseVolumeLot: 0.01,
    orderPerLevelLot: 0.01,
  };
  config.name = buildDefaultBotName(config, { executionMode: 'demo' });

  const tpMoneyPerOrder = pointsToAccountMoney(
    symbol,
    config.takeProfitPoints,
    config.orderPerLevelLot
  );
  const slMoneyPerOrder = pointsToAccountMoney(
    symbol,
    config.stopLossPoints,
    config.orderPerLevelLot
  );
  const estimatedMaxLoss = slMoneyPerOrder * config.gridLevels;
  const equityStopMoney =
    Math.max(0, demoBalance) * (config.stopLossPercent / 100);

  return {
    config,
    symbol,
    reasonId: goldOpen
      ? 'Emas (XAUUSD) dipilih karena pasarnya sedang buka dan geraknya mudah diikuti untuk belajar.'
      : 'Pasar emas sedang tutup, jadi dipilih BTCUSDT yang buka 24/7 supaya bot tetap bisa berjalan.',
    reasonEn: goldOpen
      ? 'Gold (XAUUSD) is chosen because its market is open and its moves are easy to follow while learning.'
      : 'The gold market is closed, so BTCUSDT is chosen because crypto trades 24/7 and the bot can still run.',
    tpMoneyPerOrder,
    slMoneyPerOrder,
    estimatedMaxLoss,
    equityStopMoney,
  };
}
