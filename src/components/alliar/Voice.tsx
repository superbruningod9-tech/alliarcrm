import { useRef, useState } from "react";
import { Loader2, Mic, MicOff, Square } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { aiAssist } from "@/lib/ai.functions";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type VoiceStatus = "idle" | "requesting" | "listening" | "processing" | "denied" | "error" | "unsupported";

type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: any) => void) | null;
  start: () => void;
  stop: () => void;
};

/**
 * Captura de microfone real via Web Speech API, com permissão solicitada somente no clique.
 * Nenhum áudio é gravado, enviado ou armazenado: apenas o texto final é devolvido.
 */
export function useVoice(onText: (t: string) => void) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const recRef = useRef<RecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const textRef = useRef("");

  const supported = () => Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const stop = () => {
    try { recRef.current?.stop(); } catch {}
    try { streamRef.current?.getTracks().forEach((t) => t.stop()); } catch {}
    streamRef.current = null;
  };

  const start = async () => {
    setError(null);
    setTranscript("");
    textRef.current = "";

    if (!supported()) {
      setStatus("unsupported");
      setError("Este navegador não possui reconhecimento de voz. Use o campo de texto.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("unsupported");
      setError("Captura de microfone indisponível neste navegador. Use o campo de texto.");
      return;
    }

    setStatus("requesting");
    try {
      // Permissão explícita somente após o clique do usuário.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      stream.getTracks().forEach((t) => t.stop()); // a SpeechRecognition abrirá sua própria captura
    } catch {
      setStatus("denied");
      setError("Permissão de microfone negada. Habilite nas configurações do navegador ou digite a mensagem.");
      return;
    }

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    try {
      const s: RecognitionLike = new SR();
      s.lang = "pt-BR";
      s.continuous = true;
      s.interimResults = false;
      s.onresult = (e: any) => {
        const final = Array.from(e.results as ArrayLike<any>)
          .filter((r: any) => r.isFinal)
          .map((r: any) => r[0]?.transcript ?? "")
          .join(" ");
        if (final.trim()) {
          textRef.current = `${textRef.current} ${final}`.trim();
          setTranscript(textRef.current);
        }
      };
      s.onerror = (e: any) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          setStatus("denied");
          setError("Permissão de microfone negada. Use o campo de texto.");
        } else if (e.error === "no-speech") {
          setStatus("error");
          setError("Não foi possível ouvir a fala. Tente novamente ou digite.");
        } else if (e.error === "audio-capture") {
          setStatus("error");
          setError("Microfone não encontrado. Verifique o dispositivo.");
        } else if (e.error !== "aborted") {
          setStatus("error");
          setError(`Falha na transcrição (${e.error}). Use o campo de texto.`);
        }
      };
      s.onend = () => {
        recRef.current = null;
        streamRef.current = null;
        const text = textRef.current.trim();
        if (!text) {
          setStatus((prev) => (prev === "denied" || prev === "error" || prev === "unsupported" ? prev : "error"));
          setError((prev) => prev ?? "Nenhuma fala reconhecida. Tente novamente ou digite.");
          return;
        }
        setStatus("processing");
        onText(text);
        setStatus("idle");
      };
      recRef.current = s;
      setStatus("listening");
      s.start();
    } catch {
      setStatus("error");
      setError("Não foi possível iniciar a captura de voz. Use o campo de texto.");
    }
  };

  const toggle = () => {
    if (recRef.current) {
      stop();
      return;
    }
    void start();
  };

  return {
    rec: status === "listening" || status === "requesting",
    status,
    error,
    transcript,
    toggle,
    supported: supported(),
  };
}

/** Records a voice note, then asks the AI to turn it into a CRM summary. */
export function VoiceButton({ onText, label = "Resumo de voz" }: { onText: (t: string) => void; label?: string }) {
  const ai = useServerFn(aiAssist);
  const [busy, setBusy] = useState(false);
  const voice = useVoice(async (t) => {
    setBusy(true);
    try {
      const r = await ai({ data: { task: "summary", context: "", messages: [{ role: "user", content: t }] } });
      if (r.error) { toast.error(r.error); onText(t); } else onText(r.text);
    } finally { setBusy(false); }
  });

  if (!voice.supported) {
    return (
      <Button variant="secondary" size="sm" onClick={() => toast.info("Use o campo de texto: este navegador não suporta voz.")}>
        <MicOff className="size-3.5" /> {label}
      </Button>
    );
  }

  return (
    <Button
      variant={voice.rec ? "destructive" : "secondary"}
      size="sm"
      onClick={voice.toggle}
      disabled={busy || voice.status === "processing"}
      title={voice.error ?? undefined}
    >
      {busy || voice.status === "processing" ? <Loader2 className="size-3.5 animate-spin" /> : voice.rec ? <Square className="size-3.5 animate-pulse" /> : <Mic className="size-3.5" />}
      {busy || voice.status === "processing" ? "Resumindo…" : voice.rec ? "Parar e resumir" : voice.status === "denied" ? "Permissão negada — digitar" : voice.status === "error" ? "Tentar novamente / digitar" : label}
    </Button>
  );
}
