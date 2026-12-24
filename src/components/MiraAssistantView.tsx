import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Check, Copy, Lock, Send, Sparkles, Trash2, X } from 'lucide-react';
import { MIRA_VIDEOS } from './miraVideos';
import type { Language, PlanId } from '../types/trading';

/**
 * Asisten Mira AI — chat di dalam aplikasi (pola Asisten Mira di
 * MiraHub). Hanya paket Advanced (500 balasan/bln) dan Pro
 * (2.000/bln); Basic — termasuk promo — terkunci + ajakan upgrade.
 * Kuota ditegakkan server; UI ini hanya menampilkan statusnya.
 * Usulan perubahan pengaturan bot hanya diterapkan sesudah pengguna
 * menekan Setujui, ke draf konfigurasi (bukan bot yang sedang jalan,
 * bukan eksekusi order).
 */

export interface MiraProposal {
  field: string;
  value: number | boolean;
  label: string;
}

/** Draf bot CUSTOM usulan Mira (indikator engine MiraTrade saja). */
export interface MiraCustomBotDraft {
  name: string;
  symbol: string;
  timeframe: string;
  fastIndicator: string;
  fastPeriod: number;
  slowIndicator: string;
  slowPeriod: number;
  crossDirection: string;
  rsiOversold: number;
  rsiOverbought: number;
  maxPositions: number;
  confirmations: Array<{
    id: string; indicator: string; period: number; operator: string;
    compareKind: string; value: number; compareIndicator: string;
    comparePeriod: number; appliesTo: string;
  }>;
  takeProfitPoints: number;
  stopLossPoints: number;
  maxDailyDrawdownPct: number;
  maxSpreadPoints: number;
  note: string;
}

interface ChatMessage {
  id: string;
  ts: number;
  role: 'user' | 'assistant';
  text: string;
  proposal?: (MiraProposal & { status: 'menunggu' | 'diterapkan' | 'ditolak' }) | null;
  customDraft?: (MiraCustomBotDraft & { status: 'menunggu' | 'diterapkan' | 'ditolak' }) | null;
}

interface MiraStatus {
  configured: boolean;
  planId: PlanId;
  quota: number;
  used: number;
  remaining: number;
  locked: boolean;
}

interface MiraAssistantViewProps {
  language: Language;
  planId: PlanId;
  getIdToken: () => Promise<string>;
  onApplyProposal: (proposal: MiraProposal) => void;
  onApplyCustomDraft?: (draft: MiraCustomBotDraft) => void;
  onOpenPlans: () => void;
}

function CodeBlock({ code, language }: { code: string; language: Language }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="my-2 overflow-hidden rounded-xl border border-slate-700 bg-black/70">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Pine Script</span>
        <button
          type="button"
          onClick={() => void copy()}
          className="flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-black hover:bg-amber-300"
        >
          <Copy className="h-3 w-3" />
          {copied ? (language === 'id' ? 'Tersalin' : 'Copied') : language === 'id' ? 'Salin kode' : 'Copy code'}
        </button>
      </div>
      <pre className="max-h-80 overflow-auto whitespace-pre px-3 py-2.5 font-mono text-[11px] leading-relaxed text-emerald-100">
        {code}
      </pre>
    </div>
  );
}

function renderMessageText(text: string, language: Language) {
  const parts = text.split(/```(?:pine|pinescript)?\n?([\s\S]*?)```/g);
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <CodeBlock key={i} code={part.replace(/\n$/, '')} language={language} />
    ) : (
      <span key={i} className="whitespace-pre-wrap">{part}</span>
    )
  );
}

const HISTORY_LOCAL_KEY = 'miratrade-mira-history-v1';

function newMessageId(): string {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadLocalHistory(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(HISTORY_LOCAL_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((m) => m && m.text) : [];
  } catch {
    return [];
  }
}

export function MiraAssistantView({
  language,
  planId,
  getIdToken,
  onApplyProposal,
  onApplyCustomDraft,
  onOpenPlans,
}: MiraAssistantViewProps) {
  const id = language === 'id';
  const [status, setStatus] = useState<MiraStatus | null>(null);
  const greeting: ChatMessage = {
    id: 'greeting',
    ts: 0,
    role: 'assistant',
    text: id
      ? 'Halo, saya Mira, AI quant kamu. Minta saya buatkan indikator/strategi Pine Script (mis. Ichimoku gold M5), draf bot custom, atau analisis backtest — draf bot tersimpan ke Robot Saya sesudah kamu menekan Setujui, demo dulu ya.'
      : 'Hello, I am Mira, your AI quant. Ask me for Pine Script indicators/strategies (e.g. Ichimoku gold M5), a custom bot draft, or backtest analysis — approved drafts are saved to My Robots, demo first.',
  };
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const local = loadLocalHistory();
    return local.length ? local : [greeting];
  });
  const historyLoadedRef = useRef(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const authFetch = useCallback(
    async (path: string, init?: RequestInit) => {
      const token = await getIdToken().catch(() => '');
      return fetch(path, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init?.headers || {}),
        },
      });
    },
    [getIdToken]
  );

  useEffect(() => {
    let alive = true;
    authFetch('/api/mira-assistant/status')
      .then((r) => r.json())
      .then((data) => {
        if (alive && data?.ok) setStatus(data as MiraStatus);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [authFetch, planId]);

  // Histori persisten: muat dari server (Firestore per pengguna);
  // localStorage jadi fallback agar tidak hilang saat pindah tab/refresh.
  useEffect(() => {
    let alive = true;
    authFetch('/api/mira-assistant/history')
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        if (data?.ok && Array.isArray(data.messages) && data.messages.length) {
          setMessages(data.messages);
        }
        historyLoadedRef.current = true;
      })
      .catch(() => {
        historyLoadedRef.current = true;
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!historyLoadedRef.current) return;
    const real = messages.filter((m) => m.id !== 'greeting');
    try {
      localStorage.setItem(HISTORY_LOCAL_KEY, JSON.stringify(real.slice(-100)));
    } catch {
      // abaikan kuota localStorage
    }
    const t = setTimeout(() => {
      void authFetch('/api/mira-assistant/history', {
        method: 'PUT',
        body: JSON.stringify({ messages: real.slice(-100) }),
      }).catch(() => null);
    }, 600);
    return () => clearTimeout(t);
  }, [messages, authFetch]);

  const clearHistory = async () => {
    setMessages([greeting]);
    try {
      localStorage.removeItem(HISTORY_LOCAL_KEY);
    } catch {
      // abaikan
    }
    await authFetch('/api/mira-assistant/history', { method: 'DELETE' }).catch(() => null);
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, sending]);

  const locked = status ? status.locked : planId === 'BASIC';

  const send = async () => {
    const text = input.trim();
    if (!text || sending || locked) return;
    setInput('');
    setError(null);
    const history = messages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, { id: newMessageId(), ts: Date.now(), role: 'user', text }]);
    setSending(true);
    try {
      const res = await authFetch('/api/mira-assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ text, history }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(
          data?.error ||
            (id ? 'Asisten Mira sedang tidak bisa menjawab.' : 'Mira is unavailable right now.')
        );
        if (typeof data?.quota === 'number') {
          setStatus((prev) =>
            prev
              ? { ...prev, quota: data.quota, used: data.used ?? prev.used, remaining: data.remaining ?? 0, locked: data.quota === 0 }
              : prev
          );
        }
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: newMessageId(),
          ts: Date.now(),
          role: 'assistant',
          text: String(data.reply || ''),
          proposal: data.proposal ? { ...data.proposal, status: 'menunggu' as const } : null,
          customDraft: data.customDraft ? { ...data.customDraft, status: 'menunggu' as const } : null,
        },
      ]);
      setStatus((prev) =>
        prev
          ? { ...prev, quota: data.quota, used: data.used, remaining: data.remaining }
          : prev
      );
    } catch {
      setError(id ? 'Koneksi ke Asisten Mira gagal.' : 'Connection to Mira failed.');
    } finally {
      setSending(false);
    }
  };

  const decideProposal = (index: number, approve: boolean) => {
    const m = messages[index];
    if (!m?.proposal || m.proposal.status !== 'menunggu') return;
    if (approve) onApplyProposal(m.proposal);
    setMessages((prev) =>
      prev.map((x, i) =>
        i === index && x.proposal
          ? { ...x, proposal: { ...x.proposal, status: approve ? ('diterapkan' as const) : ('ditolak' as const) } }
          : x
      )
    );
  };

  const decideDraft = (index: number, approve: boolean) => {
    const m = messages[index];
    if (!m?.customDraft || m.customDraft.status !== 'menunggu') return;
    if (approve) onApplyCustomDraft?.(m.customDraft);
    setMessages((prev) =>
      prev.map((x, i) =>
        i === index && x.customDraft
          ? { ...x, customDraft: { ...x.customDraft, status: approve ? ('diterapkan' as const) : ('ditolak' as const) } }
          : x
      )
    );
  };

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-x border-amber-400/25 bg-[#0B0F17] text-slate-100">
        <div className="flex items-center gap-3 border-b border-amber-400/15 bg-gradient-to-r from-amber-500/15 via-transparent to-transparent px-3 py-2">
          {MIRA_VIDEOS[sending ? 'kerja' : 'sapa'] ? (
            <video
              className="h-9 w-9 flex-none rounded-xl border border-amber-400/40 object-cover"
              src={MIRA_VIDEOS[sending ? 'kerja' : 'sapa'].video}
              poster={MIRA_VIDEOS[sending ? 'kerja' : 'sapa'].poster}
              autoPlay
              muted
              loop
              playsInline
              aria-label="Animasi Mira"
            />
          ) : (
            <div className="flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-amber-400/40 bg-black/60 text-amber-300">
              <Bot className="h-6 w-6" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-bold tracking-wide text-amber-200">
              Asisten Mira AI <Sparkles className="h-3.5 w-3.5" />
            </p>
            <p className="truncate text-[11px] text-slate-400">
              {locked
                ? id
                  ? 'Khusus paket Advanced & Pro'
                  : 'Advanced & Pro plans only'
                : status
                  ? id
                    ? `Kuota bulan ini: ${status.remaining} dari ${status.quota} balasan tersisa`
                    : `This month: ${status.remaining} of ${status.quota} replies left`
                  : id
                    ? 'Memeriksa kuota…'
                    : 'Checking quota…'}
            </p>
          </div>
          {!locked && messages.length > 1 && (
            <button
              type="button"
              onClick={() => void clearHistory()}
              title={id ? 'Hapus histori chat' : 'Clear chat history'}
              aria-label={id ? 'Hapus histori chat' : 'Clear chat history'}
              className="flex h-9 w-9 flex-none items-center justify-center rounded-full border border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>

        {locked ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-6 py-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-amber-400/40 bg-amber-500/10 text-amber-300">
              <Lock className="h-7 w-7" />
            </div>
            <p className="text-base font-bold text-amber-100">
              {id ? 'Asisten Mira terkunci di paket Basic' : 'Mira Assistant is locked on Basic'}
            </p>
            <p className="max-w-sm text-sm leading-relaxed text-slate-400">
              {id
                ? 'Halo, saya Mira. Saya bisa membantu menjawab soal fitur dan paket, membaca ringkasan akunmu, dan mengusulkan pengaturan bot GRID — tersedia di paket Advanced (500 balasan/bulan) dan Pro (2.000 balasan/bulan). Paket Basic, termasuk masa promo, belum termasuk Asisten Mira.'
                : 'Hello, I am Mira. I can help with features and plans, read your account summary, and suggest GRID bot settings — available on Advanced (500 replies/month) and Pro (2,000 replies/month). Basic, including the promo period, does not include Mira Assistant.'}
            </p>
            <button
              type="button"
              onClick={onOpenPlans}
              className="mt-1 rounded-full bg-amber-400 px-5 py-2.5 text-sm font-bold text-black transition hover:bg-amber-300"
            >
              {id ? 'Upgrade ke Advanced / Pro' : 'Upgrade to Advanced / Pro'}
            </button>
          </div>
        ) : (
          <>
            <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain px-3 py-3">
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`max-w-[88%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'self-end bg-amber-400 font-medium text-black'
                      : 'self-start border border-slate-700/70 bg-slate-900 text-slate-100'
                  }`}
                >
                  {renderMessageText(m.text, language)}
                  {m.customDraft && (
                    <div className="mt-2.5 rounded-xl border border-amber-400/30 bg-black/50 px-3 py-2.5">
                      <p className="text-xs font-bold text-amber-200">
                        {id ? 'Draf bot CUSTOM (Belajar/demo dulu)' : 'CUSTOM bot draft (demo first)'}
                      </p>
                      <p className="mt-0.5 text-sm text-slate-100">
                        {m.customDraft.name}: {m.customDraft.symbol} {m.customDraft.timeframe},{' '}
                        {m.customDraft.fastIndicator}({m.customDraft.fastPeriod}) x{' '}
                        {m.customDraft.slowIndicator}({m.customDraft.slowPeriod})
                        {m.customDraft.confirmations?.length ? ` + ${m.customDraft.confirmations.length} konfirmasi` : ''}
                        , TP {m.customDraft.takeProfitPoints} poin, SL {m.customDraft.stopLossPoints} poin
                      </p>
                      {m.customDraft.note ? (
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{m.customDraft.note}</p>
                      ) : null}
                      {m.customDraft.status === 'menunggu' ? (
                        <div className="mt-2 flex gap-2">
                          <button type="button" onClick={() => decideDraft(i, true)} className="flex items-center gap-1 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-black hover:bg-amber-300">
                            <Check className="h-3.5 w-3.5" /> {id ? 'Setujui' : 'Approve'}
                          </button>
                          <button type="button" onClick={() => decideDraft(i, false)} className="flex items-center gap-1 rounded-full border border-slate-600 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800">
                            <X className="h-3.5 w-3.5" /> {id ? 'Abaikan' : 'Dismiss'}
                          </button>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] font-semibold text-slate-400">
                          {m.customDraft.status === 'diterapkan'
                            ? id ? '✓ Sudah diterapkan — bot draf tersimpan di Robot Saya (Baru dari Asisten Mira), periksa lalu aktifkan mode Belajar/demo' : '✓ Applied — draft bot saved in My Robots (New from Mira Assistant), review then start in demo'
                            : id ? 'Diabaikan' : 'Dismissed'}
                        </p>
                      )}
                    </div>
                  )}
                  {m.proposal && (
                    <div className="mt-2.5 rounded-xl border border-amber-400/30 bg-black/50 px-3 py-2.5">
                      <p className="text-xs font-bold text-amber-200">
                        {id ? 'Usulan pengaturan bot' : 'Bot setting suggestion'}
                      </p>
                      <p className="mt-0.5 text-sm text-slate-100">{m.proposal.label}</p>
                      {m.proposal.status === 'menunggu' ? (
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => decideProposal(i, true)}
                            className="flex items-center gap-1 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-black hover:bg-amber-300"
                          >
                            <Check className="h-3.5 w-3.5" /> {id ? 'Setujui' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => decideProposal(i, false)}
                            className="flex items-center gap-1 rounded-full border border-slate-600 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                          >
                            <X className="h-3.5 w-3.5" /> {id ? 'Abaikan' : 'Dismiss'}
                          </button>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] font-semibold text-slate-400">
                          {m.proposal.status === 'diterapkan'
                            ? id
                              ? '✓ Diterapkan ke draf konfigurasi bot'
                              : '✓ Applied to bot config draft'
                            : id
                              ? 'Diabaikan'
                              : 'Dismissed'}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {sending && (
                <div className="flex items-center gap-3 self-start rounded-2xl border border-amber-400/25 bg-slate-900 px-3 py-2.5">
                  {MIRA_VIDEOS.kerja ? (
                    <video
                      className="h-14 w-14 flex-none rounded-xl object-cover"
                      src={MIRA_VIDEOS.kerja.video}
                      poster={MIRA_VIDEOS.kerja.poster}
                      autoPlay
                      muted
                      loop
                      playsInline
                      aria-label="Mira sedang bekerja"
                    />
                  ) : null}
                  <div>
                    <p className="text-sm font-semibold text-amber-200">
                      {id ? 'Mira sedang berpikir…' : 'Mira is thinking…'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {id
                        ? 'Sedang membuatkan jawaban / draf bot untukmu, tunggu sebentar ya.'
                        : 'Preparing your answer / bot draft, one moment.'}
                    </p>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
            {status && !status.configured && (
              <p className="mx-3 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {id
                  ? 'Asisten Mira belum aktif di server (env OPENAI_API_KEY belum diisi pengelola di Railway).'
                  : 'Mira Assistant is not active on the server yet (OPENAI_API_KEY env not set).'}
              </p>
            )}
            {error && (
              <p className="mx-3 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </p>
            )}
            <div className="flex shrink-0 items-end gap-2 border-t border-amber-400/15 px-3 py-2.5">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                maxLength={2000}
                placeholder={id ? 'Tanya Mira…' : 'Ask Mira…'}
                className="max-h-28 min-h-[42px] min-w-0 flex-1 resize-none rounded-2xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-amber-400/60"
              />
              <button
                type="button"
                onClick={() => void send()}
                disabled={sending || !input.trim()}
                aria-label={id ? 'Kirim' : 'Send'}
                className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-amber-400 text-black transition hover:bg-amber-300 disabled:opacity-40"
              >
                <Send className="h-4.5 w-4.5" />
              </button>
            </div>
            <p className="shrink-0 px-4 pb-2 text-center text-[10px] leading-relaxed text-slate-500">
              {id
                ? 'Mira membantu edukasi & pengaturan. Bukan saran investasi, bukan janji profit — demo dulu, paham dulu, baru real.'
                : 'Mira helps with education & settings. Not investment advice, no profit promise — demo first.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
