import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Check, Lock, Send, Sparkles, X } from 'lucide-react';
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

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  proposal?: (MiraProposal & { status: 'menunggu' | 'diterapkan' | 'ditolak' }) | null;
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
  onOpenPlans: () => void;
}

export function MiraAssistantView({
  language,
  planId,
  getIdToken,
  onApplyProposal,
  onOpenPlans,
}: MiraAssistantViewProps) {
  const id = language === 'id';
  const [status, setStatus] = useState<MiraStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text: id
        ? 'Halo, saya Mira. Tanya saya soal fitur, paket, bot GRID, atau minta usulan pengaturan bot — perubahan hanya saya terapkan sesudah kamu menekan Setujui.'
        : 'Hello, I am Mira. Ask me about features, plans, GRID bots, or request a bot setting suggestion — changes apply only after you tap Approve.',
    },
  ]);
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

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const locked = status ? status.locked : planId === 'BASIC';

  const send = async () => {
    const text = input.trim();
    if (!text || sending || locked) return;
    setInput('');
    setError(null);
    const history = messages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, { role: 'user', text }]);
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
          role: 'assistant',
          text: String(data.reply || ''),
          proposal: data.proposal ? { ...data.proposal, status: 'menunggu' as const } : null,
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
    setMessages((prev) =>
      prev.map((m, i) => {
        if (i !== index || !m.proposal || m.proposal.status !== 'menunggu') return m;
        if (approve) onApplyProposal(m.proposal);
        return {
          ...m,
          proposal: { ...m.proposal, status: approve ? ('diterapkan' as const) : ('ditolak' as const) },
        };
      })
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-3 pb-24 pt-3">
      <div className="overflow-hidden rounded-3xl border border-amber-400/25 bg-[#0B0F17] text-slate-100 shadow-xl">
        <div className="flex items-center gap-3 border-b border-amber-400/15 bg-gradient-to-r from-amber-500/15 via-transparent to-transparent px-4 py-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-amber-400/40 bg-black/60 text-amber-300">
            <Bot className="h-6 w-6" />
          </div>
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
        </div>

        {locked ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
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
            <div className="flex max-h-[55vh] min-h-[320px] flex-col gap-2.5 overflow-y-auto px-3 py-3">
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'self-end bg-amber-400 font-medium text-black'
                      : 'self-start border border-slate-700/70 bg-slate-900 text-slate-100'
                  }`}
                >
                  {m.text}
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
                <div className="self-start rounded-2xl border border-slate-700/70 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-400">
                  {id ? 'Mira sedang mengetik…' : 'Mira is typing…'}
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
            <div className="flex items-end gap-2 border-t border-amber-400/15 px-3 py-3">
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
                className="max-h-28 min-h-[42px] flex-1 resize-none rounded-2xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-amber-400/60"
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
            <p className="px-4 pb-3 text-center text-[10px] leading-relaxed text-slate-500">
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
