import React from 'react';
import { CheckCircle2, Lock, Plus, Trash2, XCircle } from 'lucide-react';
import {
  PLAN_QUOTAS,
  type ConfirmationAppliesTo,
  type CustomEntryConfirmation,
  type IndicatorKind,
  type Language,
  type PlanId,
} from '../types/trading';
import {
  INDICATOR_OPTIONS,
  defaultIndicatorPeriod,
  formatConfirmationLabel,
  normalizeConfirmations,
  type ConfirmationState,
} from '../engine/indicators';

/**
 * Editor konfirmasi entry bot CUSTOM (Advanced maks 2, Pro maks 4).
 * Entry hanya dibuka bila aturan utama terpicu dan semua konfirmasi arah
 * itu terpenuhi pada candle tertutup yang sama; bila belum terpenuhi saat
 * perpotongan terjadi, entry dilewati (tidak ditunda).
 */

interface ConfirmationEditorProps {
  confirmations: CustomEntryConfirmation[] | undefined;
  onChange: (next: CustomEntryConfirmation[]) => void;
  planId: PlanId;
  language: Language;
  /** Keadaan konfirmasi candle tertutup terakhir dari sinyal langsung. */
  liveStates?: ConfirmationState[];
  onOpenPlans?: () => void;
}


let confSeq = 0;
function newConfirmation(
  patch: Partial<CustomEntryConfirmation>
): CustomEntryConfirmation {
  confSeq += 1;
  return {
    id: `conf-${Date.now().toString(36)}-${confSeq}`,
    indicator: 'RSI',
    period: 14,
    operator: 'ABOVE',
    compareKind: 'VALUE',
    value: 50,
    compareIndicator: 'EMA',
    comparePeriod: 200,
    appliesTo: 'BUY',
    ...patch,
  };
}

export const ConfirmationEditor: React.FC<ConfirmationEditorProps> = ({
  confirmations,
  onChange,
  planId,
  language,
  liveStates,
  onOpenPlans,
}) => {
  const id = language === 'id';
  const quota = PLAN_QUOTAS[planId];
  const maxConf = quota.maxEntryConfirmations;
  const list = normalizeConfirmations(confirmations);
  const inputBase =
    'w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/40';

  const update = (idx: number, patch: Partial<CustomEntryConfirmation>) => {
    onChange(list.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };
  const remove = (idx: number) => onChange(list.filter((_, i) => i !== idx));
  const add = (patch: Partial<CustomEntryConfirmation>) => {
    if (list.length >= maxConf) return;
    onChange([...list, newConfirmation(patch)]);
  };

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-[#0B0F17]/70 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
          {maxConf === 0 && <Lock className="w-3.5 h-3.5 text-amber-500" />}
          {id ? 'Konfirmasi Entry' : 'Entry Confirmations'}
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
            Advanced / Pro
          </span>
        </div>
        <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
          {list.length}/{maxConf}
        </span>
      </div>

      <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
        {maxConf === 0
          ? id
            ? 'Paket Basic memakai 1 aturan entry di atas. Advanced bisa menambah sampai 2 syarat konfirmasi (mis. EMA 20×50 hanya entry bila RSI > 50), Pro sampai 4.'
            : 'Basic uses the 1 entry rule above. Advanced can add up to 2 confirmation conditions (e.g. EMA 20×50 only enters when RSI > 50), Pro up to 4.'
          : id
            ? `Entry hanya dibuka bila aturan utama terpicu DAN semua konfirmasi arah itu terpenuhi pada candle tertutup yang sama. Bila konfirmasi belum terpenuhi saat perpotongan terjadi, entry dilewati. Paket ${quota.name}: maks ${maxConf} konfirmasi.`
            : `Entry opens only when the main rule triggers AND every confirmation for that direction is met on the same closed candle. If a confirmation is not met at the crossover, the entry is skipped. ${quota.name}: up to ${maxConf} confirmations.`}
      </p>

      {list.length > maxConf && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-snug text-amber-700 dark:text-amber-300">
          {id
            ? `Bot ini punya ${list.length} konfirmasi dari paket sebelumnya. Bot aktif tidak dimatikan dan konfirmasinya tetap dipakai; hapus sampai ${maxConf} untuk menambah yang baru di paket ${quota.name}.`
            : `This bot has ${list.length} confirmations from a previous plan. The running bot is not switched off and its confirmations still apply; delete down to ${maxConf} to add new ones on ${quota.name}.`}
        </p>
      )}

      {list.map((conf, idx) => {
        const state = liveStates?.find((st) => st.confirmation.id === conf.id);
        const editable = maxConf > 0;
        return (
          <div
            key={conf.id}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-2 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                {formatConfirmationLabel(conf)}
                <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                  {conf.appliesTo === 'BOTH'
                    ? id
                      ? '(beli & jual)'
                      : '(buy & sell)'
                    : conf.appliesTo === 'BUY'
                      ? id
                        ? '(entry beli)'
                        : '(buy entry)'
                      : id
                        ? '(entry jual)'
                        : '(sell entry)'}
                </span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                {state &&
                  (state.satisfied ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {id ? 'Terpenuhi' : 'Met'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-500">
                      <XCircle className="w-3.5 h-3.5" />
                      {id ? 'Belum' : 'Not met'}
                    </span>
                  ))}
                {editable && (
                  <button
                    type="button"
                    aria-label={id ? 'Hapus konfirmasi' : 'Delete confirmation'}
                    onClick={() => remove(idx)}
                    className="rounded border border-slate-200 dark:border-slate-700 hover:border-rose-500/50 hover:text-rose-500 px-1.5 py-1 text-slate-500 dark:text-slate-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </span>
            </div>
            {editable && (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    aria-label={id ? 'Indikator konfirmasi' : 'Confirmation indicator'}
                    value={conf.indicator}
                    onChange={(e) => { const kind = e.target.value as IndicatorKind; update(idx, { indicator: kind, period: defaultIndicatorPeriod(kind) }); }}
                    className={inputBase}
                  >
                    {INDICATOR_OPTIONS.map((opt) => (
                      <option key={opt.kind} value={opt.kind}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={id ? 'Periode indikator' : 'Indicator period'}
                    type="number"
                    min="1"
                    max="500"
                    value={conf.period}
                    disabled={conf.indicator === 'PRICE' || conf.indicator.startsWith('MACD') || conf.indicator === 'PARABOLIC_SAR'}
                    onChange={(e) =>
                      update(idx, {
                        period: Math.max(1, Math.min(500, Math.round(Number(e.target.value) || 14))),
                      })
                    }
                    className={`${inputBase} font-mono-num disabled:opacity-50`}
                  />
                  <select
                    aria-label={id ? 'Operator' : 'Operator'}
                    value={conf.operator}
                    onChange={(e) =>
                      update(idx, { operator: e.target.value as 'ABOVE' | 'BELOW' })
                    }
                    className={inputBase}
                  >
                    <option value="ABOVE">{id ? 'di atas (>)' : 'above (>)'}</option>
                    <option value="BELOW">{id ? 'di bawah (<)' : 'below (<)'}</option>
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    aria-label={id ? 'Jenis pembanding' : 'Comparison type'}
                    value={conf.compareKind}
                    onChange={(e) =>
                      update(idx, { compareKind: e.target.value as 'VALUE' | 'INDICATOR' })
                    }
                    className={inputBase}
                  >
                    <option value="VALUE">{id ? 'Nilai tetap' : 'Fixed value'}</option>
                    <option value="INDICATOR">{id ? 'Indikator lain' : 'Other indicator'}</option>
                  </select>
                  {conf.compareKind === 'VALUE' ? (
                    <input
                      aria-label={id ? 'Nilai pembanding' : 'Comparison value'}
                      type="number"
                      step="any"
                      value={conf.value}
                      onChange={(e) => update(idx, { value: Number(e.target.value) || 0 })}
                      className={`${inputBase} font-mono-num`}
                    />
                  ) : (
                    <select
                      aria-label={id ? 'Indikator pembanding' : 'Comparison indicator'}
                      value={conf.compareIndicator}
                      onChange={(e) =>
                        update(idx, { compareIndicator: e.target.value as IndicatorKind })
                      }
                      className={inputBase}
                    >
                      {INDICATOR_OPTIONS.map((opt) => (
                        <option key={opt.kind} value={opt.kind}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {conf.compareKind === 'INDICATOR' ? (
                    <input
                      aria-label={id ? 'Periode pembanding' : 'Comparison period'}
                      type="number"
                      min="1"
                      max="500"
                      value={conf.comparePeriod}
                      disabled={
                        conf.compareIndicator === 'PRICE' ||
                        conf.compareIndicator.startsWith('MACD') ||
                        conf.compareIndicator === 'PARABOLIC_SAR'
                      }
                      onChange={(e) =>
                        update(idx, {
                          comparePeriod: Math.max(
                            1,
                            Math.min(500, Math.round(Number(e.target.value) || 200))
                          ),
                        })
                      }
                      className={`${inputBase} font-mono-num disabled:opacity-50`}
                    />
                  ) : (
                    <select
                      aria-label={id ? 'Berlaku untuk arah' : 'Applies to direction'}
                      value={conf.appliesTo}
                      onChange={(e) =>
                        update(idx, { appliesTo: e.target.value as ConfirmationAppliesTo })
                      }
                      className={inputBase}
                    >
                      <option value="BUY">{id ? 'Entry beli' : 'Buy entry'}</option>
                      <option value="SELL">{id ? 'Entry jual' : 'Sell entry'}</option>
                      <option value="BOTH">{id ? 'Beli & jual' : 'Buy & sell'}</option>
                    </select>
                  )}
                </div>
                {conf.compareKind === 'INDICATOR' && (
                  <select
                    aria-label={id ? 'Berlaku untuk arah' : 'Applies to direction'}
                    value={conf.appliesTo}
                    onChange={(e) =>
                      update(idx, { appliesTo: e.target.value as ConfirmationAppliesTo })
                    }
                    className={inputBase}
                  >
                    <option value="BUY">{id ? 'Berlaku: entry beli' : 'Applies: buy entry'}</option>
                    <option value="SELL">
                      {id ? 'Berlaku: entry jual' : 'Applies: sell entry'}
                    </option>
                    <option value="BOTH">
                      {id ? 'Berlaku: beli & jual' : 'Applies: buy & sell'}
                    </option>
                  </select>
                )}
              </>
            )}
          </div>
        );
      })}

      {maxConf === 0 ? (
        onOpenPlans && (
          <button
            type="button"
            onClick={onOpenPlans}
            className="w-full py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium transition-colors cursor-pointer"
          >
            {id ? 'Lihat Paket Advanced / Pro' : 'See Advanced / Pro Plans'}
          </button>
        )
      ) : list.length < maxConf ? (
        <div className="flex flex-wrap gap-1.5">
          {[
            {
              label: id ? '+ RSI > 50 (beli)' : '+ RSI > 50 (buy)',
              patch: { indicator: 'RSI' as IndicatorKind, period: 14, operator: 'ABOVE' as const, compareKind: 'VALUE' as const, value: 50, appliesTo: 'BUY' as const },
            },
            {
              label: id ? '+ RSI < 50 (jual)' : '+ RSI < 50 (sell)',
              patch: { indicator: 'RSI' as IndicatorKind, period: 14, operator: 'BELOW' as const, compareKind: 'VALUE' as const, value: 50, appliesTo: 'SELL' as const },
            },
            {
              label: id ? '+ Harga > EMA 200 (beli)' : '+ Price > EMA 200 (buy)',
              patch: { indicator: 'PRICE' as IndicatorKind, period: 1, operator: 'ABOVE' as const, compareKind: 'INDICATOR' as const, compareIndicator: 'EMA' as IndicatorKind, comparePeriod: 200, appliesTo: 'BUY' as const },
            },
            {
              label: id ? '+ Harga < EMA 200 (jual)' : '+ Price < EMA 200 (sell)',
              patch: { indicator: 'PRICE' as IndicatorKind, period: 1, operator: 'BELOW' as const, compareKind: 'INDICATOR' as const, compareIndicator: 'EMA' as IndicatorKind, comparePeriod: 200, appliesTo: 'SELL' as const },
            },
            {
              label: id ? '+ Harga > Kumo Ichimoku (beli)' : '+ Price > Ichimoku Kumo (buy)',
              patch: { indicator: 'PRICE' as IndicatorKind, period: 1, operator: 'ABOVE' as const, compareKind: 'INDICATOR' as const, compareIndicator: 'ICHIMOKU_SENKOU_A' as IndicatorKind, comparePeriod: 26, appliesTo: 'BUY' as const },
            },
            {
              label: id ? '+ Harga < Kumo Ichimoku (jual)' : '+ Price < Ichimoku Kumo (sell)',
              patch: { indicator: 'PRICE' as IndicatorKind, period: 1, operator: 'BELOW' as const, compareKind: 'INDICATOR' as const, compareIndicator: 'ICHIMOKU_SENKOU_B' as IndicatorKind, comparePeriod: 52, appliesTo: 'SELL' as const },
            },
            {
              label: '+ MACD > Signal',
              patch: { indicator: 'MACD_LINE' as IndicatorKind, period: 12, operator: 'ABOVE' as const, compareKind: 'INDICATOR' as const, compareIndicator: 'MACD_SIGNAL' as IndicatorKind, comparePeriod: 9, appliesTo: 'BUY' as const },
            },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => add(preset.patch)}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500/50 text-[11px] text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              {preset.label}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
          {planId === 'ADVANCED'
            ? id
              ? 'Sudah 2 konfirmasi (batas Advanced). Pro bisa sampai 4 konfirmasi.'
              : 'Already 2 confirmations (Advanced limit). Pro allows up to 4.'
            : id
              ? 'Sudah 4 konfirmasi (batas Pro).'
              : 'Already 4 confirmations (Pro limit).'}
        </p>
      )}
    </div>
  );
};
