import React from 'react';
import type { MiraGesture } from './miraTalkSegments';

// Template Mira Bicara (31 Des 2026): komponen dipakai ulang untuk Mira
// hidup + lipsync + template gerak. Cutout transparan resmi Mira
// (background foto sudah dihilangkan, menyatu background utama), napas
// halus, kedip berkala, kepala miring mengikuti arah EA yang ditunjuk,
// dan mulut bergerak mengikuti amplitudo suara asli bila audioUrl
// diberikan (WebAudio analyser). Bila hanya teks, suara memakai
// speechSynthesis perangkat dan mulut mengikuti ritme bicara selama
// suara berjalan (bukan amplitudo asli, dinyatakan apa adanya).
// Lipsync amplitudo = mulut mengikuti keras-lembut suara, bukan
// membentuk huruf persis manusia.
//
// Suara penjelasan dinamis: jalur utama endpoint TTS MiraTrade
// /api/mira/tts dengan suara perempuan Muse eksplisit
// avocado_v2:MAI_01 (bukan default laki-laki); audio asli yang kembali
// diputar dengan lipsync amplitudo analyser. Bila endpoint belum
// terkonfigurasi/gagal, fallback speechSynthesis perangkat dengan
// suara perempuan (tidak pernah memilih suara laki-laki) dan sumber
// suara dilaporkan lewat onVoiceSourceChange supaya UI melabeli jujur.
//
// Template gerak (gesture): tunjuk kiri/kanan, buka tangan, angguk,
// senyum. Ini transform CSS pada cutout utuh (condong/geser/skala +
// penanda cahaya), JUJUR bukan rigging tulang dan bukan animasi tangan
// terpisah — tangan pada foto tidak digerakkan sendiri.

const MIRA_IMG = 'https://miralive-ai.pages.dev/mira.png';
const MIRA_TALK_IMG = 'https://miralive-ai.pages.dev/mira-talk.png';

export type { MiraGesture };

/** Suara perempuan Muse yang wajib dipakai jalur TTS Mira. */
export const MIRA_TTS_VOICE = 'avocado_v2:MAI_01';

export type MiraVoiceSource =
  | 'mai01'
  | 'device-fallback'
  | 'quota-exhausted-device'
  | 'device-no-female-voice';

export interface MiraVoiceQuotaInfo {
  remaining: number;
  quota: number;
  exhausted: boolean;
}

export interface MiraSpeakingProps {
  /** Teks yang dibacakan saat speakSignal berubah (>0). */
  speechText?: string;
  /** Naikkan nilai ini untuk memicu Mira bicara speechText. */
  speakSignal?: number;
  /** Naikkan nilai ini untuk menghentikan suara yang sedang berjalan. */
  stopSignal?: number;
  /** URL audio asli; mulut mengikuti amplitudo suara ini (analyser). */
  audioUrl?: string;
  /** Arah pandang kepala, derajat -12..12 (mengikuti EA yang ditunjuk). */
  lookAngleDeg?: number;
  /** Template gerak CSS cutout; ganti per segmen bicara. */
  gesture?: MiraGesture;
  /** Bahasa suara; bawaan Indonesia. */
  language?: 'id' | 'en';
  /**
   * Endpoint TTS Mira (POST {text, voice, language} -> audio).
   * Bawaan /api/mira/tts; kosongkan untuk langsung fallback perangkat.
   */
  ttsEndpoint?: string;
  /** Token login untuk endpoint TTS; tanpa token endpoint menolak. */
  getIdToken?: () => Promise<string>;
  /** Sumber suara yang benar-benar dipakai segmen terakhir. */
  onVoiceSourceChange?: (source: MiraVoiceSource) => void;
  /**
   * ID satu penjelasan utuh: server memotong kuota 1 per penjelasan,
   * segmen lanjutannya tidak dipotong lagi.
   */
  explanationId?: string;
  /** Sisa kuota suara dari server sesudah segmen ini. */
  onQuotaChange?: (info: MiraVoiceQuotaInfo) => void;
  sizePx?: number;
  /** 'circle' = avatar bulat berbingkai emas/cyan seperti chat melayang, tanpa kotak background. */
  variant?: 'full' | 'circle';
  onSpeakingChange?: (speaking: boolean) => void;
}

const GESTURE_TRANSFORM: Record<MiraGesture, string> = {
  idle: 'translateX(0) rotate(0deg) scale(1)',
  'point-left': 'translateX(-8px) rotate(-6deg) scale(1.02)',
  'point-right': 'translateX(8px) rotate(6deg) scale(1.02)',
  'open-hands': 'translateY(-3px) rotate(0deg) scale(1.05)',
  nod: 'translateY(0) rotate(0deg) scale(1.01)',
  smile: 'translateY(-2px) rotate(-1.5deg) scale(1.025)',
};

export const MiraSpeaking: React.FC<MiraSpeakingProps> = ({
  speechText,
  speakSignal = 0,
  stopSignal = 0,
  audioUrl,
  lookAngleDeg = 0,
  gesture = 'idle',
  language = 'id',
  ttsEndpoint = '/api/mira/tts',
  getIdToken,
  onVoiceSourceChange,
  explanationId,
  onQuotaChange,
  sizePx = 190,
  variant = 'full',
  onSpeakingChange,
}) => {
  const [speaking, setSpeaking] = React.useState(false);
  const [mouth, setMouth] = React.useState(0); // 0 tertutup .. 1 terbuka
  const [blink, setBlink] = React.useState(false);
  const rafRef = React.useRef<number>(0);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);

  const setSpeak = React.useCallback(
    (v: boolean) => {
      setSpeaking(v);
      onSpeakingChange?.(v);
      if (!v) setMouth(0);
    },
    [onSpeakingChange],
  );

  // Kedip berkala 2,8-4,6 detik.
  React.useEffect(() => {
    let alive = true;
    let t: number;
    const loop = () => {
      t = window.setTimeout(() => {
        if (!alive) return;
        setBlink(true);
        window.setTimeout(() => alive && setBlink(false), 140);
        loop();
      }, 2800 + Math.random() * 1800);
    };
    loop();
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, []);

  const speakSeqRef = React.useRef(0);
  const stopAll = React.useCallback(() => {
    speakSeqRef.current += 1;
    cancelAnimationFrame(rafRef.current);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeak(false);
  }, [setSpeak]);

  const ttsCacheRef = React.useRef(new Map<string, string>());

  const playAudio = React.useCallback(
    (url: string, revokeOnEnd: boolean) => {
      const audio = new Audio(url);
      audio.crossOrigin = 'anonymous';
      audioRef.current = audio;
      let analyser: AnalyserNode | null = null;
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaElementSource(audio);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        analyser.connect(ctx.destination);
      } catch {
        analyser = null;
      }
      const data = new Uint8Array(256);
      const tick = () => {
        if (analyser) {
          // Amplitudo audio asli: RMS gelombang suara saat ini.
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / data.length);
          setMouth(Math.min(1, Math.max(0, (rms - 0.015) * 9)));
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      const finish = () => {
        if (revokeOnEnd) URL.revokeObjectURL(url);
        stopAll();
      };
      audio.onplay = () => {
        setSpeak(true);
        tick();
      };
      audio.onended = finish;
      audio.onerror = finish;
      void audio.play().catch(finish);
    },
    [setSpeak, stopAll],
  );

  const speakDevice = React.useCallback((quotaExhausted = false) => {
    if (!speechText || !('speechSynthesis' in window)) {
      onVoiceSourceChange?.('device-no-female-voice');
      return;
    }
    const langPrefix = language === 'en' ? 'en' : 'id';
    const voices = window.speechSynthesis.getVoices();
    const inLang = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
    // Suara perempuan saja: utamakan nama perempuan, lalu suara
    // berbahasa sama yang namanya bukan laki-laki. Bila hanya ada
    // suara laki-laki, jangan bicara (teks segmen tetap tampil di UI)
    // daripada memakai suara laki-laki default.
    const female =
      inLang.find((v) => /female|perempuan|gadis|zira|samantha|aria|jenny|google bahasa indonesia/i.test(v.name)) ||
      inLang.find((v) => !/male|laki|ardi|budi|david|daniel|george/i.test(v.name));
    if (!female) {
      onVoiceSourceChange?.('device-no-female-voice');
      return;
    }
    onVoiceSourceChange?.(quotaExhausted ? 'quota-exhausted-device' : 'device-fallback');
    const utter = new SpeechSynthesisUtterance(speechText);
    utter.lang = language === 'en' ? 'en-US' : 'id-ID';
    utter.rate = 1.02;
    utter.voice = female;
    const started = Date.now();
    const tick = () => {
      // Ritme bicara: gelombang tidak beraturan selama suara berjalan.
      // speechSynthesis tidak memberi amplitudo, jadi ini ritme,
      // bukan amplitudo asli (amplitudo asli hanya jalur audio TTS).
      const t = (Date.now() - started) / 1000;
      const v = Math.abs(Math.sin(t * 9.1) * 0.6 + Math.sin(t * 15.7) * 0.4);
      setMouth(Math.min(1, v));
      rafRef.current = requestAnimationFrame(tick);
    };
    utter.onstart = () => {
      setSpeak(true);
      tick();
    };
    utter.onend = () => stopAll();
    utter.onerror = () => stopAll();
    window.speechSynthesis.speak(utter);
  }, [speechText, language, setSpeak, stopAll, onVoiceSourceChange]);

  const speak = React.useCallback(() => {
    stopAll();
    const seq = ++speakSeqRef.current;
    if (audioUrl) {
      onVoiceSourceChange?.('mai01');
      playAudio(audioUrl, false);
      return;
    }
    if (!speechText) return;
    if (!ttsEndpoint) {
      speakDevice();
      return;
    }
    // Jalur utama: TTS Mira suara perempuan avocado_v2:MAI_01.
    // Cache per teks supaya pengulangan segmen tidak memanggil ulang.
    const cacheKey = `${language}:${speechText}`;
    const cached = ttsCacheRef.current.get(cacheKey);
    if (cached) {
      onVoiceSourceChange?.('mai01');
      playAudio(cached, false);
      return;
    }
    void (async () => {
      try {
        const token = getIdToken ? await getIdToken().catch(() => '') : '';
        const res = await fetch(ttsEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ text: speechText, voice: MIRA_TTS_VOICE, language, explanationId }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.startsWith('audio/')) {
          const data = await res.json().catch(() => null);
          if (data && typeof data.remaining === 'number' && typeof data.quota === 'number') {
            onQuotaChange?.({
              remaining: data.remaining,
              quota: data.quota,
              exhausted: data.code === 'voice_quota_exhausted' || data.remaining <= 0,
            });
          }
          const err = new Error(`tts ${res.status}`) as Error & { code?: string };
          err.code = data?.code;
          throw err;
        }
        const remainingHeader = Number(res.headers.get('x-mira-voice-quota-remaining'));
        const quotaHeader = Number(res.headers.get('x-mira-voice-quota-total'));
        if (Number.isFinite(remainingHeader) && Number.isFinite(quotaHeader) && quotaHeader > 0) {
          onQuotaChange?.({ remaining: remainingHeader, quota: quotaHeader, exhausted: remainingHeader <= 0 });
        }
        const blob = await res.blob();
        if (seq !== speakSeqRef.current) return; // sudah diganti/dihentikan
        const url = URL.createObjectURL(blob);
        if (ttsCacheRef.current.size >= 24) {
          const first = ttsCacheRef.current.keys().next().value;
          if (first) {
            URL.revokeObjectURL(ttsCacheRef.current.get(first) as string);
            ttsCacheRef.current.delete(first);
          }
        }
        ttsCacheRef.current.set(cacheKey, url);
        onVoiceSourceChange?.('mai01');
        playAudio(url, false);
      } catch (err) {
        if (seq !== speakSeqRef.current) return;
        // Kuota habis / TTS gagal / belum terhubung: Mira tetap
        // bergerak, teks tampil, suara cadangan perangkat berlabel.
        speakDevice((err as { code?: string })?.code === 'voice_quota_exhausted');
      }
    })();
  }, [audioUrl, speechText, language, ttsEndpoint, getIdToken, explanationId, onQuotaChange, playAudio, speakDevice, stopAll, onVoiceSourceChange]);

  React.useEffect(() => {
    if (speakSignal > 0) speak();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speakSignal]);

  React.useEffect(() => {
    if (stopSignal > 0) stopAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopSignal]);

  React.useEffect(() => stopAll, [stopAll]);

  const tilt = Math.max(-12, Math.min(12, lookAngleDeg));
  const pointing = gesture === 'point-left' || gesture === 'point-right';
  return (
    <div
      className={
        variant === 'circle'
          ? 'relative select-none overflow-hidden rounded-full border-2 border-amber-300 shadow-[0_0_0_2px_rgba(34,211,238,0.55),0_0_22px_rgba(245,197,66,0.35)]'
          : 'relative select-none'
      }
      style={
        variant === 'circle'
          ? { width: sizePx, height: sizePx, background: 'transparent' }
          : { width: sizePx * 0.52, height: sizePx }
      }
      data-mira-gesture={gesture}
      aria-label={speaking ? 'Mira sedang bicara' : 'Mira'}
    >
      <style>{`
        @keyframes miraBreath{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-3px) scale(1.012)}}
        @keyframes miraNod{0%,100%{transform:translateY(0) rotate(0deg)}35%{transform:translateY(4px) rotate(1.6deg)}70%{transform:translateY(1px) rotate(-0.6deg)}}
        @keyframes miraPointBob{0%,100%{margin-left:0}50%{margin-left:var(--mira-point-bob,0px)}}
        @keyframes miraGlowPulse{0%,100%{opacity:.45}50%{opacity:1}}
      `}</style>
      {/* Lapisan gesture: transform template pada cutout utuh. */}
      <div
        className="absolute inset-0"
        style={{
          transform: GESTURE_TRANSFORM[gesture],
          transition: 'transform 550ms cubic-bezier(.34,1.4,.64,1)',
          transformOrigin: '50% 82%',
          animation:
            gesture === 'nod'
              ? 'miraNod 950ms ease-in-out infinite'
              : pointing
                ? 'miraPointBob 1.1s ease-in-out infinite'
                : undefined,
          ['--mira-point-bob' as string]: gesture === 'point-left' ? '-4px' : '4px',
        }}
      >
        {/* Lapisan napas + miring kepala mengikuti EA yang ditunjuk. */}
        <div
          className="absolute inset-0"
          style={{
            animation: 'miraBreath 3.6s ease-in-out infinite',
            transform: `rotate(${tilt * 0.25}deg)`,
            transition: 'transform 600ms ease',
            transformOrigin: '50% 18%',
          }}
        >
          <img
            src={MIRA_IMG}
            alt="Mira AI"
            draggable={false}
            className={
              variant === 'circle'
                ? 'h-full w-full object-cover object-[50%_0%]'
                : 'h-full w-full object-contain drop-shadow-[0_0_18px_rgba(34,211,238,0.35)]'
            }
          />
          {/* Mulut bicara: overlay cutout mulut terbuka, opasitas = amplitudo/ritme */}
          <img
            src={MIRA_TALK_IMG}
            alt=""
            aria-hidden="true"
            draggable={false}
            className={
              variant === 'circle'
                ? 'absolute inset-0 h-full w-full object-cover object-[50%_0%]'
                : 'absolute inset-0 h-full w-full object-contain'
            }
            style={{
              opacity: speaking ? Math.min(0.95, mouth) : 0,
              clipPath:
              variant === 'circle'
                ? 'ellipse(10% 7% at 42% 38%)'
                : 'ellipse(9% 3.2% at 42% 17.6%)',
              transition: 'opacity 60ms linear',
            }}
          />
          {/* Senyum: lengkung tipis di area mulut + cahaya hangat. */}
          {gesture === 'smile' && (
            <svg
              aria-hidden="true"
              viewBox="0 0 40 16"
              className="absolute drop-shadow-[0_0_5px_rgba(251,191,36,0.8)]"
              style={{
                left: '35%',
                top: variant === 'circle' ? '35%' : '16.4%',
                width: '15%',
              }}
            >
              <path d="M4 3 Q20 15 36 3" fill="none" stroke="#fda4af" strokeWidth="3" strokeLinecap="round" />
            </svg>
          )}
          {/* Kedip: kelopak tipis di area mata */}
          <div
            aria-hidden="true"
            className="absolute rounded-full bg-[#1c1410]/85"
            style={{
              left: '31%',
              top: variant === 'circle' ? '24%' : '11.2%',
              width: '27%',
              height: blink ? (variant === 'circle' ? '3%' : '1.5%') : '0%',
              transition: 'height 70ms ease',
            }}
          />
        </div>
      </div>

      {/* Penanda tunjuk: panah cahaya ke arah EA yang disebut. */}
      {pointing && (
        <span
          aria-hidden="true"
          className="absolute top-[38%] text-cyan-300 drop-shadow-[0_0_6px_rgba(34,211,238,0.9)]"
          style={{
            [gesture === 'point-left' ? 'left' : 'right']: variant === 'circle' ? 2 : -14,
            animation: 'miraGlowPulse 1.1s ease-in-out infinite',
            fontSize: 20,
            lineHeight: 1,
          }}
        >
          {gesture === 'point-left' ? '◀' : '▶'}
        </span>
      )}
      {/* Buka tangan: lengkung cahaya di dua sisi badan. */}
      {gesture === 'open-hands' && (
        <>
          {(['left', 'right'] as const).map((side) => (
            <span
              key={side}
              aria-hidden="true"
              className="absolute top-[30%] h-[34%] w-4 rounded-full border-cyan-300/70"
              style={{
                [side]: variant === 'circle' ? 2 : -10,
                borderLeftWidth: side === 'left' ? 2 : 0,
                borderRightWidth: side === 'right' ? 2 : 0,
                animation: 'miraGlowPulse 1.4s ease-in-out infinite',
              }}
            />
          ))}
        </>
      )}
      {speaking && (
        <span className="absolute -right-2 top-2 flex gap-0.5" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="w-1 rounded bg-cyan-300"
              style={{ height: 4 + mouth * (8 + i * 3), transition: 'height 70ms linear' }}
            />
          ))}
        </span>
      )}
    </div>
  );
};
