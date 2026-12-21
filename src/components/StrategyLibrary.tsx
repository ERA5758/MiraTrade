import React from 'react';
import { BookOpen, FolderOpen, Lock, Save, Trash2 } from 'lucide-react';
import {
  PLAN_QUOTAS,
  resolveBotTimeframe,
  type BotConfig,
  type ClosedTrade,
  type Language,
  type PlanId,
  type SavedCustomStrategy,
} from '../types/trading';
import { formatCustomRuleSummary, normalizeConfirmations } from '../engine/indicators';
import { summarizeStrategyHistory } from '../engine/tradeJournal';
import { formatMoney } from '../utils/money';
import { auth } from '../firebase';
import {
  deleteCustomStrategyFromCloud,
  loadCustomStrategiesFromCloud,
  saveCustomStrategyToCloud,
} from '../services/firestoreService';

/**
 * Perpustakaan strategi bot CUSTOM (Advanced maks 5, Pro maks 25).
 * Strategi tersimpan per pengguna di Firestore (users/{uid}/customStrategies)
 * dengan cermin localStorage di perangkat ini, jadi tetap terbaca bila
 * cloud/rules belum siap. Riwayat dihitung dari jurnal order tertutup demo
 * yang berasal dari strategi itu (strategyId / botId tercatat).
 */

interface StrategyLibraryProps {
  planId: PlanId;
  language: Language;
  closedTrades: ClosedTrade[];
  /** Config bot CUSTOM yang sedang diatur (draft) untuk disimpan. */
  draftConfig?: BotConfig;
  /** Muat strategi ke formulir bot baru. */
  onLoadStrategy: (config: BotConfig) => void;
  onOpenPlans: () => void;
}

function localKey(uid: string): string {
  return `miratrade_custom_strategies_${uid}`;
}

function readLocal(uid: string): SavedCustomStrategy[] {
  try {
    const raw = localStorage.getItem(localKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedCustomStrategy[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(uid: string, list: SavedCustomStrategy[]): void {
  try {
    localStorage.setItem(localKey(uid), JSON.stringify(list.slice(0, 50)));
  } catch {
    // penyimpanan perangkat penuh: cloud tetap sumber utama
  }
}

export const StrategyLibrary: React.FC<StrategyLibraryProps> = ({
  planId,
  language,
  closedTrades,
  draftConfig,
  onLoadStrategy,
  onOpenPlans,
}) => {
  const id = language === 'id';
  const quota = PLAN_QUOTAS[planId];
  const maxSaved = quota.maxSavedStrategies;
  const [strategies, setStrategies] = React.useState<SavedCustomStrategy[]>([]);
  const [name, setName] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const uid = auth.currentUser?.uid || '';

  const refresh = React.useCallback(async () => {
    if (!uid) return;
    const local = readLocal(uid);
    let cloud: SavedCustomStrategy[] = [];
    try {
      cloud = await loadCustomStrategiesFromCloud(uid);
    } catch {
      cloud = [];
    }
    const byId = new Map<string, SavedCustomStrategy>();
    for (const s of [...local, ...cloud]) {
      const prev = byId.get(s.id);
      if (!prev || s.updatedAtMs >= prev.updatedAtMs) byId.set(s.id, s);
    }
    const merged = [...byId.values()].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    setStrategies(merged);
    writeLocal(uid, merged);
  }, [uid]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  if (maxSaved <= 0) {
    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3 space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <Lock className="w-3.5 h-3.5 text-amber-500" />
          {id ? 'Perpustakaan Strategi Kustom' : 'Custom Strategy Library'}
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
            Advanced / Pro
          </span>
        </div>
        <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300">
          {id
            ? 'Paket Basic memakai 1 aturan entry. Advanced bisa menyimpan 5 strategi kustom dan menambah sampai 2 konfirmasi entry; Pro 25 strategi dan sampai 4 konfirmasi. Riwayat win rate tiap strategi ikut tercatat dari jurnal demo.'
            : 'Basic uses 1 entry rule. Advanced can save 5 custom strategies with up to 2 entry confirmations; Pro saves 25 strategies with up to 4 confirmations. Each strategy win-rate history is tracked from the demo journal.'}
        </p>
        <button
          type="button"
          onClick={onOpenPlans}
          className="w-full py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium transition-colors cursor-pointer"
        >
          {id ? 'Lihat Paket Advanced / Pro' : 'See Advanced / Pro Plans'}
        </button>
      </div>
    );
  }

  const canSaveDraft = draftConfig?.botType === 'CUSTOM';
  const full = strategies.length >= maxSaved;

  const handleSave = async () => {
    if (!draftConfig || !canSaveDraft || busy) return;
    const existing = draftConfig.strategyId
      ? strategies.find((s) => s.id === draftConfig.strategyId)
      : undefined;
    if (!existing && full) {
      setNote(
        id
          ? `Perpustakaan penuh (${strategies.length}/${maxSaved} strategi paket ${quota.name}). Hapus satu strategi dulu${planId === 'ADVANCED' ? ', atau naik ke Pro untuk 25 strategi' : ''}.`
          : `Library full (${strategies.length}/${maxSaved} strategies on ${quota.name}). Delete one first${planId === 'ADVANCED' ? ', or upgrade to Pro for 25' : ''}.`
      );
      return;
    }
    setBusy(true);
    setNote(null);
    const now = Date.now();
    const strategyId = existing?.id || `strat-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const strategyName =
      name.trim().slice(0, 80) ||
      existing?.name ||
      draftConfig.name ||
      `${draftConfig.symbol} ${formatCustomRuleSummary(draftConfig.customRule!)}`;
    const config: BotConfig = {
      ...draftConfig,
      name: strategyName,
      strategyId,
      strategyName,
      customRule: draftConfig.customRule
        ? {
            ...draftConfig.customRule,
            confirmations: normalizeConfirmations(draftConfig.customRule.confirmations).slice(
              0,
              quota.maxEntryConfirmations
            ),
          }
        : draftConfig.customRule,
    };
    const botIds = new Set(existing?.botIds || []);
    const strategy: SavedCustomStrategy = {
      id: strategyId,
      name: strategyName,
      config,
      botIds: [...botIds].slice(0, 50),
      createdAtMs: existing?.createdAtMs || now,
      updatedAtMs: now,
    };
    const next = [strategy, ...strategies.filter((s) => s.id !== strategyId)].sort(
      (a, b) => b.updatedAtMs - a.updatedAtMs
    );
    setStrategies(next);
    if (uid) writeLocal(uid, next);
    onLoadStrategy(config);
    setName('');
    try {
      await saveCustomStrategyToCloud(strategy);
      setNote(
        id
          ? `Strategi "${strategyName}" tersimpan di perpustakaan (${next.length}/${maxSaved}).`
          : `Strategy "${strategyName}" saved to the library (${next.length}/${maxSaved}).`
      );
    } catch {
      setNote(
        id
          ? `Strategi "${strategyName}" tersimpan di perangkat ini; salinan cloud belum berhasil (periksa koneksi / firestore.rules).`
          : `Strategy "${strategyName}" saved on this device; the cloud copy did not go through (check connection / firestore.rules).`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLoad = (strategy: SavedCustomStrategy) => {
    const confirmations = normalizeConfirmations(strategy.config.customRule?.confirmations);
    const trimmed = confirmations.slice(0, quota.maxEntryConfirmations);
    onLoadStrategy({
      ...strategy.config,
      id: `cfg-${strategy.config.symbol}-${Date.now()}`,
      name: strategy.name,
      strategyId: strategy.id,
      strategyName: strategy.name,
      customRule: strategy.config.customRule
        ? { ...strategy.config.customRule, confirmations: trimmed }
        : strategy.config.customRule,
    });
    setNote(
      trimmed.length < confirmations.length
        ? id
          ? `Strategi "${strategy.name}" dimuat. Paket ${quota.name} memakai ${trimmed.length} konfirmasi pertama dari ${confirmations.length}; bot aktif lama tidak diubah.`
          : `Strategy "${strategy.name}" loaded. ${quota.name} uses the first ${trimmed.length} of ${confirmations.length} confirmations; running bots are unchanged.`
        : id
          ? `Strategi "${strategy.name}" dimuat ke formulir. Periksa lot dan pengaman, lalu aktifkan botnya.`
          : `Strategy "${strategy.name}" loaded into the form. Check lot and guards, then start the bot.`
    );
  };

  const handleDelete = async (strategy: SavedCustomStrategy) => {
    setBusy(true);
    const next = strategies.filter((s) => s.id !== strategy.id);
    setStrategies(next);
    if (uid) writeLocal(uid, next);
    setConfirmDeleteId(null);
    try {
      await deleteCustomStrategyFromCloud(strategy.id);
    } catch {
      // salinan perangkat sudah terhapus; cloud menyusul saat rules siap
    }
    setNote(
      id
        ? `Strategi "${strategy.name}" dihapus dari perpustakaan. Jurnal order lamanya tetap tersimpan.`
        : `Strategy "${strategy.name}" deleted from the library. Its old order journal stays saved.`
    );
    setBusy(false);
  };

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          {id ? 'Perpustakaan Strategi Kustom' : 'Custom Strategy Library'}
        </div>
        <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
          {strategies.length}/{maxSaved} · {quota.name}
        </span>
      </div>

      {canSaveDraft && (
        <div className="flex gap-1.5">
          <input
            type="text"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              id ? 'Nama strategi (mis. EMA 20x50 + RSI)' : 'Strategy name (e.g. EMA 20x50 + RSI)'
            }
            className="min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white px-3 py-2 text-xs font-medium transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {id ? 'Simpan Strategi' : 'Save Strategy'}
          </button>
        </div>
      )}

      {note && (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-[11px] leading-snug text-emerald-700 dark:text-emerald-300">
          {note}
        </p>
      )}

      {strategies.length === 0 ? (
        <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
          {id
            ? 'Belum ada strategi tersimpan. Atur bot kustom di formulir, beri nama, lalu Simpan Strategi. Strategi yang dimuat ulang melanjutkan riwayat win rate-nya.'
            : 'No saved strategies yet. Set up a custom bot in the form, name it, then Save Strategy. Reloading a strategy continues its win-rate history.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {strategies.map((strategy) => {
            const history = summarizeStrategyHistory(closedTrades, strategy.id, strategy.botIds);
            return (
              <li
                key={strategy.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-2.5 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {strategy.name}
                    </p>
                    <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                      {strategy.config.symbol} · {resolveBotTimeframe(strategy.config)} ·{' '}
                      {strategy.config.customRule
                        ? formatCustomRuleSummary(strategy.config.customRule)
                        : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => handleLoad(strategy)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-2 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {id ? 'Muat' : 'Load'}
                    </button>
                    <button
                      type="button"
                      aria-label={id ? `Hapus strategi ${strategy.name}` : `Delete strategy ${strategy.name}`}
                      onClick={() => setConfirmDeleteId(strategy.id)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 hover:border-rose-500/50 hover:text-rose-500 px-2 py-1.5 text-slate-500 dark:text-slate-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="font-mono-num text-[11px] text-slate-700 dark:text-slate-200">
                  {history.total === 0
                    ? id
                      ? 'Riwayat demo: belum ada order tertutup dari strategi ini.'
                      : 'Demo history: no closed orders from this strategy yet.'
                    : id
                      ? `Riwayat demo: ${history.total} order · menang ${history.wins} · kalah ${history.losses} · win rate ${history.winRate}% dari ${history.total} order · P&L ${formatMoney(history.netPnl, { signed: true })}`
                      : `Demo history: ${history.total} orders · ${history.wins} wins · ${history.losses} losses · win rate ${history.winRate}% of ${history.total} orders · P&L ${formatMoney(history.netPnl, { signed: true })}`}
                </p>
                {confirmDeleteId === strategy.id && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-2">
                    <p className="min-w-0 flex-1 text-[11px] leading-snug text-rose-700 dark:text-rose-300">
                      {id
                        ? 'Hapus strategi ini? Jurnal order lamanya tidak ikut terhapus.'
                        : 'Delete this strategy? Its old order journal is not deleted.'}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(strategy)}
                      className="shrink-0 rounded bg-rose-600 hover:bg-rose-500 text-white px-2 py-1 text-[11px] font-medium cursor-pointer"
                    >
                      {id ? 'Ya, hapus' : 'Yes, delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="shrink-0 rounded border border-slate-300 dark:border-slate-600 px-2 py-1 text-[11px] cursor-pointer"
                    >
                      {id ? 'Batal' : 'Cancel'}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
        {id
          ? 'Win rate adalah riwayat demo strategi ini, bukan janji hasil. Selalu lihat jumlah ordernya: 100% dari 3 order belum membuktikan apa-apa.'
          : 'Win rate is this strategy demo history, not a promise of results. Always check the order count: 100% from 3 orders proves nothing yet.'}
      </p>
    </div>
  );
};
