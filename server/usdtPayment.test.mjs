import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addressToTopic,
  baseUnitsToUsdtText,
  classifyTransferForInvoice,
  isValidBep20Address,
  isValidTrc20Address,
  parseEvmTransferLogs,
  parseRoutescanTransfers,
  parseTronGridTransfers,
  pickUsdtUniqueCode,
  TRANSFER_TOPIC,
  USDT_BEP20_CONTRACT,
  USDT_ERC20_CONTRACT,
  USDT_DEFAULT_BEP20_ADDRESS,
  USDT_DEFAULT_TRC20_ADDRESS,
  USDT_PLAN_PRICING_USD,
  USDT_TRC20_CONTRACT,
  usdtAmountBaseUnits,
  usdtAmountText,
  UsdtInvoiceStore,
} from './usdtPayment.ts';

// Checkout USDT pasar luar negeri (keputusan pengguna 2 Jan 2027:
// Basic $19, Advanced $39, Pro $69, tahunan bayar 10 bulan).

assert.deepEqual(USDT_PLAN_PRICING_USD, {
  BASIC: { '1M': 19, '12M': 190 },
  ADVANCED: { '1M': 39, '12M': 390 },
  PRO: { '1M': 69, '12M': 690 },
});
assert.ok(isValidBep20Address(USDT_DEFAULT_BEP20_ADDRESS));
assert.ok(isValidTrc20Address(USDT_DEFAULT_TRC20_ADDRESS));
assert.equal(isValidBep20Address('0x123'), false);
assert.equal(isValidTrc20Address('TLd6aUuNArSAAi9BmHmM8oRaCUbBfkUp3'), false);

// --- Nominal unik di belakang koma ---
assert.equal(usdtAmountText(39, 123), '39.00123');
assert.equal(usdtAmountText(69, 99999), '69.99999');
assert.equal(usdtAmountText(1, 7), '1.00007');
// BEP20 USDT 18 desimal, TRC20 6 desimal.
assert.equal(usdtAmountBaseUnits('39.00123', 'BEP20'), 39001230000000000000n);
assert.equal(usdtAmountBaseUnits('39.00123', 'TRC20'), 39001230n);
assert.equal(baseUnitsToUsdtText(39001230000000000000n, 'BEP20'), '39.00123');
assert.equal(baseUnitsToUsdtText(39000000n, 'TRC20'), '39');

const picked = pickUsdtUniqueCode(39, new Set(['39.00001']), () => 0);
assert.equal(picked.amountUsdt, '39.00002', 'kode tabrakan digeser deterministik');

// --- Fixture invoice ---
const t0 = Date.UTC(2027, 0, 2, 15, 0);
function makeInvoice(overrides = {}) {
  return {
    transactionId: 'usdt-test-1',
    externalId: 'MIRA-TEST',
    uid: 'u1',
    uidTag: 'TEST',
    userEmail: 'user@example.com',
    planId: 'ADVANCED',
    billingCycle: '1M',
    kind: 'subscription',
    network: 'BEP20',
    baseAmountUsd: 39,
    uniqueCode: 123,
    amountUsdt: '39.00123',
    amountBaseUnits: usdtAmountBaseUnits('39.00123', 'BEP20').toString(),
    address: USDT_DEFAULT_BEP20_ADDRESS,
    status: 'PENDING',
    createdAtMs: t0,
    expiresAtMs: t0 + 60 * 60_000,
    ...overrides,
  };
}
function makeTransfer(overrides = {}) {
  return {
    network: 'BEP20',
    txHash: '0xaaa111',
    fromAddress: '0x1111111111111111111111111111111111111111',
    toAddress: USDT_DEFAULT_BEP20_ADDRESS,
    valueBaseUnits: usdtAmountBaseUnits('39.00123', 'BEP20'),
    timeMs: t0 + 5 * 60_000,
    ...overrides,
  };
}

// --- Pencocokan persis vs review ---
assert.equal(classifyTransferForInvoice(makeInvoice(), makeTransfer()).kind, 'exact');
assert.equal(
  classifyTransferForInvoice(
    makeInvoice(),
    makeTransfer({ valueBaseUnits: usdtAmountBaseUnits('39.00000', 'BEP20') })
  ).kind,
  'review',
  'tanpa kode unik masuk review, bukan lunas'
);
assert.equal(
  classifyTransferForInvoice(
    makeInvoice(),
    makeTransfer({ valueBaseUnits: usdtAmountBaseUnits('38.00123', 'BEP20') })
  ).kind,
  'ignore',
  'nominal jauh dari harga invoice diabaikan untuk invoice ini'
);
assert.equal(
  classifyTransferForInvoice(
    makeInvoice(),
    makeTransfer({ timeMs: t0 + 61 * 60_000 })
  ).kind,
  'review',
  'persis tetapi sesudah kedaluwarsa masuk review'
);
assert.equal(
  classifyTransferForInvoice(
    makeInvoice(),
    makeTransfer({
      network: 'ERC20',
      valueBaseUnits: usdtAmountBaseUnits('39.00123', 'TRC20'),
    })
  ).kind,
  'review',
  'jaringan salah (ERC20) masuk review'
);
assert.equal(
  classifyTransferForInvoice(
    makeInvoice(),
    makeTransfer({ toAddress: '0x2222222222222222222222222222222222222222' })
  ).kind,
  'ignore'
);

// --- Parser eth_getLogs BSC (fixture) ---
const sender = '0x1111111111111111111111111111111111111111';
const logs = [
  {
    address: USDT_BEP20_CONTRACT,
    topics: [TRANSFER_TOPIC, addressToTopic(sender), addressToTopic(USDT_DEFAULT_BEP20_ADDRESS)],
    data: `0x${usdtAmountBaseUnits('39.00123', 'BEP20').toString(16)}`,
    blockNumber: '0x2a',
    transactionHash: '0xbsc123',
  },
  {
    // Kontrak lain: harus disaring.
    address: '0x0000000000000000000000000000000000000001',
    topics: [TRANSFER_TOPIC, addressToTopic(sender), addressToTopic(USDT_DEFAULT_BEP20_ADDRESS)],
    data: '0x1',
    blockNumber: '0x2a',
    transactionHash: '0xother',
  },
  {
    // Tujuan lain: harus disaring.
    address: USDT_BEP20_CONTRACT,
    topics: [
      TRANSFER_TOPIC,
      addressToTopic(sender),
      addressToTopic('0x2222222222222222222222222222222222222222'),
    ],
    data: '0x1',
    blockNumber: '0x2b',
    transactionHash: '0xelsewhere',
  },
];
const bscTransfers = parseEvmTransferLogs(
  logs,
  'BEP20',
  USDT_BEP20_CONTRACT,
  USDT_DEFAULT_BEP20_ADDRESS,
  (block) => t0 + block * 1000
);
assert.equal(bscTransfers.length, 1);
assert.equal(bscTransfers[0].txHash, '0xbsc123');
assert.equal(bscTransfers[0].valueBaseUnits, usdtAmountBaseUnits('39.00123', 'BEP20'));
assert.equal(bscTransfers[0].timeMs, t0 + 42_000);

// --- Parser TronGrid (fixture) ---
const tronPayload = {
  data: [
    {
      transaction_id: 'tronabc123',
      token_info: { address: USDT_TRC20_CONTRACT, decimals: 6, symbol: 'USDT' },
      block_timestamp: t0 + 60_000,
      from: 'TSenderAddress1111111111111111111',
      to: USDT_DEFAULT_TRC20_ADDRESS,
      value: '69004560',
      type: 'Transfer',
    },
    {
      transaction_id: 'tronwrongtoken',
      token_info: { address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6x', decimals: 6 },
      block_timestamp: t0 + 60_000,
      from: 'TSenderAddress1111111111111111111',
      to: USDT_DEFAULT_TRC20_ADDRESS,
      value: '69004560',
      type: 'Transfer',
    },
  ],
};
const tronTransfers = parseTronGridTransfers(tronPayload, USDT_DEFAULT_TRC20_ADDRESS);
assert.equal(tronTransfers.length, 1);
assert.equal(tronTransfers[0].valueBaseUnits, 69004560n);
assert.equal(baseUnitsToUsdtText(tronTransfers[0].valueBaseUnits, 'TRC20'), '69.00456');

// --- Parser Routescan ERC20 salah jaringan (fixture) ---
const routescanTransfers = parseRoutescanTransfers(
  {
    status: '1',
    result: [
      {
        hash: '0xerc123',
        from: sender,
        to: USDT_DEFAULT_BEP20_ADDRESS,
        value: '39001230',
        contractAddress: USDT_ERC20_CONTRACT,
        timeStamp: String(Math.floor(t0 / 1000)),
        confirmations: '12',
        blockNumber: '19000000',
      },
      {
        hash: '0xerc-unconfirmed',
        from: sender,
        to: USDT_DEFAULT_BEP20_ADDRESS,
        value: '39001230',
        contractAddress: USDT_ERC20_CONTRACT,
        timeStamp: String(Math.floor(t0 / 1000)),
        confirmations: '1',
        blockNumber: '19000001',
      },
    ],
  },
  USDT_DEFAULT_BEP20_ADDRESS
);
assert.equal(routescanTransfers.length, 1, 'hanya >= 3 konfirmasi');
assert.equal(routescanTransfers[0].network, 'ERC20');

// --- Store: lunas sekali, tx ganda ditolak, perpanjangan menumpuk ---
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'usdt-test-'));
const store = new UsdtInvoiceStore(tmpDir);
assert.equal(store.receiveAddresses().bep20, USDT_DEFAULT_BEP20_ADDRESS);
assert.equal(store.receiveAddresses().trc20, USDT_DEFAULT_TRC20_ADDRESS);

const activeUntilFor = (inv, paidAtMs) =>
  inv.kind === 'test' || inv.kind === 'autopilot_topup'
    ? null
    : inv.activeUntilMs || paidAtMs + (inv.billingCycle === '12M' ? 365 : 30) * 86_400_000;

store.create(makeInvoice());
const paid = store.applyTransfer(makeTransfer(), activeUntilFor, t0 + 6 * 60_000);
assert.equal(paid.status, 'PAID');
assert.equal(paid.paidVia, 'USDT_BEP20');
assert.equal(paid.activeUntilMs, t0 + 5 * 60_000 + 30 * 86_400_000);

// Tx hash yang sama tidak bisa melunaskan invoice kedua.
store.create(makeInvoice({ transactionId: 'usdt-test-2', uid: 'u2' }));
const dup = store.applyTransfer(makeTransfer(), activeUntilFor, t0 + 7 * 60_000);
assert.equal(dup, null);
assert.equal(store.get('usdt-test-2').status, 'PENDING');

// Perpanjangan: activeUntil terencana (dari tanggal habis berjalan)
// dipertahankan, bukan dihitung ulang dari waktu bayar.
const plannedUntil = t0 + 40 * 86_400_000;
store.create(
  makeInvoice({
    transactionId: 'usdt-test-3',
    uid: 'u3',
    uniqueCode: 456,
    amountUsdt: '39.00456',
    amountBaseUnits: usdtAmountBaseUnits('39.00456', 'BEP20').toString(),
    activeUntilMs: plannedUntil,
  })
);
const renewed = store.applyTransfer(
  makeTransfer({
    txHash: '0xbbb222',
    valueBaseUnits: usdtAmountBaseUnits('39.00456', 'BEP20'),
  }),
  activeUntilFor,
  t0 + 8 * 60_000
);
assert.equal(renewed.status, 'PAID');
assert.equal(renewed.activeUntilMs, plannedUntil);

// Pembayaran kurang masuk REVIEW, admin bisa setujui manual sekali.
store.create(
  makeInvoice({
    transactionId: 'usdt-test-4',
    uid: 'u4',
    planId: 'PRO',
    baseAmountUsd: 69,
    uniqueCode: 789,
    amountUsdt: '69.00789',
    amountBaseUnits: usdtAmountBaseUnits('69.00789', 'BEP20').toString(),
  })
);
const underpaid = store.applyTransfer(
  makeTransfer({
    txHash: '0xccc333',
    valueBaseUnits: usdtAmountBaseUnits('69.00000', 'BEP20'),
  }),
  activeUntilFor,
  t0 + 9 * 60_000
);
assert.equal(underpaid.status, 'REVIEW');
assert.match(underpaid.reviewReason, /kurang|tidak persis/);
const approved = store.approveByAdmin(
  'usdt-test-4',
  'admin@example.com',
  'Terkonfirmasi manual dari explorer',
  t0 + 365 * 86_400_000,
  t0 + 10 * 60_000
);
assert.equal(approved.status, 'PAID');
assert.equal(approved.paidVia, 'ADMIN_MANUAL');
assert.equal(
  store.approveByAdmin('usdt-test-4', 'admin@example.com', 'lagi', null),
  null,
  'persetujuan kedua ditolak'
);

// Kedaluwarsa: invoice PENDING lewat TTL jadi EXPIRED; transfer persis
// yang waktunya sebelum kedaluwarsa tetapi terdeteksi telat tetap lunas.
store.create(
  makeInvoice({
    transactionId: 'usdt-test-5',
    uid: 'u5',
    uniqueCode: 321,
    amountUsdt: '39.00321',
    amountBaseUnits: usdtAmountBaseUnits('39.00321', 'BEP20').toString(),
  })
);
store.expireStale(t0 + 61 * 60_000);
assert.equal(store.get('usdt-test-5').status, 'EXPIRED');
const lateDetected = store.applyTransfer(
  makeTransfer({
    txHash: '0xddd444',
    valueBaseUnits: usdtAmountBaseUnits('39.00321', 'BEP20'),
    timeMs: t0 + 30 * 60_000,
  }),
  activeUntilFor,
  t0 + 62 * 60_000
);
assert.equal(lateDetected.status, 'PAID', 'transfer sebelum kedaluwarsa, deteksi telat');

// Transfer persis sesudah kedaluwarsa masuk REVIEW, bukan lunas.
store.create(
  makeInvoice({
    transactionId: 'usdt-test-6',
    uid: 'u6',
    uniqueCode: 654,
    amountUsdt: '39.00654',
    amountBaseUnits: usdtAmountBaseUnits('39.00654', 'BEP20').toString(),
  })
);
const afterExpiry = store.applyTransfer(
  makeTransfer({
    txHash: '0xeee555',
    valueBaseUnits: usdtAmountBaseUnits('39.00654', 'BEP20'),
    timeMs: t0 + 90 * 60_000,
  }),
  activeUntilFor,
  t0 + 91 * 60_000
);
assert.equal(afterExpiry.status, 'REVIEW');

// Invoice tes tidak mengaktifkan langganan.
store.create(
  makeInvoice({
    transactionId: 'usdt-test-7',
    kind: 'test',
    baseAmountUsd: 1,
    uniqueCode: 111,
    amountUsdt: '1.00111',
    amountBaseUnits: usdtAmountBaseUnits('1.00111', 'BEP20').toString(),
  })
);
const testPaid = store.applyTransfer(
  makeTransfer({
    txHash: '0xfff666',
    valueBaseUnits: usdtAmountBaseUnits('1.00111', 'BEP20'),
  }),
  activeUntilFor,
  t0 + 12 * 60_000
);
assert.equal(testPaid.status, 'PAID');
assert.equal(testPaid.activeUntilMs, undefined);

// --- Top Up Autopilot via USDT ($5/$9/$15 dikunci pengguna) ---
store.create(
  makeInvoice({
    transactionId: 'usdt-topup-1',
    kind: 'autopilot_topup',
    topupDecisions: 60,
    planId: 'PRO',
    baseAmountUsd: 9,
    uniqueCode: 456,
    amountUsdt: '9.00456',
    amountBaseUnits: usdtAmountBaseUnits('9.00456', 'BEP20').toString(),
  })
);
const topupPaid = store.applyTransfer(
  makeTransfer({
    txHash: '0xtopup1',
    valueBaseUnits: usdtAmountBaseUnits('9.00456', 'BEP20'),
    timeMs: t0 + 13 * 60_000,
  }),
  activeUntilFor,
  t0 + 14 * 60_000
);
assert.equal(topupPaid.status, 'PAID');
assert.equal(topupPaid.kind, 'autopilot_topup');
assert.equal(topupPaid.topupDecisions, 60);
assert.equal(topupPaid.activeUntilMs, undefined, 'top up tidak mengubah masa paket');
// Tx yang sama tidak melunaskan top up kedua (idempoten per tx hash).
store.create(
  makeInvoice({
    transactionId: 'usdt-topup-2',
    kind: 'autopilot_topup',
    topupDecisions: 60,
    planId: 'PRO',
    baseAmountUsd: 9,
    uniqueCode: 456,
    amountUsdt: '9.00456',
    amountBaseUnits: usdtAmountBaseUnits('9.00456', 'BEP20').toString(),
  })
);
assert.equal(
  store.applyTransfer(
    makeTransfer({ txHash: '0xtopup1', valueBaseUnits: usdtAmountBaseUnits('9.00456', 'BEP20'), timeMs: t0 + 15 * 60_000 }),
    activeUntilFor,
    t0 + 16 * 60_000
  ),
  null
);
assert.equal(store.get('usdt-topup-2').status, 'PENDING');
// Top up kurang bayar masuk review, bukan lunas.
const topupShort = store.applyTransfer(
  makeTransfer({ txHash: '0xtopup2', valueBaseUnits: usdtAmountBaseUnits('9.00000', 'BEP20'), timeMs: t0 + 17 * 60_000 }),
  activeUntilFor,
  t0 + 18 * 60_000
);
assert.equal(topupShort.status, 'REVIEW');


// Persistensi: store baru dari direktori sama membaca invoice + klaim tx.
const reloaded = new UsdtInvoiceStore(tmpDir);
assert.equal(reloaded.get('usdt-test-1').status, 'PAID');
assert.ok(reloaded.isTxClaimed('0xaaa111'));

// --- UI + server terpasang ---
const serverTs = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
for (const s of [
  '/api/billing/usdt/checkout',
  '/api/billing/usdt/status/:transactionId',
  '/api/admin/billing/usdt/test-invoice',
  '/api/autopilot/topup/checkout-usdt',
  'applyAutopilotTopupUsdtInvoice',
  'pollUsdtPayments',
  'only_confirmed',
]) {
  assert.ok(serverTs.includes(s), `server.ts memuat ${s}`);
}
const usagePlan = fs.readFileSync(
  new URL('../src/components/UsagePlanView.tsx', import.meta.url),
  'utf8'
);
for (const s of ['Pay with USDT', 'BNB Smart Chain (BEP20)', 'Tron (TRC20)', 'Mira Autopilot — Powered by GPT Astra 6', 'Top Up Mira Autopilot', 'Mira Insting Hidup']) {
  assert.ok(usagePlan.includes(s), `UsagePlanView memuat ${s}`);
}

console.log('usdtPayment.test.mjs OK');
