// Client for the server-side DEMO engine (server/demoEngine.ts).
//
// Demo bots now run on the server 24/7; the browser only reads state and
// sends commands (start/stop/config/close). The client must never execute
// demo entries or TP/SL itself anymore, or orders would double-execute.

import type {
  ActiveBot,
  BotConfig,
  ClosedTrade,
  GlobalDailyTargetConfig,
  OpenPosition,
  PlanId,
  ScannerJournalEntry,
  Timeframe,
} from '../types/trading';

export interface DemoServerBotRuntime {
  cycleAnchor?: number;
  cycleStep?: number;
  cycleAnchorResetAt?: number;
  lastOrderAt?: number;
  lastCycleCloseAt?: number;
  hadOpenPos?: boolean;
  lastCustomSignalBar?: number;
  timeframe?: Timeframe;
  lastScalpingSignalBar?: number;
  pendingScannerEntryId?: string;
}

export interface DemoServerState {
  uid: string;
  balance: number;
  bots: ActiveBot[];
  botRuntime: Record<string, DemoServerBotRuntime>;
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  globalDailyTarget: GlobalDailyTargetConfig;
  scannerPlan?: PlanId;
  scannerJournal?: ScannerJournalEntry[];
  migratedAt?: number;
  createdAt: number;
  updatedAt: number;
  version: number;
}

export interface DemoStateResponse {
  ok: boolean;
  exists: boolean;
  state: DemoServerState | null;
  persistent: boolean;
  leader: boolean;
  serverTime: number;
  migrated?: boolean;
  trade?: ClosedTrade;
  closed?: ClosedTrade[];
  heldClosedMarket?: number;
  error?: string;
}

async function demoFetch(
  idToken: string,
  path: string,
  init?: RequestInit
): Promise<DemoStateResponse> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => null)) as DemoStateResponse | null;
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Server demo error (${res.status})`);
  }
  return data;
}

export function fetchDemoState(idToken: string): Promise<DemoStateResponse> {
  return demoFetch(idToken, '/api/demo/state');
}

export function migrateDemoState(
  idToken: string,
  payload: {
    balance: number;
    bots: ActiveBot[];
    openPositions: OpenPosition[];
    closedTrades: ClosedTrade[];
    globalDailyTarget: GlobalDailyTargetConfig;
    timeframe: Timeframe;
  }
): Promise<DemoStateResponse> {
  return demoFetch(idToken, '/api/demo/migrate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function upsertDemoBot(
  idToken: string,
  bot: ActiveBot,
  timeframe: Timeframe
): Promise<DemoStateResponse> {
  return demoFetch(idToken, '/api/demo/bots', {
    method: 'POST',
    body: JSON.stringify({ bot, timeframe }),
  });
}

export function updateDemoBotConfig(
  idToken: string,
  botId: string,
  config: BotConfig,
  timeframe: Timeframe
): Promise<DemoStateResponse> {
  return demoFetch(idToken, `/api/demo/bots/${encodeURIComponent(botId)}`, {
    method: 'PUT',
    body: JSON.stringify({ config, timeframe }),
  });
}

export function deleteDemoBot(idToken: string, botId: string): Promise<DemoStateResponse> {
  return demoFetch(idToken, `/api/demo/bots/${encodeURIComponent(botId)}`, {
    method: 'DELETE',
  });
}

export function setDemoGlobalTarget(
  idToken: string,
  target: GlobalDailyTargetConfig
): Promise<DemoStateResponse> {
  return demoFetch(idToken, '/api/demo/global-target', {
    method: 'PUT',
    body: JSON.stringify({ target }),
  });
}

export function closeDemoPosition(
  idToken: string,
  positionId: string
): Promise<DemoStateResponse> {
  return demoFetch(idToken, `/api/demo/positions/${encodeURIComponent(positionId)}/close`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function demoKillSwitch(idToken: string): Promise<DemoStateResponse> {
  return demoFetch(idToken, '/api/demo/kill-switch', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function resetDemoBalance(idToken: string, balance = 10000): Promise<DemoStateResponse> {
  return demoFetch(idToken, '/api/demo/reset-balance', {
    method: 'POST',
    body: JSON.stringify({ balance }),
  });
}

export function resolveDemoScannerApproval(
  idToken: string,
  entryId: string,
  approve: boolean
): Promise<DemoStateResponse> {
  return demoFetch(idToken, `/api/demo/scanner/${encodeURIComponent(entryId)}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ approve }),
  });
}
