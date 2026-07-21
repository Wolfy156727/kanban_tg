import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API_BASE_URL } from '../shared/config/api';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const MAX_SECONDS = 60;

interface VoiceTaskButtonProps {
  token: string;
  boardId: string;
  showToast: (message: string, type?: 'success' | 'error') => void;
  onCreated: () => void;
}

/**
 * Dictate a task right in the mini app: tap to record, tap to stop —
 * the audio goes through the same transcribe→analyse pipeline as the bot.
 */
export default function VoiceTaskButton({ token, boardId, showToast, onCreated }: VoiceTaskButtonProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'recording' | 'processing'>('idle');
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);

  // Release the mic, recorder and timer if the button unmounts mid-recording
  // (e.g. token/board clears and the button disappears) — otherwise the stream
  // and the interval keep running in the background.
  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
    try { recorderRef.current?.stop(); } catch { /* already stopped */ }
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const pickMimeType = (): string => {
    const MR: any = (window as any).MediaRecorder;
    if (!MR?.isTypeSupported) return '';
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    return candidates.find((m) => MR.isTypeSupported(m)) || '';
  };

  const stopRecording = () => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    try { recorderRef.current?.stop(); } catch { /* already stopped */ }
    setState('processing');
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || !(window as any).MediaRecorder) {
      showToast(t('voice_not_supported'), 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setSeconds(0);
        const type = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type });
        if (blob.size < 1024) { setState('idle'); return; } // accidental tap
        await upload(blob, type);
      };
      recorder.start();
      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setSeconds(0);
      setState('recording');
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred('light');
      timerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setSeconds(elapsed);
        if (elapsed >= MAX_SECONDS) stopRecording();
      }, 500);
    } catch (err) {
      console.error('mic access failed', err);
      showToast(t('voice_mic_denied'), 'error');
    }
  };

  const upload = async (blob: Blob, mimeType: string) => {
    try {
      const ext = /mp4/.test(mimeType) ? 'm4a' : /ogg/.test(mimeType) ? 'ogg' : 'webm';
      const form = new FormData();
      form.append('file', blob, `voice.${ext}`);
      form.append('boardId', boardId);
      const resp = await fetch(`${API_BASE_URL}/voice/tasks`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data: any = await resp.json().catch(() => ({}));
      if (resp.ok) {
        showToast(`🎙 ${data.task?.title || t('voice_task_created')}`, 'success');
        onCreated();
      } else if (data.error === 'not_a_task') {
        showToast(t('voice_not_a_task'), 'error');
      } else if (data.error === 'no_speech') {
        showToast(t('voice_no_speech'), 'error');
      } else {
        showToast(t('error'), 'error');
      }
    } catch (err) {
      console.error('voice upload failed', err);
      showToast(t('error'), 'error');
    } finally {
      setState('idle');
    }
  };

  const handleClick = () => {
    if (state === 'recording') stopRecording();
    else if (state === 'idle') startRecording();
  };

  return (
    <button
      onClick={handleClick}
      disabled={state === 'processing'}
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 9rem)' }}
      className={cn(
        "fixed right-[6.75rem] w-16 h-16 rounded-[22px] shadow-brand-2xl flex flex-col items-center justify-center z-40 active:scale-90 transition-all ring-4",
        state === 'recording'
          ? "bg-brand-danger text-white ring-brand-danger/30 animate-pulse"
          : "bg-surface text-brand-accent ring-white/20 border border-brand-accent/30"
      )}
    >
      {state === 'processing' ? (
        <Loader2 size={26} className="animate-spin" />
      ) : state === 'recording' ? (
        <>
          <Square size={20} fill="currentColor" />
          <span className="text-[9px] font-semibold mt-0.5 tabular-nums">{seconds}s</span>
        </>
      ) : (
        <Mic size={28} />
      )}
    </button>
  );
}
