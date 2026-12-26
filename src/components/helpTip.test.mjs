import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HELP_TOPICS, eaHelpTopic, presetHelpTopic } from './helpContent.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('konten bantuan terpusat lengkap dan sederhana', () => {
  for (const key of ['eaCatalog', 'readyPresets', 'scannerPro', 'scannerJournal', 'eaDashboard', 'scannerAnalytics', 'waNotifications', 'glossary']) {
    assert.ok(HELP_TOPICS[key], `topik ${key} ada`);
    assert.ok(HELP_TOPICS[key].title.length > 0);
    assert.ok(HELP_TOPICS[key].points.length >= 3, `topik ${key} punya poin`);
  }
  const dash = HELP_TOPICS.eaDashboard.points.join(' ');
  for (const term of ['forward test', 'Winrate', 'Profit factor', 'Net R', 'drawdown', 'bukan janji profit']) {
    assert.ok(dash.includes(term), `dashboard menjelaskan ${term}`);
  }
  const scan = HELP_TOPICS.scannerAnalytics.points.join(' ');
  assert.ok(scan.includes('shadow outcome'));
  assert.ok(scan.includes('bukan peluang menang'));
  const gloss = HELP_TOPICS.glossary.points.join(' ');
  for (const term of ['ATR', 'ADX', 'Cooldown', 'Martingale']) {
    assert.ok(gloss.includes(term), `glosarium menjelaskan ${term}`);
  }
});

test('bantuan EA dan preset memuat penjelasan yang dipindah dari kartu', () => {
  const ea = eaHelpTopic({
    name: 'Mira GRID Micro Scalping',
    sessionLabel: 'London & New York',
    description: 'GRID jarak rapat.',
    howItWorks: 'Entry di tepi range.',
    weakness: 'Tren kuat satu arah.',
    indicatorLabel: 'Donchian + VWAP',
    slAtrMult: 2.2,
    tpR: 0.25,
    maxTradesPerDay: 4,
    maxPositions: 4,
    isGridMicro: true,
  });
  const text = ea.points.join(' ');
  assert.ok(text.includes('Cara kerja'));
  assert.ok(text.includes('Kelemahan: Tren kuat'));
  assert.ok(text.includes('tanpa martingale'));
  assert.ok(text.includes('data belum cukup'));

  const preset = presetHelpTopic({
    name: 'XAUUSD London',
    eaName: 'Mira EMA Pullback',
    symbol: 'XAUUSD',
    timeframe: 'M5',
    sessionWibLabel: '14.00-17.00 WIB',
    marketCharacter: 'Tren London.',
    turnOffWhen: 'Berita besar.',
    baseVolumeLot: 0.01,
    maxDailyDrawdownPct: 3,
    maxSpreadPoints: 35,
  });
  assert.ok(preset.points.join(' ').includes('Sebaiknya mati saat'));
  assert.ok(preset.points.join(' ').includes('tidak langsung berjalan'));
});

test('pop-up bantuan aksesibel: aria, Escape, latar, tombol Paham', () => {
  const src = read('./HelpTip.tsx');
  assert.ok(src.includes('aria-label={ariaLabel}'));
  assert.ok(src.includes('aria-haspopup="dialog"'));
  assert.ok(src.includes("e.key === 'Escape'"));
  assert.ok(src.includes('onClick={() => setOpen(false)}'));
  assert.ok(src.includes('Paham'));
  assert.ok(src.includes('items-end'), 'bottom sheet di HP');
  assert.ok(src.includes('z-[95]'), 'di atas dock dan tombol melayang');
});

test('teks panjang tidak lagi tampil inline di kartu', () => {
  const scanner = read('./ScalpingScanner.tsx');
  assert.ok(!scanner.includes('ready.marketCharacter}</p>'), 'karakter preset pindah ke pop-up');
  assert.ok(!scanner.includes('<strong>Cara kerja:</strong>'), 'cara kerja EA pindah ke pop-up');
  assert.ok(!scanner.includes('<strong>Kelemahan:</strong>'), 'kelemahan EA pindah ke pop-up');
  assert.ok(scanner.includes('Pakai preset'));
  assert.ok((scanner.match(/<HelpTip/g) || []).length >= 6, 'tanda tanya di katalog/preset/EA/scanner/jurnal');

  const dash = read('./EaPerformanceDashboard.tsx');
  assert.ok(!dash.includes('Riwayat demo forward test sistem 24 jam (lot tetap'));
  assert.ok(dash.includes('bukan janji profit'), 'peringatan uang tetap tampil singkat');
  assert.ok((dash.match(/<HelpTip/g) || []).length >= 2);

  const settings = read('./SettingsView.tsx');
  assert.ok(!settings.includes('Dikirim ke grup WhatsApp buatan Anda sendiri lewat akun MiraHub Anda. Tiap kiriman'));
  assert.ok(settings.includes('HELP_TOPICS.waNotifications'));
});

test('dock bawah ikon saja tanpa label teks terlihat', () => {
  const app = read('../App.tsx');
  const dock = app.slice(app.indexOf('Mobile Bottom Dock Menu'), app.indexOf('Main Content Shell'));
  assert.ok(dock.includes('aria-label={item.label}'), 'aria-label nama menu tetap ada');
  assert.ok(dock.includes('title={item.label}'), 'tooltip nama menu tetap ada');
  assert.ok(!dock.includes('>{item.label}</span>'), 'label teks tidak tampil');
  assert.ok(dock.includes('h-12 w-14'), 'area sentuh tetap besar');
  assert.ok(dock.includes('aria-current'), 'ikon aktif jelas');
});

test('sisa UI: topik bantuan baru lengkap dan teks panjang pindah', () => {
  const keys = ['modeRisk','onboarding','signIn','executorRisk','brokerAccount','realAccountRisk','mt5Connect','backtest','journalLedger','botProfile','newsProtection','aiAnalyst','settingsGeneral','settingsPreferences','settingsSound','settingsExport','settingsPlan','settingsSystem','passwordSecurity','usagePlan','usagePlanPayment','miraAssistant','pwaInstall','botRiskSummary','botMainSettings','gridForm','customForm','botTpSl','botTradeFilters','strategyLibrary','confirmationEditor','botChartPreview'];
  for (const key of keys) {
    assert.ok(HELP_TOPICS[key], `topik ${key} ada`);
    assert.ok(HELP_TOPICS[key].points.length >= 2, `topik ${key} punya poin`);
  }
  assert.ok(HELP_TOPICS.modeRisk.points.join(' ').includes('uang asli'));
  assert.ok(HELP_TOPICS.passwordSecurity.points.join(' ').includes('Jangan bagikan password'));
  assert.ok(HELP_TOPICS.gridForm.points.join(' ').includes('tren kuat'));
  assert.ok(HELP_TOPICS.backtest.points.join(' ').includes('bukan janji'));

  const app = read('../App.tsx');
  assert.ok(!app.includes('PERINGATAN RISIKO: Trading dengan leverage'), 'peringatan panjang pindah ke pop-up');
  assert.ok(app.includes('bukan janji profit'), 'peringatan singkat tetap tampil');
  assert.ok((app.match(/<HelpTip/g) || []).length >= 3);

  for (const [file, min] of [['./GridConfigPanel.tsx',5],['./SettingsView.tsx',6],['./ExnessRiskView.tsx',5],['./UsagePlanView.tsx',2],['./PasswordSecurityPanel.tsx',1],['./BacktestView.tsx',1],['./PositionsLedger.tsx',1],['./StrategyLibrary.tsx',1],['./ConfirmationEditor.tsx',1],['./BotChartPreview.tsx',1],['./MiraAssistantView.tsx',1],['./GoogleAuthGate.tsx',1]]) {
    const src = read(file);
    assert.ok((src.match(/<HelpTip/g) || []).length >= min, `${file} punya tanda tanya`);
  }
});
