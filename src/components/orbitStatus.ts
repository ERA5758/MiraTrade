// Sumber kebenaran status EA Dashboard Orbit (perbaikan mismatch
// screenshot 2 Jan 2027 20.38 WIB): panel Mira Insting Hidup membaca
// tesis server, Orbit sebelumnya hanya menghitung EA berposisi
// (0/13) dan bot lokal. EA aktif = gabungan bot lokal berjalan,
// tesis/running bot Autopilot server mode akun yang sama, dan EA
// berposisi terpetakan. Posisi terbuka tetap dihitung terpisah.

export interface OrbitServerThesis {
  strategyId?: string;
  status?: string;
  mode?: string;
}

export function orbitServerActiveEaIds(args: {
  presetIds: string[];
  isReal: boolean;
  theses?: OrbitServerThesis[] | null;
  runningStrategyIds?: Array<string | null | undefined> | null;
  serverMode?: string | null;
}): Set<string> {
  const valid = new Set(args.presetIds);
  const out = new Set<string>();
  for (const t of args.theses || []) {
    if (!t.strategyId || !valid.has(t.strategyId)) continue;
    if (t.status !== 'berlaku' && t.status !== 'melemah') continue;
    // Tesis Real tidak menyorot Orbit Demo dan sebaliknya.
    if (t.mode === 'real' && !args.isReal) continue;
    if ((t.mode === 'demo' || t.mode === 'copilot') && args.isReal) continue;
    out.add(t.strategyId);
  }
  const modeMatches =
    !args.serverMode ||
    (args.isReal ? args.serverMode === 'real' : args.serverMode !== 'real');
  if (modeMatches) {
    for (const id of args.runningStrategyIds || []) {
      if (id && valid.has(id)) out.add(id);
    }
  }
  return out;
}

export function orbitActiveEaIds(args: {
  presetIds: string[];
  localActiveIds: Iterable<string>;
  serverActiveIds: Iterable<string>;
  openEaIds: Iterable<string>;
}): Set<string> {
  const valid = new Set(args.presetIds);
  const out = new Set<string>();
  for (const id of [...args.localActiveIds, ...args.serverActiveIds, ...args.openEaIds]) {
    if (valid.has(id)) out.add(id);
  }
  return out;
}
