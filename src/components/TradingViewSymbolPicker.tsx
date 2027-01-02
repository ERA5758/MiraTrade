import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import {
  normalizeSymbolCode,
  resolveTradingViewSymbol,
  saveCustomTvSymbolOverride,
  SYMBOL_CATALOG,
  type AssetClass,
  type Language,
  type MarketQuote,
  type SymbolCode,
} from '../types/trading';
import { t } from '../i18n/translations';
import { getMarketSessionStatus } from '../utils/marketHours';
import { isDisabledCryptoSymbol } from '../engine/marketScanPairs';

interface TradingViewSymbolPickerProps {
  isOpen: boolean;
  onClose: () => void;
  currentSymbol: SymbolCode;
  onSelectSymbol: (symbol: SymbolCode) => void;
  quotes: Record<string, MarketQuote>;
  language: Language;
}

type CategoryTab = 'ALL' | AssetClass;

export const TradingViewSymbolPicker: React.FC<TradingViewSymbolPickerProps> = ({
  isOpen,
  onClose,
  currentSymbol,
  onSelectSymbol,
  quotes,
  language,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryTab>('ALL');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const catalogList = useMemo(() => Object.values(SYMBOL_CATALOG), []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalogList.filter((item) => {
      if (category !== 'ALL' && item.assetClass !== category) return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        item.tvSymbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q)
      );
    });
  }, [catalogList, category, query]);

  const customCandidate = useMemo(() => {
    const trimmed = query.trim().toUpperCase();
    if (!trimmed || trimmed.length < 3) return null;
    const clean = normalizeSymbolCode(trimmed);
    if (clean.length < 3) return null;
    const exactKnown = Boolean(SYMBOL_CATALOG[clean]) && !trimmed.includes(':');
    if (exactKnown) return null;
    const tvSymbol = trimmed.includes(':') ? trimmed : resolveTradingViewSymbol(clean);
    return { raw: trimmed, symbol: clean, tvSymbol };
  }, [query]);

  if (!isOpen) return null;

  const handlePickCatalog = (sym: string) => {
    onSelectSymbol(sym);
    onClose();
  };

  const handlePickCustom = () => {
    if (!customCandidate) return;
    const saved = saveCustomTvSymbolOverride(customCandidate.raw);
    onSelectSymbol(saved.symbol);
    onClose();
  };

  const categories: Array<{ id: CategoryTab; label: string }> = [
    { id: 'ALL', label: t(language, 'tvCatAll') },
    { id: 'METAL', label: t(language, 'tvCatMetal') },
    { id: 'FOREX', label: t(language, 'tvCatForex') },
    { id: 'INDEX', label: t(language, 'tvCatIndex') },
    { id: 'CRYPTO', label: t(language, 'tvCatCrypto') },
    { id: 'COMMODITY', label: t(language, 'tvCatCommodity') },
    { id: 'STOCK', label: t(language, 'tvCatStock') },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 backdrop-blur-xs p-4 pt-12 sm:pt-16"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="font-display font-semibold text-sm text-slate-900 dark:text-white">
              {t(language, 'tvPickerTitle')}
            </span>
            <span className="text-[11px] font-mono-num text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded">
              {catalogList.length}+ & Custom
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input */}
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (filtered.length > 0 && !query.includes(':')) {
                    handlePickCatalog(filtered[0].symbol);
                  } else if (customCandidate) {
                    handlePickCustom();
                  }
                }
              }}
              aria-label={t(language, 'tvPickerTitle')}
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>

          {/* Category Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                  category === cat.id
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Custom TradingView Ticker Action */}
        {customCandidate && (
          <button
            type="button"
            onClick={handlePickCustom}
            className="w-full px-4 py-2.5 flex items-center justify-between gap-3 bg-emerald-500/10 hover:bg-emerald-500/15 border-b border-emerald-500/20 text-left transition-colors"
          >
            <div>
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                {t(language, 'tvUseCustomBtn')}: <span className="font-mono-num">{customCandidate.tvSymbol}</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                Symbol: {customCandidate.symbol}
              </div>
            </div>
            <span className="text-[11px] font-mono-num font-semibold px-2 py-1 rounded bg-emerald-600 text-white shrink-0">
              TradingView
            </span>
          </button>
        )}

        {/* Instrument List */}
        <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {customCandidate
                ? `${t(language, 'tvUseCustomBtn')}: ${customCandidate.tvSymbol}`
                : 'Tidak ada instrumen cocok.'}
            </div>
          ) : (
            filtered.map((item) => {
              const selected = item.symbol === currentSymbol;
              const liveQuote = quotes[item.symbol];
              const mktStatus = getMarketSessionStatus(item.symbol);
              const isOpen = liveQuote?.marketOpen ?? mktStatus.isOpen;
              const displayPrice = liveQuote ? liveQuote.bid : item.basePrice;
              return (
                <button
                  key={item.symbol}
                  type="button"
                  disabled={isDisabledCryptoSymbol(item.symbol)}
                  onClick={() => handlePickCatalog(item.symbol)}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                    selected
                      ? 'bg-emerald-500/10'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num font-semibold text-xs text-slate-900 dark:text-white">
                        {item.symbol}
                      </span>
                      <span className="text-[10px] font-mono-num uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        {item.assetClass}
                      </span>
                      {mktStatus.reason === 'OPEN_24_7' ? (
                        <span className="text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                          {t(language, 'marketOpen247')}
                        </span>
                      ) : mktStatus.reason === 'BROKER_DISABLED' ? (
                        <span className="text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400">
                          {language === 'id' ? 'Dinonaktifkan broker Exness' : 'Disabled by Exness broker'}
                        </span>
                      ) : !isOpen ? (
                        <span className="text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          {t(language, 'marketClosedShort')}
                        </span>
                      ) : null}
                      {selected && <Check className="w-3.5 h-3.5 text-emerald-500" />}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.name}
                    </div>
                  </div>

                  <div className="text-right font-mono-num shrink-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {displayPrice.toFixed(item.decimals)}
                    </div>
                    <div className="text-[10px] text-slate-400">{item.tvSymbol}</div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
