import { Mic, MicOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LanguageCode } from '../../../shared/types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function formatSpeechError(code: string | undefined, language: LanguageCode): string {
  const isId = language === 'id';
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return isId
        ? 'Izin mikrofon / Speech ditolak. Aktifkan izin Mikrofon di browser & macOS Privacy Settings.'
        : 'Microphone / Speech permission denied. Allow Mic in browser & OS Privacy Settings.';
    case 'audio-capture':
      return isId
        ? 'Mikrofon tidak ditemukan atau sedang dipakai aplikasi lain.'
        : 'No microphone detected or microphone is busy.';
    case 'network':
      return isId
        ? 'Layanan suara Chrome butuh koneksi ke server Google Speech (network error). Alternatif: gunakan Dikte macOS (fn+fn) di kolom ketik.'
        : 'Browser speech service hit a network error. Tip: you can also use OS dictation in the input box.';
    case 'no-speech':
      return isId
        ? 'Tidak ada suara terdeteksi. Coba bicara lebih dekat ke mikrofon.'
        : 'No speech detected. Try speaking closer to the microphone.';
    default:
      return isId
        ? `Gagal merekam suara (${code || 'unknown'}).`
        : `Voice capture failed (${code || 'unknown'}).`;
  }
}

interface VoiceMicButtonProps {
  language: LanguageCode;
  disabled?: boolean;
  onTranscript: (text: string, isFinal: boolean) => void;
  onListeningChange?: (listening: boolean) => void;
  titleStart?: string;
  titleStop?: string;
  titleUnsupported?: string;
  popupAlign?: 'left' | 'right';
  className?: string;
}

/**
 * Toggle voice-to-text microphone button using Web Speech API with
 * pre-flight getUserMedia permission prompt and clear error feedback.
 */
export function VoiceMicButton({
  language,
  disabled = false,
  onTranscript,
  onListeningChange,
  titleStart = 'Record voice to text',
  titleStop = 'Stop recording',
  titleUnsupported = 'Voice recognition is not supported in this browser',
  popupAlign = 'left',
  className = '',
}: VoiceMicButtonProps) {
  const [listening, setListening] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const stoppedManuallyRef = useRef(false);
  const errorTimerRef = useRef<number | undefined>(undefined);
  const onTranscriptRef = useRef(onTranscript);
  const onListeningRef = useRef(onListeningChange);
  onTranscriptRef.current = onTranscript;
  onListeningRef.current = onListeningChange;

  const supported = getSpeechRecognitionCtor() !== null;

  useEffect(() => {
    return () => {
      stoppedManuallyRef.current = true;
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    };
  }, []);

  const showError = (msg: string) => {
    setErrorMsg(msg);
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => setErrorMsg(null), 6500);
  };

  const updateListening = (next: boolean) => {
    setListening(next);
    onListeningRef.current?.(next);
  };

  const handleToggle = async () => {
    if (disabled) return;
    setErrorMsg(null);

    if (!supported) {
      showError(titleUnsupported);
      return;
    }

    if (listening && recognitionRef.current) {
      stoppedManuallyRef.current = true;
      recognitionRef.current.stop();
      return;
    }

    // Trigger native browser/OS microphone permission prompt first on macOS/Chrome
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        for (const track of stream.getTracks()) {
          track.stop();
        }
      } catch (err) {
        const errName = err instanceof DOMException ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          showError(formatSpeechError('not-allowed', language));
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          showError(formatSpeechError('audio-capture', language));
        } else {
          showError(formatSpeechError('audio-capture', language));
        }
        return;
      }
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      showError(titleUnsupported);
      return;
    }

    const recognition = new Ctor();
    recognition.lang = language === 'id' ? 'id-ID' : 'en-US';
    recognition.interimResults = true;
    recognition.continuous = true;
    stoppedManuallyRef.current = false;

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      const parts: string[] = [];
      let hasFinal = false;
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res?.[0]?.transcript?.trim() ?? '';
        if (piece) parts.push(piece);
        if (res?.isFinal) hasFinal = true;
      }
      const joined = parts.join(' ').trim();
      if (joined) {
        onTranscriptRef.current(joined, hasFinal);
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (event.error === 'aborted' && stoppedManuallyRef.current) {
        return;
      }
      console.warn('[VoiceMicButton] SpeechRecognition error:', event.error);
      showError(formatSpeechError(event.error, language));
      recognitionRef.current = null;
      updateListening(false);
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      updateListening(false);
    };

    try {
      recognitionRef.current = recognition;
      recognition.start();
      updateListening(true);
    } catch (err) {
      console.warn('[VoiceMicButton] Failed to start recognition:', err);
      recognitionRef.current = null;
      updateListening(false);
      showError(formatSpeechError(undefined, language));
    }
  };

  return (
    <div className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => void handleToggle()}
        disabled={disabled}
        title={!supported ? titleUnsupported : listening ? titleStop : titleStart}
        className={`inline-flex items-center justify-center rounded-md border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
          listening
            ? 'border-rose-400 bg-rose-500/25 text-rose-200 animate-pulse shadow-sm shadow-rose-500/40'
            : supported
              ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400 hover:text-cyan-300'
              : 'border-slate-800 bg-slate-900/60 text-slate-500'
        } ${className}`}
      >
        {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
      </button>

      {errorMsg && (
        <div
          role="alert"
          className={`absolute bottom-full ${
            popupAlign === 'right' ? 'right-0' : 'left-0'
          } z-50 mb-2 w-64 rounded-lg border border-rose-500/50 bg-slate-950/95 px-2.5 py-2 text-[10px] leading-relaxed text-rose-200 shadow-xl backdrop-blur`}
        >
          {errorMsg}
        </div>
      )}
    </div>
  );
}
