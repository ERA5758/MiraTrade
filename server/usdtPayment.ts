/**
 * Pembayaran langganan MiraTrade via USDT untuk pasar luar negeri
 * (keputusan pengguna 2 Jan 2027 malam: Advanced $39, Pro $69).
 *
 * Pola sama dengan QRIS GoPay Merchant: invoice nominal unik, server
 * memantau pembayaran masuk (polling blockchain dari backend Railway,
 * tidak bergantung tab pengguna), langganan aktif dari status PAID.
 * Bedanya nominal unik di belakang koma: harga + kode/100000 USDT
 * (5 digit desimal), mis. 39.00123 USDT.
 *
 * Jaringan yang diterima:
 * - BEP20 (BNB Smart Chain), USDT Binance-Peg 18 desimal,
 *   kontrak 0x55d398326f99059fF775485246999027B3197955.
 *   Deteksi eth_getLogs Transfer ke alamat penerima via RPC publik,
 *   hanya blok dengan >= 3 konfirmasi yang dilunaskan.
 * - TRC20 (Tron), USDT 6 desimal,
 *   kontrak TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t.
 *   Deteksi TronGrid API publik only_confirmed (solidified).
 * USDT ERC20 (Ethereum) yang nyasar ke alamat 0x yang sama dipantau
 * juga sebatas ditandai review manual, TIDAK pernah melunaskan.
 *
 * Pelunasan otomatis HANYA bila nominal persis sama, jaringan dan
 * kontrak benar, alamat tujuan benar, waktu transfer sebelum invoice
 * kedaluwarsa, dan tx hash belum pernah dipakai invoice lain.
 * Kurang/lebih/kedaluwarsa/jaringan salah -> review manual admin.
 *
 * Alamat penerima wallet khusus MiraTrade milik pengguna (publik).
 * Bisa diganti superadmin dari panel admin (tersimpan di volume)
 * atau env USDT_BEP20_ADDRESS / USDT_TRC20_ADDRESS (env menang).
 * Seed phrase/private key tidak pernah ada di server.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export type UsdtNetwork = 'BEP20' | 'TRC20';
export type UsdtPlanId = 'BASIC' | 'ADVANCED' | 'PRO';
export type UsdtBillingCycle = '1M' | '12M';
export type UsdtInvoiceStatus = 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED' | 'REVIEW';

/** Harga internasional USD dikunci pengguna 2 Jan 2027. Tahunan bayar 10 bulan. */
export const USDT_PLAN_PRICING_USD: Record<UsdtPlanId, Record<UsdtBillingCycle, number>> = {
  BASIC: { '1M': 19, '12M': 190 },
  ADVANCED: { '1M': 39, '12M': 390 },
  PRO: { '1M': 69, '12M': 690 },
};

/** Invoice tes superadmin: 1 USDT + kode unik, tidak mengaktifkan langganan. */
export const USDT_TEST_BASE_USD = 1;

export const USDT_INVOICE_TTL_MS = 60 * 60_000;
/** Transfer sesaat sebelum invoice dibuat tetap diterima (jam blockchain). */
export const USDT_MATCH_EARLY_MS = 2 * 60_000;
/** Invoice kedaluwarsa tetap dipantau sekian lama untuk review manual. */
export const USDT_REVIEW_WATCH_MS = 24 * 60 * 60_000;

export const USDT_BEP20_CONTRACT = '0x55d398326f99059fF775485246999027B3197955';
export const USDT_TRC20_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
export const USDT_ERC20_CONTRACT = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
export const USDT_DECIMALS: Record<UsdtNetwork | 'ERC20', number> = {
  BEP20: 18,
  TRC20: 6,
  ERC20: 6,
};

export const USDT_DEFAULT_BEP20_ADDRESS = '0x66ef0FDdbbd27023B88692cd433Bd5D771FbB736';
export const USDT_DEFAULT_TRC20_ADDRESS = 'TLd6aUuNArSAAi9BmHmM8oRaCUbBfkUp3M';

export const TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

export interface UsdtInvoiceRecord {
  transactionId: string;
  externalId: string;
  uid: string;
  uidTag: string;
  userEmail: string;
  planId: UsdtPlanId;
  billingCycle: UsdtBillingCycle;
  kind: 'subscription' | 'test' | 'autopilot_topup';
  /** Kind autopilot_topup: jumlah keputusan Astra yang dikreditkan saat lunas. */
  topupDecisions?: number;
  network: UsdtNetwork;
  /** Harga paket USD sebelum kode unik. */
  baseAmountUsd: number;
  uniqueCode: number;
  /** Nominal persis yang harus dibayar, teks 5 desimal mis. "39.00123". */
  amountUsdt: string;
  /** Nominal dalam satuan terkecil kontrak (string BigInt). */
  amountBaseUnits: string;
  address: string;
  status: UsdtInvoiceStatus;
  createdAtMs: number;
  expiresAtMs: number;
  paidAtMs?: number;
  activeUntilMs?: number;
  txHash?: string;
  paidVia?: 'USDT_BEP20' | 'USDT_TRC20' | 'ADMIN_MANUAL';
  /** Alasan masuk review manual (kurang/lebih/kedaluwarsa/jaringan salah). */
  reviewReason?: string;
  reviewTxHash?: string;
  reviewAmountUsdt?: string;
  reviewNetwork?: string;
  adminNote?: string;
  reviewedByEmail?: string;
}

/** Transfer masuk ke wallet yang tidak melunaskan invoice mana pun. */
export interface UsdtReviewTransfer {
  id: string;
  network: UsdtNetwork | 'ERC20';
  txHash: string;
  fromAddress: string;
  /** Nominal USDT terbaca (teks desimal). */
  amountUsdt: string;
  timeMs: number;
  reason: string;
  seenAtMs: number;
}

export interface UsdtTransfer {
  network: UsdtNetwork | 'ERC20';
  txHash: string;
  fromAddress: string;
  toAddress: string;
  /** Satuan terkecil kontrak. */
  valueBaseUnits: bigint;
  timeMs: number;
  blockNumber?: number;
}

export function isValidBep20Address(address: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(String(address || '').trim());
}

export function isValidTrc20Address(address: string): boolean {
  return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(String(address || '').trim());
}

/** Harga + kode unik -> teks USDT 5 desimal. Kode 1..99999. */
export function usdtAmountText(baseAmountUsd: number, uniqueCode: number): string {
  const scaled = Math.round(baseAmountUsd) * 100_000 + uniqueCode;
  const whole = Math.floor(scaled / 100_000);
  const frac = String(scaled % 100_000).padStart(5, '0');
  return `${whole}.${frac}`;
}

/** Teks USDT 5 desimal -> satuan terkecil kontrak jaringan. */
export function usdtAmountBaseUnits(amountText: string, network: UsdtNetwork): bigint {
  const [whole, frac = ''] = amountText.split('.');
  const scaled5 = BigInt(whole) * 100_000n + BigInt((frac + '00000').slice(0, 5));
  const decimals = USDT_DECIMALS[network];
  // scaled5 = USDT * 1e5; base units = USDT * 10^decimals.
  return scaled5 * 10n ** BigInt(decimals - 5);
}

/** Satuan terkecil -> teks USDT (desimal dipangkas seperlunya). */
export function baseUnitsToUsdtText(value: bigint, network: UsdtNetwork | 'ERC20'): string {
  const decimals = USDT_DECIMALS[network];
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const frac = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/**
 * Pilih kode unik 1..99999 yang nominalnya belum dipakai invoice aktif
 * jaringan yang sama. rng bisa disuntik untuk tes.
 */
export function pickUsdtUniqueCode(
  baseAmountUsd: number,
  activeAmountTexts: Set<string>,
  rng: () => number = Math.random
): { uniqueCode: number; amountUsdt: string } | null {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const uniqueCode = 1 + Math.floor(rng() * 99_999);
    const amountUsdt = usdtAmountText(baseAmountUsd, uniqueCode);
    if (!activeAmountTexts.has(amountUsdt)) return { uniqueCode, amountUsdt };
  }
  // Deterministik bila acak selalu tabrakan.
  for (let uniqueCode = 1; uniqueCode <= 99_999; uniqueCode += 1) {
    const amountUsdt = usdtAmountText(baseAmountUsd, uniqueCode);
    if (!activeAmountTexts.has(amountUsdt)) return { uniqueCode, amountUsdt };
  }
  return null;
}

export type UsdtMatchVerdict =
  | { kind: 'exact' }
  | { kind: 'review'; reason: string }
  | { kind: 'ignore' };

/**
 * Nilai satu transfer terhadap satu invoice. Exact hanya bila jaringan,
 * alamat tujuan, dan nominal persis sama dan waktu transfer dalam masa
 * berlaku invoice. Nominal menyentuh harga dasar yang sama tetapi tidak
 * persis (kurang/lebih/tanpa kode) -> review. Di luar itu abaikan.
 */
export function classifyTransferForInvoice(
  inv: UsdtInvoiceRecord,
  transfer: UsdtTransfer
): UsdtMatchVerdict {
  if (transfer.network !== inv.network) {
    // Jaringan salah hanya relevan bila nominalnya menyentuh harga invoice.
    const wrongText = baseUnitsToUsdtText(transfer.valueBaseUnits, transfer.network);
    if (Math.floor(Number(wrongText)) === inv.baseAmountUsd) {
      return {
        kind: 'review',
        reason: `Transfer ${wrongText} USDT masuk lewat jaringan ${transfer.network}, invoice meminta ${inv.network}.`,
      };
    }
    return { kind: 'ignore' };
  }
  if (transfer.toAddress.toLowerCase() !== inv.address.toLowerCase()) {
    return { kind: 'ignore' };
  }
  if (transfer.timeMs < inv.createdAtMs - USDT_MATCH_EARLY_MS) return { kind: 'ignore' };
  const expected = BigInt(inv.amountBaseUnits);
  if (transfer.valueBaseUnits === expected) {
    if (transfer.timeMs > inv.expiresAtMs) {
      return {
        kind: 'review',
        reason: 'Nominal persis tetapi transfer sesudah invoice kedaluwarsa.',
      };
    }
    return { kind: 'exact' };
  }
  const gotText = baseUnitsToUsdtText(transfer.valueBaseUnits, transfer.network);
  if (Math.floor(Number(gotText)) === inv.baseAmountUsd) {
    return {
      kind: 'review',
      reason:
        transfer.valueBaseUnits < expected
          ? `Pembayaran kurang: masuk ${gotText} USDT, invoice ${inv.amountUsdt} USDT.`
          : `Pembayaran tidak persis: masuk ${gotText} USDT, invoice ${inv.amountUsdt} USDT.`,
    };
  }
  return { kind: 'ignore' };
}

// ---------------------------------------------------------------------------
// Parser respons RPC / TronGrid (diuji dengan fixture)
// ---------------------------------------------------------------------------

export interface EvmLog {
  address?: string;
  topics?: string[];
  data?: string;
  blockNumber?: string;
  transactionHash?: string;
}

function topicToAddress(topic: string): string {
  const hex = String(topic || '').replace(/^0x/i, '');
  return `0x${hex.slice(-40)}`;
}

export function addressToTopic(address: string): string {
  return `0x${'0'.repeat(24)}${address.replace(/^0x/i, '').toLowerCase()}`;
}

/** Parse eth_getLogs Transfer USDT ke alamat penerima. */
export function parseEvmTransferLogs(
  logs: unknown,
  network: 'BEP20' | 'ERC20',
  contract: string,
  receiveAddress: string,
  blockTimeMs: (blockNumber: number) => number
): UsdtTransfer[] {
  if (!Array.isArray(logs)) return [];
  const out: UsdtTransfer[] = [];
  for (const raw of logs as EvmLog[]) {
    if (!raw || typeof raw !== 'object') continue;
    if (String(raw.address || '').toLowerCase() !== contract.toLowerCase()) continue;
    const topics = Array.isArray(raw.topics) ? raw.topics : [];
    if (String(topics[0] || '').toLowerCase() !== TRANSFER_TOPIC) continue;
    if (topics.length < 3) continue;
    const to = topicToAddress(String(topics[2]));
    if (to.toLowerCase() !== receiveAddress.toLowerCase()) continue;
    const from = topicToAddress(String(topics[1]));
    let value: bigint;
    try {
      value = BigInt(String(raw.data || '0x0'));
    } catch {
      continue;
    }
    const blockNumber = Number(BigInt(String(raw.blockNumber || '0x0')));
    out.push({
      network,
      txHash: String(raw.transactionHash || ''),
      fromAddress: from,
      toAddress: to,
      valueBaseUnits: value,
      timeMs: blockTimeMs(blockNumber),
      blockNumber,
    });
  }
  return out;
}

interface TronGridTrc20Row {
  transaction_id?: string;
  token_info?: { address?: string; decimals?: number; symbol?: string };
  block_timestamp?: number;
  from?: string;
  to?: string;
  value?: string;
  type?: string;
}

/** Parse respons TronGrid /v1/accounts/{addr}/transactions/trc20. */
export function parseTronGridTransfers(
  payload: unknown,
  receiveAddress: string
): UsdtTransfer[] {
  const rows = (payload as { data?: TronGridTrc20Row[] })?.data;
  if (!Array.isArray(rows)) return [];
  const out: UsdtTransfer[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    if (String(row.token_info?.address || '') !== USDT_TRC20_CONTRACT) continue;
    if (String(row.to || '') !== receiveAddress) continue;
    if (row.type && row.type !== 'Transfer') continue;
    let value: bigint;
    try {
      value = BigInt(String(row.value || '0'));
    } catch {
      continue;
    }
    out.push({
      network: 'TRC20',
      txHash: String(row.transaction_id || ''),
      fromAddress: String(row.from || ''),
      toAddress: String(row.to || ''),
      valueBaseUnits: value,
      timeMs: Number(row.block_timestamp || 0),
    });
  }
  return out;
}

interface RoutescanTokentxRow {
  hash?: string;
  from?: string;
  to?: string;
  value?: string;
  contractAddress?: string;
  timeStamp?: string;
  confirmations?: string;
  blockNumber?: string;
}

/**
 * Parse Routescan tokentx (Etherscan-compatible, tanpa API key) untuk
 * memantau USDT ERC20 yang nyasar ke alamat BEP20. Hanya transfer
 * dengan >= 3 konfirmasi yang dikembalikan.
 */
export function parseRoutescanTransfers(
  payload: unknown,
  receiveAddress: string
): UsdtTransfer[] {
  const rows = (payload as { result?: RoutescanTokentxRow[] })?.result;
  if (!Array.isArray(rows)) return [];
  const out: UsdtTransfer[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    if (String(row.contractAddress || '').toLowerCase() !== USDT_ERC20_CONTRACT.toLowerCase()) continue;
    if (String(row.to || '').toLowerCase() !== receiveAddress.toLowerCase()) continue;
    if (Number(row.confirmations || 0) < 3) continue;
    let value: bigint;
    try {
      value = BigInt(String(row.value || '0'));
    } catch {
      continue;
    }
    out.push({
      network: 'ERC20',
      txHash: String(row.hash || ''),
      fromAddress: String(row.from || ''),
      toAddress: String(row.to || ''),
      valueBaseUnits: value,
      timeMs: Number(row.timeStamp || 0) * 1000,
      blockNumber: Number(row.blockNumber || 0) || undefined,
    });
  }
  return out;
}

export function usdtExplorerTxUrl(network: UsdtNetwork | 'ERC20', txHash: string): string {
  if (network === 'BEP20') return `https://bscscan.com/tx/${txHash}`;
  if (network === 'TRC20') return `https://tronscan.org/#/transaction/${txHash}`;
  return `https://etherscan.io/tx/${txHash}`;
}

// ---------------------------------------------------------------------------
// Penyimpanan invoice persisten (volume Railway, mode 600)
// ---------------------------------------------------------------------------

interface UsdtStoreFile {
  schema: 1;
  invoices: UsdtInvoiceRecord[];
  claimedTxHashes: string[];
  reviewTransfers: UsdtReviewTransfer[];
  addresses: { bep20: string; trc20: string };
  /** Kursor blok terakhir yang sudah dipindai per rantai EVM. */
  evmCursors: { BEP20: number; ERC20: number };
}

export class UsdtInvoiceStore {
  private invoices = new Map<string, UsdtInvoiceRecord>();
  private claimedTxHashes = new Set<string>();
  private reviewTransfers: UsdtReviewTransfer[] = [];
  private addresses = {
    bep20: USDT_DEFAULT_BEP20_ADDRESS,
    trc20: USDT_DEFAULT_TRC20_ADDRESS,
  };
  evmCursors = { BEP20: 0, ERC20: 0 };
  private readonly filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'usdt-invoices.json');
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as UsdtStoreFile;
      for (const inv of parsed.invoices || []) {
        if (inv && inv.transactionId) this.invoices.set(inv.transactionId, inv);
      }
      for (const hash of parsed.claimedTxHashes || []) {
        this.claimedTxHashes.add(String(hash).toLowerCase());
      }
      this.reviewTransfers = Array.isArray(parsed.reviewTransfers)
        ? parsed.reviewTransfers.slice(-200)
        : [];
      if (parsed.addresses) {
        if (isValidBep20Address(parsed.addresses.bep20)) {
          this.addresses.bep20 = parsed.addresses.bep20;
        }
        if (isValidTrc20Address(parsed.addresses.trc20)) {
          this.addresses.trc20 = parsed.addresses.trc20;
        }
      }
      if (parsed.evmCursors) {
        this.evmCursors = {
          BEP20: Number(parsed.evmCursors.BEP20) || 0,
          ERC20: Number(parsed.evmCursors.ERC20) || 0,
        };
      }
    } catch {
      // File rusak tidak boleh menjatuhkan server.
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp-${process.pid}`;
      const data: UsdtStoreFile = {
        schema: 1,
        invoices: [...this.invoices.values()].slice(-500),
        claimedTxHashes: [...this.claimedTxHashes].slice(-2000),
        reviewTransfers: this.reviewTransfers.slice(-200),
        addresses: this.addresses,
        evmCursors: this.evmCursors,
      };
      fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Kegagalan simpan tidak membatalkan pembayaran yang sudah cocok.
    }
  }

  /** Alamat penerima efektif: env menang atas settings panel admin. */
  receiveAddresses(env: NodeJS.ProcessEnv = process.env): {
    bep20: string;
    trc20: string;
    bep20Source: 'env' | 'settings';
    trc20Source: 'env' | 'settings';
  } {
    const envBep = String(env.USDT_BEP20_ADDRESS || '').trim();
    const envTrc = String(env.USDT_TRC20_ADDRESS || '').trim();
    return {
      bep20: isValidBep20Address(envBep) ? envBep : this.addresses.bep20,
      trc20: isValidTrc20Address(envTrc) ? envTrc : this.addresses.trc20,
      bep20Source: isValidBep20Address(envBep) ? 'env' : 'settings',
      trc20Source: isValidTrc20Address(envTrc) ? 'env' : 'settings',
    };
  }

  setAddresses(bep20: string, trc20: string): { ok: boolean; error?: string } {
    if (!isValidBep20Address(bep20)) return { ok: false, error: 'Alamat BEP20 tidak valid.' };
    if (!isValidTrc20Address(trc20)) return { ok: false, error: 'Alamat TRC20 tidak valid.' };
    this.addresses = { bep20: bep20.trim(), trc20: trc20.trim() };
    this.persist();
    return { ok: true };
  }

  create(invoice: UsdtInvoiceRecord): UsdtInvoiceRecord {
    this.invoices.set(invoice.transactionId, invoice);
    this.persist();
    return invoice;
  }

  get(transactionId: string): UsdtInvoiceRecord | null {
    return this.invoices.get(transactionId) || null;
  }

  list(limit = 100): UsdtInvoiceRecord[] {
    return [...this.invoices.values()]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, limit);
  }

  listForUid(uid: string, limit = 25): UsdtInvoiceRecord[] {
    return this.list(500).filter((inv) => inv.uid === uid).slice(0, limit);
  }

  reviewTransferList(limit = 100): UsdtReviewTransfer[] {
    return [...this.reviewTransfers].sort((a, b) => b.seenAtMs - a.seenAtMs).slice(0, limit);
  }

  /** Nominal invoice aktif (menunggu/review) per jaringan, untuk kode unik. */
  activeAmountTexts(network: UsdtNetwork, nowMs = Date.now()): Set<string> {
    const used = new Set<string>();
    for (const inv of this.invoices.values()) {
      if (
        inv.network === network &&
        (inv.status === 'PENDING' || inv.status === 'REVIEW') &&
        inv.expiresAtMs + USDT_REVIEW_WATCH_MS > nowMs
      ) {
        used.add(inv.amountUsdt);
      }
    }
    return used;
  }

  /** Invoice yang masih perlu dipantau blockchain. */
  watchInvoices(nowMs = Date.now()): UsdtInvoiceRecord[] {
    return [...this.invoices.values()].filter(
      (inv) =>
        (inv.status === 'PENDING' && inv.expiresAtMs + USDT_REVIEW_WATCH_MS > nowMs) ||
        (inv.status === 'EXPIRED' && inv.expiresAtMs + USDT_REVIEW_WATCH_MS > nowMs)
    );
  }

  expireStale(nowMs = Date.now()): number {
    let changed = 0;
    for (const inv of this.invoices.values()) {
      if (inv.status === 'PENDING' && inv.expiresAtMs <= nowMs) {
        inv.status = 'EXPIRED';
        changed += 1;
      }
    }
    if (changed > 0) this.persist();
    return changed;
  }

  isTxClaimed(txHash: string): boolean {
    return this.claimedTxHashes.has(String(txHash || '').toLowerCase());
  }

  /**
   * Terapkan satu transfer terkonfirmasi ke store. Mengembalikan invoice
   * yang lunas / masuk review, atau null. Tx hash yang sudah diklaim
   * tidak pernah dipakai dua kali.
   */
  applyTransfer(
    transfer: UsdtTransfer,
    activeUntilFor: (inv: UsdtInvoiceRecord, paidAtMs: number) => number | null,
    nowMs = Date.now()
  ): UsdtInvoiceRecord | null {
    const txKey = String(transfer.txHash || '').toLowerCase();
    if (!txKey || this.claimedTxHashes.has(txKey)) return null;
    const candidates = this.watchInvoices(nowMs)
      .filter((inv) => inv.status === 'PENDING' || inv.status === 'EXPIRED')
      .sort((a, b) => a.createdAtMs - b.createdAtMs);

    // Cocok persis menang atas review invoice lain.
    for (const inv of candidates) {
      if (inv.status !== 'PENDING' && inv.status !== 'EXPIRED') continue;
      const verdict = classifyTransferForInvoice(inv, transfer);
      if (verdict.kind !== 'exact') continue;
      // Invoice yang sudah ditandai EXPIRED oleh jam server tetapi
      // transfernya sebelum kedaluwarsa tetap lunas (deteksi telat).
      inv.status = 'PAID';
      inv.paidAtMs = transfer.timeMs || nowMs;
      inv.txHash = transfer.txHash;
      inv.paidVia = inv.network === 'BEP20' ? 'USDT_BEP20' : 'USDT_TRC20';
      const activeUntilMs = activeUntilFor(inv, inv.paidAtMs);
      if (activeUntilMs) inv.activeUntilMs = activeUntilMs;
      this.claimedTxHashes.add(txKey);
      this.persist();
      return inv;
    }

    for (const inv of candidates) {
      const verdict = classifyTransferForInvoice(inv, transfer);
      if (verdict.kind !== 'review') continue;
      if (inv.status === 'PENDING' || inv.status === 'EXPIRED') {
        inv.status = 'REVIEW';
        inv.reviewReason = verdict.reason;
        inv.reviewTxHash = transfer.txHash;
        inv.reviewAmountUsdt = baseUnitsToUsdtText(transfer.valueBaseUnits, transfer.network);
        inv.reviewNetwork = transfer.network;
        this.claimedTxHashes.add(txKey);
        this.persist();
        return inv;
      }
    }

    // Transfer masuk tanpa invoice cocok: catat untuk review admin,
    // hanya bila ada invoice yang sedang dipantau (hindari sampah lama).
    if (candidates.length > 0 && transfer.timeMs >= nowMs - USDT_REVIEW_WATCH_MS) {
      const already = this.reviewTransfers.some(
        (r) => r.txHash.toLowerCase() === txKey
      );
      if (!already) {
        this.reviewTransfers.push({
          id: `usdt-review-${randomUUID()}`,
          network: transfer.network,
          txHash: transfer.txHash,
          fromAddress: transfer.fromAddress,
          amountUsdt: baseUnitsToUsdtText(transfer.valueBaseUnits, transfer.network),
          timeMs: transfer.timeMs,
          reason:
            transfer.network === 'ERC20'
              ? 'USDT masuk lewat jaringan ERC20 (Ethereum), yang diterima hanya BEP20/TRC20.'
              : 'Transfer USDT masuk tanpa invoice nominal persis yang cocok.',
          seenAtMs: nowMs,
        });
        this.claimedTxHashes.add(txKey);
        this.persist();
      }
    }
    return null;
  }

  /** Setujui manual oleh admin (kasus review / deteksi gagal). */
  approveByAdmin(
    transactionId: string,
    adminEmail: string,
    note: string,
    activeUntilMs: number | null,
    nowMs = Date.now()
  ): UsdtInvoiceRecord | null {
    const inv = this.invoices.get(transactionId);
    if (!inv || inv.status === 'PAID') return null;
    inv.status = 'PAID';
    inv.paidAtMs = nowMs;
    inv.paidVia = 'ADMIN_MANUAL';
    if (!inv.txHash && inv.reviewTxHash) inv.txHash = inv.reviewTxHash;
    if (inv.txHash) this.claimedTxHashes.add(inv.txHash.toLowerCase());
    inv.adminNote = String(note || '').slice(0, 300);
    inv.reviewedByEmail = adminEmail;
    if (activeUntilMs) inv.activeUntilMs = activeUntilMs;
    this.persist();
    return inv;
  }

  markFailed(transactionId: string): UsdtInvoiceRecord | null {
    const inv = this.invoices.get(transactionId);
    if (!inv || inv.status !== 'PENDING') return null;
    inv.status = 'FAILED';
    this.persist();
    return inv;
  }

  saveCursors(): void {
    this.persist();
  }
}

export function newUsdtTransactionId(): string {
  return `usdt-${randomUUID()}`;
}
