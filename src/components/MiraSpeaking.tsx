import React from 'react';

// Template Mira Bicara (31 Des 2026): komponen dipakai ulang untuk Mira
// hidup + lipsync. Cutout transparan resmi Mira (background foto sudah
// dihilangkan, menyatu background utama), napas halus, kedip berkala,
// kepala miring mengikuti arah EA aktif, dan mulut bergerak mengikuti
// amplitudo suara asli bila audioUrl diberikan (WebAudio analyser).
// Bila hanya teks, suara memakai speechSynthesis perangkat dan mulut
// mengikuti ritme bicara selama suara berjalan (bukan amplitudo asli,
// dinyatakan apa adanya). Lipsync amplitudo = mulut mengikuti keras-
// lembut suara, bukan membentuk huruf persis manusia.

const MIRA_IMG = 'https://miralive-ai.pages.dev/mira.png';
const MIRA_TALK_IMG = 'https://miralive-ai.pages.dev/mira-talk.png';

export interface MiraSpeakingProps {
  /** Teks yang dibacakan saat speakSignal berubah (>0). */
  speechText?: string;
  /** Naikkan nilai ini untuk memicu Mira bicara speechText. */
  speakSignal?: number;
  /** URL audio asli; mulut mengikuti amplitudo suara ini. */
  audioUrl?: string;
  /** Arah pandang kepala, derajat -12..12 (mengikuti EA aktif). */
  lookAngleDeg?: number;
  sizePx?: number;
  onSpeakingChange?: (speaking: boolean) => void;
}

export const MiraSpeaking: React.FC<MiraSpeakingProps> = ({
  speechText,
  speakSignal = 0,
  audioUrl,
  lookAngleDeg = 0,
  sizePx = 190,
  onSpeakingChange,
}) => {
  const [speaking, setSpeaking] = React.useState(false);
  const [mouth, setMouth] = React.useState(0); // 0 tertutup .. 1 terbuka
  const [blink, setBlink] = React.useState(false);
  const rafRef = React.useRef<number>(0);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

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

  const stopAll = React.useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeak(false);
  }, [setSpeak]);

  const speak = React.useCallback(() => {
    stopAll();
    if (audioUrl) {
      const audio = new Audio(audioUrl);
      audio.crossOrigin = 'anonymous';
      audioRef.current = audio;
      let analyser: AnalyserNode | null = null;
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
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
      audio.onplay = () => {
        setSpeak(true);
        tick();
      };
      audio.onended = () => stopAll();
      audio.onerror = () => stopAll();
      void audio.play().catch(() => stopAll());
      return;
    }
    if (speechText && 'speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(speechText);
      utter.lang = 'id-ID';
      utter.rate = 1.02;
      const voices = window.speechSynthesis.getVoices();
      const female = voices.find(
        (v) => v.lang.startsWith('id') && /female|perempuan|zira|gadis/i.test(v.name),
      ) || voices.find((v) => v.lang.startsWith('id'));
      if (female) utter.voice = female;
      const started = Date.now();
      const tick = () => {
        // Ritme bicara: gelombang tidak beraturan selama suara berjalan.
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
    }
  }, [audioUrl, speechText, setSpeak, stopAll]);

  React.useEffect(() => {
    if (speakSignal > 0) speak();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speakSignal]);

  React.useEffect(() => stopAll, [stopAll]);

  const tilt = Math.max(-12, Math.min(12, lookAngleDeg));
  return (
    <div
      className="relative select-none"
      style={{ width: sizePx * 0.52, height: sizePx }}
      aria-label={speaking ? 'Mira sedang bicara' : 'Mira'}
    >
      <style>{`@keyframes miraBreath{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-3px) scale(1.012)}}`}</style>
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
          className="h-full w-full object-contain drop-shadow-[0_0_18px_rgba(34,211,238,0.35)]"
        />
        {/* Mulut bicara: overlay cutout mulut terbuka, opasitas = amplitudo */}
        <img
          src={MIRA_TALK_IMG}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain"
          style={{
            opacity: speaking ? Math.min(0.95, mouth) : 0,
            clipPath: 'ellipse(9% 3.2% at 42% 17.6%)',
            transition: 'opacity 60ms linear',
          }}
        />
        {/* Kedip: kelopak tipis di area mata */}
        <div
          aria-hidden="true"
          className="absolute rounded-full bg-[#1c1410]/85"
          style={{
            left: '31%',
            top: '11.2%',
            width: '27%',
            height: blink ? '1.5%' : '0%',
            transition: 'height 70ms ease',
          }}
        />
      </div>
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
