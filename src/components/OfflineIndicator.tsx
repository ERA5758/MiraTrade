import React from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { Language } from '../types/trading';

interface OfflineIndicatorProps {
  language: Language;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ language }) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 left-4 right-4 max-w-md mx-auto z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg">
      <span className="h-2 w-2 rounded-full bg-white animate-pulse shrink-0" />
      <span>
        {language === 'id'
          ? 'Mode Offline — Menggunakan data cache tersimpan.'
          : 'Offline Mode — Cached data is being used.'}
      </span>
    </div>
  );
};
