import React, { useMemo } from 'react';
import { resolveTradingViewSymbol, type Language, type SymbolCode, type ThemeMode, type Timeframe } from '../types/trading';

const TV_INTERVAL_MAP: Record<Timeframe, string> = {
  M1: '1',
  M5: '5',
  M15: '15',
  M30: '30',
  H1: '60',
  H4: '240',
};

interface TradingViewWidgetProps {
  symbol: SymbolCode;
  timeframe: Timeframe;
  theme: ThemeMode;
  language: Language;
  studies: string[];
}

export const TradingViewWidget: React.FC<TradingViewWidgetProps> = ({
  symbol,
  timeframe,
  theme,
  language,
  studies,
}) => {
  const tvSymbol = resolveTradingViewSymbol(symbol);
  const tvInterval = TV_INTERVAL_MAP[timeframe] || '15';
  const studiesKey = studies.join('\x1f');

  const iframeSrc = useMemo(() => {
    const params = new URLSearchParams({
      symbol: tvSymbol,
      interval: tvInterval,
      hidesidetoolbar: '0',
      hidetoptoolbar: '0',
      symboledit: '1',
      saveimage: '1',
      toolbarbg: theme === 'dark' ? '0F1521' : 'FFFFFF',
      theme: theme === 'dark' ? 'dark' : 'light',
      style: '1',
      timezone: 'Asia/Jakarta',
      withdateranges: '1',
      locale: language === 'id' ? 'id' : 'en',
      utm_source: 'miratrade',
      utm_medium: 'widget',
    });

    if (studiesKey) {
      params.set('studies', studiesKey);
    }

    return `https://s.tradingview.com/widgetembed/?${params.toString()}`;
  }, [tvSymbol, tvInterval, theme, language, studiesKey]);

  return (
    <div className="relative w-full h-[500px] sm:h-[540px] bg-white dark:bg-[#0F1521]">
      <iframe
        key={iframeSrc}
        title={`TradingView ${tvSymbol}`}
        src={iframeSrc}
        className="w-full h-full border-0 block"
        allowFullScreen
        loading="lazy"
      />
    </div>
  );
};
