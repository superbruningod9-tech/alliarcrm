import { useState, useRef, useEffect, useMemo, useCallback, type ClipboardEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AnimatePresence, motion } from "framer-motion";
import {
  Sparkles,
  X,
  Send,
  Loader2,
  Copy,
  Check,
  Minimize2,
  Maximize2,
  RotateCcw,
  Terminal,
  AlertCircle,
  RefreshCw,
  Zap,
  CheckCircle2,
  XCircle,
  Mic,
  MicOff,
  Square,
  Paperclip,
  FileText,
  Film,
} from "lucide-react";
import { toast } from "sonner";
import { useApp, type Lead, type Stage } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { loadUserApiKeys, type UserApiKeys } from "@/lib/api-keys";
import { copilotChat } from "@/lib/ai.functions";
import {
  researchCompany,
  answerB2BQuestion,
  suggestB2BSearchTerms,
  suggestB2BRegions,
  diagnoseB2BSearch,
} from "@/lib/b2b-ai.functions";
import { useAiConfig } from "@/hooks/useAiConfig";
import { analyzeForgottenOpportunities, analyzeLeadContext } from "@/lib/radar-intelligence";
import { brl } from "@/lib/pix";
import {
  buildCopilotContext,
  buildCopilotSystemPrompt,
  clearPersistedMessages,
  describePendingAction,
  getStorageKey,
  loadPersistedMessages,
  MUTATING_TOOLS,
  parseCopilotOutput,
  prepareHistoryForModel,
  savePersistedMessages,
  VALID_ROUTES,
  type CopilotDebugEntry,
  type CopilotHistoryItem,
  type CopilotPendingAction,
  type CopilotToolCall,
  type CopilotToolResult,
} from "@/lib/copilot-tools";
import {
  buildAttachmentPromptBlock,
  parseDataUrl,
  processCopilotFile,
  type CopilotAttachment,
} from "@/lib/copilot-attachments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/* eslint-disable @typescript-eslint/no-explicit-any */
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: any) => void) | null;
  start: () => void;
  stop: () => void;
};

interface ResearchField {
  key: "company" | "cnpj" | "phone";
  label: string;
  value: string;
  source: string;
}

interface ResearchPreview {
  fields: ResearchField[];
  applied: boolean;
}

interface ChatAttachmentDisplay {
  id: string;
  name: string;
  kind: CopilotAttachment["kind"];
  previewUrl?: string | undefined;
  meta?: string | undefined;
}

interface ChatMessage {
  id: string;
  sender: "user" | "copilot";
  text: string;
  timestamp: string;
  attachments?: ChatAttachmentDisplay[] | undefined;
  research?: ResearchPreview | undefined;
  executedTools?: { name: string; summary: string; ok: boolean }[] | undefined;
  pendingActions?: CopilotPendingAction[] | undefined;
  quickReplies?: string[] | undefined;
  isError?: boolean | undefined;
  retryPrompt?: string | undefined;
}

const MAX_TOOL_ROUNDS = 4;
const VOICE_COOLDOWN_MS = 1500;

function createWelcomeMessage(userName?: string): ChatMessage {
  const firstName = userName?.split(" ")[0] || "vendedor";
  return {
    id: "welcome-1",
    sender: "copilot",
    text: `Olá, ${firstName}! Sou seu Copiloto de IA do Alliar CRM. Posso consultar seus leads, navegar pelo sistema, analisar fotos/vídeos/arquivos, ouvir sua voz e executar ações no funil com sua confirmação.`,
    timestamp: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
    quickReplies: ["Resumo do meu funil atual", "Quais leads devo abordar hoje?"],
  };
}

export function AiCopilot({ activePath }: { activePath?: string }) {
  const { user } = useAuth();
  const app = useApp();
  const navigate = useNavigate();
  const aiConfig = useAiConfig("copilot");

  const runCopilotServer = useServerFn(copilotChat);
  const runResearch = useServerFn(researchCompany);

  const runB2BAnswer = useServerFn(answerB2BQuestion);
  const runSuggestTerms = useServerFn(suggestB2BSearchTerms);
  const runSuggestRegions = useServerFn(suggestB2BRegions);
  const runDiagnose = useServerFn(diagnoseB2BSearch);

  const storageKey = useMemo(() => getStorageKey(app.tenantId, user?.id), [app.tenantId, user?.id]);

  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [userKeys, setUserKeys] = useState<UserApiKeys>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [researchSelections, setResearchSelections] = useState<Record<string, string[]>>({});
  const [debugLogs, setDebugLogs] = useState<CopilotDebugEntry[]>([]);

  // Anexos pendentes (foto, vídeo, PDF, planilha, texto)
  const [pendingAttachments, setPendingAttachments] = useState<CopilotAttachment[]>([]);
  const [processingFiles, setProcessingFiles] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Modo de voz contínuo com cooldown de 1,5s, mute e parar
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voicePreview, setVoicePreview] = useState("");
  const [voiceCountdown, setVoiceCountdown] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const voiceActiveRef = useRef(false);
  const voiceMutedRef = useRef(false);
  const voiceCooldownRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceFinalRef = useRef("");
  const voiceInterimRef = useRef("");
  const loadingRef = useRef(false);
  const sendMessageRef = useRef<
    (text: string, isRetry?: boolean, extraAttachments?: CopilotAttachment[]) => Promise<void>
  >(async () => {});

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const saved = loadPersistedMessages<ChatMessage>(storageKey);
    return saved ?? [createWelcomeMessage(app.userName)];
  });

  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);

  // Recarrega histórico quando trocar de tenant ou usuário
  useEffect(() => {
    const saved = loadPersistedMessages<ChatMessage>(storageKey);
    setMessages(saved ?? [createWelcomeMessage(app.userName)]);
  }, [storageKey]);

  // Persiste histórico automaticamente
  useEffect(() => {
    savePersistedMessages(storageKey, messages);
  }, [storageKey, messages]);

  // Carrega chaves BYOK do usuário
  useEffect(() => {
    if (user?.id) {
      void loadUserApiKeys(user.id, app.tenantId ?? "").then(setUserKeys);
    }
  }, [user?.id, app.tenantId, open]);

  // Rola até o final das mensagens
  useEffect(() => {
    if (open && !minimized) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, minimized, loading]);

  const clearVoiceCooldown = useCallback(() => {
    if (voiceCooldownRef.current) {
      clearTimeout(voiceCooldownRef.current);
      voiceCooldownRef.current = null;
    }
    setVoiceCountdown(false);
  }, []);

  const stopRecognitionHardware = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {}
    recRef.current = null;
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    streamRef.current = null;
  }, []);

  const stopVoiceMode = useCallback(() => {
    voiceActiveRef.current = false;
    voiceMutedRef.current = false;
    setVoiceActive(false);
    setVoiceMuted(false);
    setVoicePreview("");
    voiceFinalRef.current = "";
    voiceInterimRef.current = "";
    clearVoiceCooldown();
    stopRecognitionHardware();
  }, [clearVoiceCooldown, stopRecognitionHardware]);

  // Garante limpeza ao desmontar
  useEffect(() => {
    return () => {
      voiceActiveRef.current = false;
      clearVoiceCooldown();
      stopRecognitionHardware();
    };
  }, [clearVoiceCooldown, stopRecognitionHardware]);

  // Contextual help from `TabTour` -> open copilot with a ready prompt (not auto-send).
  useEffect(() => {
    const handler = (e: Event) => {
      const prompt = (e as CustomEvent<{ prompt?: string }>).detail?.prompt;
      if (!prompt) return;
      setOpen(true);
      setMinimized(false);
      setInput(prompt);
    };
    window.addEventListener("alliar:ask-copilot", handler);
    return () => window.removeEventListener("alliar:ask-copilot", handler);
  }, []);

  const scheduleVoiceAutoSend = useCallback(() => {
    clearVoiceCooldown();
    const combined = `${voiceFinalRef.current} ${voiceInterimRef.current}`.trim();
    if (!combined || voiceMutedRef.current || !voiceActiveRef.current) return;

    setVoiceCountdown(true);
    voiceCooldownRef.current = setTimeout(() => {
      voiceCooldownRef.current = null;
      setVoiceCountdown(false);
      if (!voiceActiveRef.current || voiceMutedRef.current) return;

      const spoken = `${voiceFinalRef.current} ${voiceInterimRef.current}`.trim();
      voiceFinalRef.current = "";
      voiceInterimRef.current = "";
      setVoicePreview("");

      if (!spoken) return;
      if (loadingRef.current) {
        // Se a IA ainda estiver respondendo, tenta novamente logo após terminar
        voiceFinalRef.current = spoken;
        setVoicePreview(spoken);
        scheduleVoiceAutoSend();
        return;
      }
      void sendMessageRef.current(spoken);
    }, VOICE_COOLDOWN_MS);
  }, [clearVoiceCooldown]);

  const startRecognitionSession = useCallback(async () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Reconhecimento de voz não suportado neste navegador.");
      toast.error("Seu navegador não suporta reconhecimento de voz.");
      stopVoiceMode();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const rec: SpeechRecognitionLike = new SpeechRec();
      rec.lang = "pt-BR";
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (e: any) => {
        if (!voiceActiveRef.current || voiceMutedRef.current) return;
        let finalChunk = "";
        let interimChunk = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          const t = String(r[0]?.transcript ?? "");
          if (r.isFinal) finalChunk += `${t} `;
          else interimChunk += `${t} `;
        }
        if (finalChunk.trim()) {
          voiceFinalRef.current = `${voiceFinalRef.current} ${finalChunk}`.trim();
        }
        voiceInterimRef.current = interimChunk.trim();
        const combined = `${voiceFinalRef.current} ${voiceInterimRef.current}`.trim();
        setVoicePreview(combined);
        if (combined) {
          scheduleVoiceAutoSend();
        }
      };

      rec.onerror = (e: any) => {
        const err = String(e?.error ?? "");
        if (err === "not-allowed" || err === "service-not-allowed") {
          setVoiceError("Permissão do microfone negada.");
          stopVoiceMode();
          return;
        }
        if (err === "no-speech" || err === "aborted") return;
        setVoiceError(`Erro de voz: ${err}`);
      };

      rec.onend = () => {
        // Mantém escuta contínua enquanto modo voz estiver ativo e não mutado
        if (voiceActiveRef.current && !voiceMutedRef.current) {
          try {
            rec.start();
          } catch {
            // Ignora se já estiver reiniciando
          }
        }
      };

      recRef.current = rec;
      rec.start();
      setVoiceError(null);
    } catch (e) {
      setVoiceError(e instanceof Error ? e.message : "Não foi possível acessar o microfone.");
      stopVoiceMode();
    }
  }, [scheduleVoiceAutoSend, stopVoiceMode]);

  const startVoiceMode = useCallback(async () => {
    voiceActiveRef.current = true;
    voiceMutedRef.current = false;
    setVoiceActive(true);
    setVoiceMuted(false);
    setVoiceError(null);
    setVoicePreview("");
    voiceFinalRef.current = "";
    voiceInterimRef.current = "";
    await startRecognitionSession();
  }, [startRecognitionSession]);

  const toggleVoiceMute = useCallback(async () => {
    if (!voiceActiveRef.current) return;
    if (!voiceMutedRef.current) {
      // Mutar áudio
      voiceMutedRef.current = true;
      setVoiceMuted(true);
      clearVoiceCooldown();
      stopRecognitionHardware();
      toast.info("Microfone mutado.");
    } else {
      // Desmutar áudio
      voiceMutedRef.current = false;
      setVoiceMuted(false);
      await startRecognitionSession();
      toast.info("Microfone reativado.");
    }
  }, [clearVoiceCooldown, startRecognitionSession, stopRecognitionHardware]);

  const activeAiModel = useMemo(() => {
    if (userKeys.geminiKey) return { name: "Google Gemini (BYOK)", type: "byok" as const };
    if (userKeys.openaiKey) return { name: "OpenAI GPT-4o-mini (BYOK)", type: "byok" as const };
    if (userKeys.groqKey) return { name: "Groq Llama 3.3 (BYOK)", type: "byok" as const };
    return { name: "Alliar Intelligence (Servidor)", type: "server" as const };
  }, [userKeys]);

  const buildLiveContext = useCallback(() => {
    const tenantName = app.tenants.find((t) => t.id === app.tenantId)?.name || "Alliar";
    const activeFilters: Record<string, string> = {};
    if (typeof window !== "undefined" && window.location.search) {
      const sp = new URLSearchParams(window.location.search);
      sp.forEach((v, k) => {
        activeFilters[k] = v;
      });
    }
    const radarAlerts = analyzeForgottenOpportunities(app.leads ?? [])
      .slice(0, 5)
      .map(
        (op) => `${op.lead.name} (${op.lead.company}): ${brl(op.lead.value)} - ${op.reasonLabel}`,
      );

    if (radarAlerts.length) {
      activeFilters["radarAlerts"] = radarAlerts.join(" | ");
    }

    return buildCopilotContext({
      activePath,
      tenantId: app.tenantId,
      tenantName,
      structure: app.structure,
      userName: app.userName,
      leads: app.leads ?? [],
      selectedLeadId: app.selected,
      activeFilters: Object.keys(activeFilters).length ? activeFilters : undefined,
    });
  }, [activePath, app.tenants, app.tenantId, app.structure, app.userName, app.leads, app.selected]);

  /**
   * Calls the configured AI provider with full history + optional multimodal image frames.
   * Never falls back to canned/mocked text.
   */
  async function callModelProvider(
    systemPrompt: string,
    history: CopilotHistoryItem[],
    attachments: CopilotAttachment[],
  ): Promise<{ text: string; provider: string }> {
    const errors: string[] = [];
    const imageUrls = attachments.flatMap((a) => a.imageDataUrls ?? []).slice(0, 4);

    if (userKeys.geminiKey) {
      try {
        const contents = history
          .filter((m) => m.content?.trim())
          .map((m, idx, arr) => {
            const isLastUser = idx === arr.length - 1 && m.role === "user";
            const parts: any[] = [{ text: m.content }];
            if (isLastUser && imageUrls.length) {
              for (const url of imageUrls) {
                const parsed = parseDataUrl(url);
                if (parsed) {
                  parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } });
                }
              }
            }
            return { role: m.role === "assistant" ? "model" : "user", parts };
          });

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(userKeys.geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig: { temperature: 0.35, maxOutputTokens: 1024 },
            }),
          },
        );
        if (res.ok) {
          const data = (await res.json()) as {
            candidates?: { content?: { parts?: { text?: string }[] } }[];
          };
          const reply = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (reply) return { text: reply, provider: "Google Gemini" };
          errors.push("Gemini retornou resposta vazia.");
        } else {
          errors.push(`Gemini HTTP ${res.status}`);
        }
      } catch (e) {
        errors.push(`Gemini: ${e instanceof Error ? e.message : "erro de rede"}`);
      }
    }

    if (userKeys.openaiKey) {
      try {
        const openAiMessages = history.map((m, idx) => {
          const isLastUser = idx === history.length - 1 && m.role === "user";
          if (isLastUser && imageUrls.length) {
            return {
              role: "user",
              content: [
                { type: "text", text: m.content },
                ...imageUrls.map((url) => ({ type: "image_url", image_url: { url } })),
              ],
            };
          }
          return { role: m.role, content: m.content };
        });

        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${userKeys.openaiKey}`,
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            messages: [{ role: "system", content: systemPrompt }, ...openAiMessages],
            temperature: 0.4,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: { message?: { content?: string } }[];
          };
          const reply = data.choices?.[0]?.message?.content?.trim();
          if (reply) return { text: reply, provider: "OpenAI GPT-4o-mini" };
          errors.push("OpenAI retornou resposta vazia.");
        } else {
          errors.push(`OpenAI HTTP ${res.status}`);
        }
      } catch (e) {
        errors.push(`OpenAI: ${e instanceof Error ? e.message : "erro de rede"}`);
      }
    }

    if (userKeys.groqKey) {
      const groqModels = ["openai/gpt-oss-20b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"];
      for (const groqModel of groqModels) {
        try {
          const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${userKeys.groqKey}`,
            },
            body: JSON.stringify({
              model: groqModel,
              messages: [
                { role: "system", content: systemPrompt },
                ...history
                  .filter((m) => m.content?.trim())
                  .map((m) => ({ role: m.role, content: m.content })),
              ],
              temperature: 0.4,
              max_completion_tokens: 1024,
              stream: false,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              choices?: { message?: { content?: string } }[];
            };
            const reply = data.choices?.[0]?.message?.content?.trim();
            if (reply) return { text: reply, provider: `Groq (${groqModel})` };
            errors.push(`Groq (${groqModel}) retornou resposta vazia.`);
          } else {
            errors.push(`Groq (${groqModel}) HTTP ${res.status}`);
            if (res.status === 404) continue;
            break;
          }
        } catch (e) {
          errors.push(`Groq (${groqModel}): ${e instanceof Error ? e.message : "erro de rede"}`);
          break;
        }
      }
    }

    if (!aiConfig.confirmPaidUse()) {
      throw new Error("Uso pago de IA não autorizado ou limite mensal atingido.");
    }

    const serverRes = await runCopilotServer({
      data: {
        system: systemPrompt,
        messages: history.slice(-40).map((m) => ({
          role: m.role,
          content: m.content.slice(0, 12000),
        })),
      },
    });
    if (serverRes.text && !serverRes.error) {
      return { text: serverRes.text, provider: "Alliar Intelligence (Servidor)" };
    }

    const detail = [serverRes.error, ...errors].filter(Boolean).join(" · ");
    throw new Error(detail || "Nenhum provedor de IA disponível no momento.");
  }

  /**
   * Executes a single read-only or UI/navigation tool against live app state.
   */
  async function executeReadOrUiTool(
    call: CopilotToolCall,
  ): Promise<{ result: CopilotToolResult; research?: { fields: ResearchField[] } | undefined }> {
    const args = call.arguments;
    const leads = app.leads ?? [];

    if (call.name === "search_leads") {
      const query = String(args["query"] ?? "")
        .trim()
        .toLowerCase();
      const stage = args["stage"] ? String(args["stage"]) : undefined;
      const temp = args["temp"] ? String(args["temp"]) : undefined;
      const limit =
        typeof args["limit"] === "number" ? Math.min(Math.max(args["limit"], 1), 20) : 10;

      const filtered = leads
        .filter((l) => {
          if (stage && l.stage !== stage) return false;
          if (temp && l.temp !== temp) return false;
          if (query) {
            const hay = `${l.name} ${l.company} ${l.phone} ${l.cnpj ?? ""}`.toLowerCase();
            if (!hay.includes(query)) return false;
          }
          return true;
        })
        .slice(0, limit)
        .map((l) => ({
          id: l.id,
          name: l.name,
          company: l.company,
          phone: l.phone,
          stage: l.stage,
          temp: l.temp,
          value: l.value,
          cnpj: l.cnpj,
        }));

      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `${filtered.length} lead(s) encontrado(s)`,
          data: filtered,
        },
      };
    }

    if (call.name === "get_lead_details") {
      const leadId = args["leadId"] ? String(args["leadId"]) : undefined;
      const query = args["query"] ? String(args["query"]).toLowerCase() : undefined;
      const found =
        (leadId ? leads.find((l) => l.id === leadId) : undefined) ??
        (query
          ? leads.find((l) => `${l.name} ${l.company} ${l.phone}`.toLowerCase().includes(query))
          : undefined) ??
        (app.selected ? leads.find((l) => l.id === app.selected) : undefined);

      if (!found) {
        return {
          result: {
            toolCallId: call.id,
            name: call.name,
            ok: false,
            summary: "Lead não encontrado",
          },
        };
      }
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `Detalhes carregados: ${found.name}`,
          data: found,
        },
      };
    }

    if (call.name === "get_pipeline_summary") {
      const byStage: Record<string, { count: number; value: number }> = {};
      let totalValue = 0;
      for (const l of leads) {
        byStage[l.stage] ??= { count: 0, value: 0 };
        byStage[l.stage]!.count += 1;
        byStage[l.stage]!.value += Number(l.value) || 0;
        totalValue += Number(l.value) || 0;
      }
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `Funil: ${leads.length} leads (${brl(totalValue)})`,
          data: { totalLeads: leads.length, totalValue, byStage },
        },
      };
    }

    if (call.name === "get_radar_opportunities") {
      const limit =
        typeof args["limit"] === "number" ? Math.min(Math.max(args["limit"], 1), 15) : 6;
      const ops = analyzeForgottenOpportunities(leads)
        .slice(0, limit)
        .map((op) => ({
          leadId: op.lead.id,
          name: op.lead.name,
          company: op.lead.company,
          phone: op.lead.phone,
          stage: op.lead.stage,
          value: op.lead.value,
          reason: op.reasonLabel,
        }));
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `Radar: ${ops.length} oportunidade(s) prioritária(s)`,
          data: ops,
        },
      };
    }

    if (call.name === "analyze_lead_context") {
      const leadId = args["leadId"] ? String(args["leadId"]) : undefined;
      const query = args["query"] ? String(args["query"]).toLowerCase() : undefined;
      const found =
        (leadId ? leads.find((l) => l.id === leadId) : undefined) ??
        (query
          ? leads.find((l) => `${l.name} ${l.company} ${l.phone}`.toLowerCase().includes(query))
          : undefined) ??
        (app.selected ? leads.find((l) => l.id === app.selected) : undefined);

      if (!found) {
        return {
          result: {
            toolCallId: call.id,
            name: call.name,
            ok: false,
            summary: "Lead não encontrado para diagnóstico",
          },
        };
      }
      const diagnosis = analyzeLeadContext(found);
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `Diagnóstico: ${found.name}`,
          data: { leadId: found.id, name: found.name, company: found.company, ...diagnosis },
        },
      };
    }

    if (call.name === "get_tickets_and_referrals") {
      const openTickets = (app.tickets ?? []).filter((t) => !t.resolvedAt);
      const referrals = app.referrals ?? [];
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `${openTickets.length} chamado(s) aberto(s) · ${referrals.length} indicação(ões)`,
          data: {
            openTicketsCount: openTickets.length,
            totalTicketsCount: (app.tickets ?? []).length,
            openTickets: openTickets.slice(0, 8),
            referralsCount: referrals.length,
            referrals: referrals.slice(0, 8),
          },
        },
      };
    }

    if (call.name === "get_team_and_metrics") {
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `${(app.members ?? []).length} membro(s) · ${(app.stages ?? []).length} etapa(s)`,
          data: {
            members: (app.members ?? []).map((m) => ({
              userId: m.user_id,
              name: m.display_name,
              role: m.role,
              email: m.email,
            })),
            stages: app.stages ?? [],
            commissionRate: app.commissionRate,
            structure: app.structure,
          },
        },
      };
    }

    if (call.name === "navigate_to") {
      const path = String(args["path"] ?? "");
      if (!VALID_ROUTES.includes(path)) {
        return {
          result: {
            toolCallId: call.id,
            name: call.name,
            ok: false,
            summary: `Rota inválida: ${path}`,
          },
        };
      }
      await navigate({ to: path as never });
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `Navegou para ${path}`,
          data: { path },
        },
      };
    }

    if (call.name === "select_lead") {
      const leadId = String(args["leadId"] ?? "");
      const found = leads.find((l) => l.id === leadId);
      if (!found) {
        return {
          result: {
            toolCallId: call.id,
            name: call.name,
            ok: false,
            summary: `Lead ${leadId} não encontrado`,
          },
        };
      }
      app.select(found.id);
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `Ficha aberta: ${found.name}`,
          data: { id: found.id, name: found.name, company: found.company },
        },
      };
    }

    if (call.name === "open_pix_dialog") {
      const leadId = args["leadId"] ? String(args["leadId"]) : app.selected;
      if (leadId) app.select(leadId);
      window.dispatchEvent(new Event("alliar:pix"));
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: "Modal PIX/Proposta aberto",
        },
      };
    }

    if (call.name === "toggle_theme") {
      const nextTheme =
        args["theme"] === "dark" || args["theme"] === "light"
          ? args["theme"]
          : app.theme === "dark"
            ? "light"
            : "dark";
      await app.set({ theme: nextTheme });
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: true,
          summary: `Tema alterado para ${nextTheme}`,
        },
      };
    }

    if (call.name === "research_company") {
      const selectedLead = leads.find((l) => l.id === app.selected);
      const res = await runResearch({
        data: {
          tenantId: app.tenantId ?? "",
          company: {
            name: args["name"] ? String(args["name"]) : selectedLead?.company || selectedLead?.name,
            cnpj: args["cnpj"] ? String(args["cnpj"]) : selectedLead?.cnpj,
            domain: args["domain"] ? String(args["domain"]) : undefined,
            city: args["city"] ? String(args["city"]) : undefined,
          },
        },
      });
      const found = res.findings as {
        companyName?: unknown;
        cnpj?: unknown;
        phones?: unknown;
      };
      const fields: ResearchField[] = [];
      const researchDate = new Date().toLocaleDateString("pt-BR");
      const addField = (
        key: ResearchField["key"],
        label: string,
        value: unknown,
        source: string,
      ) => {
        if (typeof value !== "string" || !value.trim()) return;
        fields.push({ key, label, value: value.trim(), source: `${source} · ${researchDate}` });
      };
      addField("company", "Empresa/razão social", found?.companyName, "Receita / site oficial");
      addField("cnpj", "CNPJ", found?.cnpj, "Receita Federal");
      const phones = Array.isArray(found?.phones) ? found.phones : [];
      addField("phone", "Telefone", phones[0], "Fontes públicas");

      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: !res.error,
          summary: res.error
            ? `Pesquisa com falha: ${res.error}`
            : `Empresa pesquisada (${fields.length} campo(s) encontrado(s))`,
          data: res.findings,
        },
        research: fields.length ? { fields } : undefined,
      };
    }

    if (call.name === "suggest_b2b_terms") {
      const res = await runSuggestTerms({
        data: {
          niche: String(args["niche"] ?? "").trim(),
          city: args["city"] ? String(args["city"]) : undefined,
          terms: Array.isArray(args["terms"]) ? args["terms"].map(String) : undefined,
        },
      });
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: !res.error,
          summary: res.error ? `Falha: ${res.error}` : `${res.terms.length} termo(s) sugerido(s)`,
          data: res.terms,
        },
      };
    }

    if (call.name === "suggest_b2b_regions") {
      const res = await runSuggestRegions({
        data: {
          city: String(args["city"] ?? "").trim(),
          niche: args["niche"] ? String(args["niche"]) : undefined,
        },
      });
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: !res.error,
          summary: res.error
            ? `Falha: ${res.error}`
            : `${res.regions.length} região(ões) sugerida(s)`,
          data: res.regions,
        },
      };
    }

    if (call.name === "diagnose_b2b_search") {
      const res = await runDiagnose({
        data: {
          city: String(args["city"] ?? "").trim(),
          niche: String(args["niche"] ?? "").trim(),
          leadCount: typeof args["leadCount"] === "number" ? args["leadCount"] : 0,
          radiusKm: typeof args["radiusKm"] === "number" ? args["radiusKm"] : 0,
          terms: Array.isArray(args["terms"]) ? args["terms"].map(String) : [],
          stats: (args["stats"] && typeof args["stats"] === "object"
            ? (args["stats"] as Record<string, unknown>)
            : {}) as never,
        },
      });
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: !res.error,
          summary: res.error ? `Falha: ${res.error}` : "Diagnóstico gerado",
          data: res.text,
        },
      };
    }

    if (call.name === "answer_b2b_question") {
      const res = await runB2BAnswer({
        data: {
          question: String(args["question"] ?? ""),
          context: args["context"] ? String(args["context"]) : "",
        },
      });
      return {
        result: {
          toolCallId: call.id,
          name: call.name,
          ok: !res.error,
          summary: res.error ? `Falha: ${res.error}` : "Resposta B2B gerada",
          data: res.text,
        },
      };
    }

    return {
      result: {
        toolCallId: call.id,
        name: call.name,
        ok: false,
        summary: `Ferramenta desconhecida: ${call.name}`,
      },
    };
  }

  /**
   * Executes a user-confirmed mutating CRM action.
   */
  async function handleConfirmPendingAction(messageId: string, actionId: string) {
    const msg = messages.find((m) => m.id === messageId);
    const action = msg?.pendingActions?.find((a) => a.id === actionId);
    if (!action || action.status !== "pending") return;

    try {
      const args = action.arguments;
      if (action.toolName === "create_lead") {
        await app.addLead({
          name: String(args["name"] ?? "Novo Contato"),
          company: String(args["company"] ?? args["name"] ?? "Empresa"),
          phone: args["phone"] ? String(args["phone"]).replace(/\D/g, "") : "",
          cnpj: args["cnpj"] ? String(args["cnpj"]) : undefined,
          value: typeof args["value"] === "number" ? args["value"] : 1500,
          stage: (args["stage"] as Stage) || "novo",
          temp: (args["temp"] as Lead["temp"]) || "quente",
          priority: "alta",
        });
        toast.success(`Lead "${action.title}" criado no funil!`);
      } else if (action.toolName === "batch_create_leads") {
        const rawLeads = Array.isArray(args["leads"]) ? args["leads"] : [];
        let created = 0;
        for (const item of rawLeads) {
          if (!item || typeof item !== "object") continue;
          const obj = item as Record<string, unknown>;
          await app.addLead({
            name: String(obj["name"] ?? "Novo Contato"),
            company: String(obj["company"] ?? obj["name"] ?? "Empresa"),
            phone: obj["phone"] ? String(obj["phone"]).replace(/\D/g, "") : "",
            cnpj: obj["cnpj"] ? String(obj["cnpj"]) : undefined,
            value: typeof obj["value"] === "number" ? obj["value"] : 1500,
            stage: (obj["stage"] as Stage) || "novo",
            temp: (obj["temp"] as Lead["temp"]) || "quente",
            priority: "alta",
          });
          created += 1;
        }
        toast.success(`${created} lead(s) importado(s) para o funil!`);
      } else if (action.toolName === "update_lead") {
        const leadId = String(args["leadId"] ?? "");
        const patch = (
          args["patch"] && typeof args["patch"] === "object" ? args["patch"] : {}
        ) as Partial<Lead>;
        await app.updateLead(leadId, patch);
        toast.success("Lead atualizado com sucesso!");
      } else if (action.toolName === "add_lead_note") {
        const leadId = String(args["leadId"] ?? "");
        const kind = (args["kind"] as "nota" | "msg" | "call" | "proposta") || "nota";
        const text = String(args["text"] ?? "");
        await app.addEvent(leadId, { kind, text });
        toast.success("Registro adicionado à timeline do lead!");
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                pendingActions: m.pendingActions?.map((a) =>
                  a.id === actionId ? { ...a, status: "confirmed" } : a,
                ),
              }
            : m,
        ),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao executar ação.");
    }
  }

  function handleCancelPendingAction(messageId: string, actionId: string) {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              pendingActions: m.pendingActions?.map((a) =>
                a.id === actionId ? { ...a, status: "cancelled" } : a,
              ),
            }
          : m,
      ),
    );
    toast.info("Ação cancelada.");
  }

  async function sendMessageText(
    rawText: string,
    isRetry = false,
    extraAttachments?: CopilotAttachment[],
  ) {
    const attachmentsToSend = extraAttachments ?? pendingAttachments;
    const trimmedText = rawText.trim();
    if ((!trimmedText && attachmentsToSend.length === 0) || loadingRef.current) return;

    const userText =
      trimmedText ||
      `Analise ${attachmentsToSend.length > 1 ? "os arquivos anexados" : "o arquivo anexado"} e me ajude com os próximos passos ou cadastro no CRM.`;

    if (!isRetry) {
      setInput("");
      setPendingAttachments([]);
    }

    const displayAttachments: ChatAttachmentDisplay[] | undefined = attachmentsToSend.length
      ? attachmentsToSend.map((a) => ({
          id: a.id,
          name: a.name,
          kind: a.kind,
          previewUrl: a.previewUrl,
          meta: a.meta,
        }))
      : undefined;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: "user",
      text: userText,
      timestamp: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
      attachments: displayAttachments,
    };

    const nextMessages = isRetry ? messages.filter((m) => !m.isError) : [...messages, userMsg];

    setMessages(nextMessages);
    setLoading(true);
    loadingRef.current = true;

    try {
      const attachmentBlock = buildAttachmentPromptBlock(attachmentsToSend);
      const historyBase: CopilotHistoryItem[] = nextMessages
        .filter((m) => !m.isError && m.id !== "welcome-1")
        .map((m, idx, arr) => {
          const isLast = idx === arr.length - 1;
          return {
            role: m.sender === "user" ? "user" : "assistant",
            content: isLast && m.sender === "user" ? `${m.text}${attachmentBlock}` : m.text,
          };
        });

      const { summary, recentMessages } = prepareHistoryForModel(historyBase);
      const workingHistory: CopilotHistoryItem[] = [...recentMessages];

      const executedToolsSummary: { name: string; summary: string; ok: boolean }[] = [];
      const pendingActions: CopilotPendingAction[] = [];
      let collectedResearch: { fields: ResearchField[] } | undefined;

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const liveCtx = buildLiveContext();
        const systemPrompt = buildCopilotSystemPrompt(liveCtx, summary);

        const { text: rawReply, provider } = await callModelProvider(
          systemPrompt,
          workingHistory,
          round === 0 ? attachmentsToSend : [],
        );
        const parsed = parseCopilotOutput(rawReply);

        if (parsed.toolCalls.length === 0) {
          const replyId = `reply-${Date.now()}`;
          if (collectedResearch?.fields.length) {
            setResearchSelections((prev) => ({
              ...prev,
              [replyId]: collectedResearch!.fields.map((f) => f.key),
            }));
          }

          setDebugLogs((prev) => [
            ...prev.slice(-19),
            {
              id: `dbg-${Date.now()}`,
              at: new Date().toLocaleTimeString("pt-BR"),
              provider,
              historyCount: workingHistory.length,
              toolResults: executedToolsSummary.length
                ? executedToolsSummary.map((t, i) => ({
                    toolCallId: `t_${i}`,
                    name: t.name,
                    ok: t.ok,
                    summary: t.summary,
                  }))
                : undefined,
            },
          ]);

          setMessages((prev) => [
            ...prev,
            {
              id: replyId,
              sender: "copilot",
              text: parsed.text || "Concluído.",
              timestamp: new Date().toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              }),
              executedTools: executedToolsSummary.length ? executedToolsSummary : undefined,
              pendingActions: pendingActions.length ? pendingActions : undefined,
              research: collectedResearch
                ? { fields: collectedResearch.fields, applied: false }
                : undefined,
              quickReplies: parsed.quickReplies.length ? parsed.quickReplies : undefined,
            },
          ]);
          return;
        }

        const roundResults: CopilotToolResult[] = [];
        let hasPendingMutating = false;

        for (const call of parsed.toolCalls) {
          if (MUTATING_TOOLS.has(call.name)) {
            const pending = describePendingAction(call, app.leads ?? []);
            if (pending) {
              pendingActions.push(pending);
              hasPendingMutating = true;
              roundResults.push({
                toolCallId: call.id,
                name: call.name,
                ok: true,
                summary: "Aguardando confirmação explícita do usuário na interface.",
              });
              continue;
            }
          }

          const { result, research } = await executeReadOrUiTool(call);
          roundResults.push(result);
          executedToolsSummary.push({
            name: call.name,
            summary: result.summary,
            ok: result.ok,
          });
          if (research) {
            collectedResearch = research;
          }
        }

        setDebugLogs((prev) => [
          ...prev.slice(-19),
          {
            id: `dbg-${Date.now()}-${round}`,
            at: new Date().toLocaleTimeString("pt-BR"),
            provider,
            historyCount: workingHistory.length,
            toolCalls: parsed.toolCalls,
            toolResults: roundResults,
          },
        ]);

        workingHistory.push({
          role: "assistant",
          content: JSON.stringify({ tool_calls: parsed.toolCalls }),
        });
        workingHistory.push({
          role: "user",
          content: `Resultado real da execução das ferramentas:\n${JSON.stringify(roundResults)}\nAgora responda ao usuário de forma clara com base nesses resultados reais.${
            hasPendingMutating
              ? " Informe que há ação(ões) aguardando confirmação do usuário nos botões abaixo."
              : ""
          }`,
        });
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `reply-${Date.now()}`,
          sender: "copilot",
          text: "Executei as ações solicitadas, mas atingi o limite de etapas automáticas. O que gostaria de fazer em seguida?",
          timestamp: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
          executedTools: executedToolsSummary.length ? executedToolsSummary : undefined,
          pendingActions: pendingActions.length ? pendingActions : undefined,
        },
      ]);
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : "Erro ao consultar a IA.";
      setDebugLogs((prev) => [
        ...prev.slice(-19),
        {
          id: `dbg-err-${Date.now()}`,
          at: new Date().toLocaleTimeString("pt-BR"),
          provider: activeAiModel.name,
          historyCount: nextMessages.length,
          error: errMsg,
        },
      ]);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: "copilot",
          text: `Não foi possível obter resposta da IA agora: ${errMsg}`,
          timestamp: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
          isError: true,
          retryPrompt: userText,
        },
      ]);
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }

  useEffect(() => {
    sendMessageRef.current = sendMessageText;
  });

  async function handleFilesSelected(files: FileList | File[] | null) {
    if (!files || !files.length) return;
    setProcessingFiles(true);
    try {
      const list = Array.from(files).slice(0, 4);
      const processed: CopilotAttachment[] = [];
      for (const file of list) {
        const att = await processCopilotFile(file);
        processed.push(att);
      }
      setPendingAttachments((prev) => [...prev, ...processed].slice(0, 4));
      toast.success(`${processed.length} arquivo(s) anexado(s) para análise.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao processar arquivo.");
    } finally {
      setProcessingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function handleInputPaste(e: ClipboardEvent<HTMLInputElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item && item.kind === "file") {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void handleFilesSelected(files);
    }
  }

  const handleResetChat = () => {
    clearPersistedMessages(storageKey);
    setMessages([createWelcomeMessage(app.userName)]);
    setDebugLogs([]);
    setPendingAttachments([]);
    toast.info("Conversa do Copiloto reiniciada.");
  };

  const handleCopyText = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast.success("Mensagem copiada!");
    setTimeout(() => setCopiedId(null), 2500);
  };

  /** Aplica ao cadastro somente os campos que o usuário aprovou explicitamente. */
  function applyResearchFields(messageId: string, applyAll: boolean) {
    const message = messages.find((m) => m.id === messageId);
    const research = message?.research;
    if (!research) return;
    if (!app.selected) {
      toast.error("Selecione uma empresa no funil antes de aplicar os dados.");
      return;
    }
    const selectedKeys = applyAll
      ? research.fields.map((f) => f.key)
      : (researchSelections[messageId] ?? []);
    const patch: Partial<Lead> = {};
    for (const field of research.fields) {
      if (!selectedKeys.includes(field.key)) continue;
      if (field.key === "company") patch.company = field.value;
      else if (field.key === "cnpj") patch.cnpj = field.value;
      else if (field.key === "phone") patch.phone = field.value;
    }
    if (!Object.keys(patch).length) {
      toast.info("Selecione ao menos um campo para aplicar.");
      return;
    }
    void app.updateLead(app.selected, patch);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.research ? { ...m, research: { ...m.research, applied: true } } : m,
      ),
    );
    toast.success(`${Object.keys(patch).length} campo(s) aplicado(s) ao cadastro.`);
  }

  return (
    <AnimatePresence>
      {!open && (
        <motion.button
          key="copilot-fab"
          initial={{ opacity: 0, scale: 0.85, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.85, y: 16 }}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          transition={{ type: "spring", stiffness: 420, damping: 28 }}
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 flex items-center gap-2.5 rounded-full border border-primary/20 bg-primary/95 px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-lg backdrop-blur-md hover:bg-primary hover:shadow-xl"
          title="Abrir Copiloto de IA"
        >
          <div className="grid size-5 place-items-center rounded-full bg-white/20">
            <Sparkles className="size-3 text-white animate-pulse" />
          </div>
          <span>Copiloto IA</span>
          <span className="flex size-2 rounded-full bg-emerald-400" />
        </motion.button>
      )}

      {open && (
        <motion.div
          key="copilot-panel"
          initial={{ opacity: 0, scale: 0.94, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 20 }}
          transition={{ type: "spring", stiffness: 380, damping: 30 }}
          className={cn(
            "fixed bottom-5 right-5 z-50 flex flex-col rounded-2xl border border-border/80 bg-card shadow-2xl backdrop-blur-xl transition-[height,width] duration-200",
            minimized ? "h-14 w-80" : "h-[580px] w-96 max-w-[calc(100vw-24px)]",
          )}
        >
          {/* CABEÇALHO */}
          <div className="flex items-center justify-between border-b px-4 py-3 bg-muted/30 rounded-t-2xl">
            <div className="flex items-center gap-2 min-w-0">
              <div className="grid size-8 place-items-center rounded-xl bg-primary/10 text-primary shrink-0">
                <Sparkles className="size-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="font-bold text-xs text-foreground truncate">
                    Alliar Intelligence
                  </h3>
                  <span className="rounded-full bg-emerald-500/10 px-1.5 py-0.2 text-[9px] font-bold text-emerald-600">
                    Online
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground truncate">{activeAiModel.name}</p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  "size-7 rounded-lg text-muted-foreground",
                  showDebug && "bg-primary/10 text-primary",
                )}
                onClick={() => setShowDebug((v) => !v)}
                title="Logs de depuração"
              >
                <Terminal className="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 rounded-lg text-muted-foreground"
                onClick={handleResetChat}
                title="Limpar conversa"
              >
                <RotateCcw className="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 rounded-lg text-muted-foreground"
                onClick={() => setMinimized(!minimized)}
                title={minimized ? "Expandir" : "Minimizar"}
              >
                {minimized ? (
                  <Maximize2 className="size-3.5" />
                ) : (
                  <Minimize2 className="size-3.5" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 rounded-lg text-muted-foreground hover:text-destructive"
                onClick={() => setOpen(false)}
                title="Fechar Copiloto"
              >
                <X className="size-3.5" />
              </Button>
            </div>
          </div>

          {!minimized && (
            <>
              {showDebug && (
                <div className="border-b bg-muted/50 px-3 py-2 max-h-36 overflow-y-auto text-[10px] font-mono space-y-1.5">
                  <div className="font-semibold text-foreground">
                    Debug · Tela: {activePath || "/"} · Leads: {app.leads.length} · Sel:{" "}
                    {app.selected || "nenhum"}
                  </div>
                  {debugLogs.length === 0 && (
                    <div className="text-muted-foreground">Nenhuma chamada registrada ainda.</div>
                  )}
                  {debugLogs.map((d) => (
                    <div key={d.id} className="rounded border bg-background/70 p-1.5 space-y-0.5">
                      <div className="flex justify-between text-muted-foreground">
                        <span>{d.provider}</span>
                        <span>
                          {d.at} · {d.historyCount} msgs
                        </span>
                      </div>
                      {d.toolCalls && (
                        <div className="text-primary">
                          Tools: {d.toolCalls.map((t) => t.name).join(", ")}
                        </div>
                      )}
                      {d.toolResults && (
                        <div className="text-emerald-600">
                          Retorno: {d.toolResults.map((r) => r.summary).join(" | ")}
                        </div>
                      )}
                      {d.error && <div className="text-destructive">Erro: {d.error}</div>}
                    </div>
                  ))}
                </div>
              )}

              {/* LISTA DE MENSAGENS */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
                {messages.map((m) => {
                  const isCopilot = m.sender === "copilot";
                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "flex flex-col gap-1 max-w-[90%]",
                        isCopilot ? "mr-auto" : "ml-auto items-end",
                      )}
                    >
                      <div
                        className={cn(
                          "rounded-2xl px-3.5 py-2.5 leading-relaxed whitespace-pre-wrap break-words",
                          m.isError
                            ? "bg-destructive/10 text-destructive border border-destructive/30"
                            : isCopilot
                              ? "bg-muted/60 text-foreground border border-border/40"
                              : "bg-primary text-primary-foreground font-medium shadow-sm",
                        )}
                      >
                        {m.isError && (
                          <div className="flex items-center gap-1.5 font-semibold mb-1">
                            <AlertCircle className="size-3.5 shrink-0" />
                          </div>
                        )}

                        {m.attachments && m.attachments.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-1.5">
                            {m.attachments.map((att) =>
                              att.previewUrl ? (
                                <div
                                  key={att.id}
                                  className="relative overflow-hidden rounded-lg border border-white/20 bg-black/10"
                                >
                                  <img
                                    src={att.previewUrl}
                                    alt={att.name}
                                    className="h-16 w-20 object-cover"
                                  />
                                  <div className="px-1 py-0.5 text-[9px] truncate max-w-20 bg-black/50 text-white">
                                    {att.kind === "video" ? "🎬 " : att.kind === "pdf" ? "📄 " : ""}
                                    {att.name}
                                  </div>
                                </div>
                              ) : (
                                <span
                                  key={att.id}
                                  className="inline-flex items-center gap-1 rounded-lg bg-black/15 px-2 py-1 text-[10px]"
                                >
                                  <FileText className="size-3" />
                                  {att.name}
                                </span>
                              ),
                            )}
                          </div>
                        )}

                        {m.executedTools && m.executedTools.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-1">
                            {m.executedTools.map((t, idx) => (
                              <span
                                key={`${t.name}-${idx}`}
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                  t.ok
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                    : "bg-amber-500/10 text-amber-700 dark:text-amber-400",
                                )}
                              >
                                <Zap className="size-2.5" />
                                {t.summary}
                              </span>
                            ))}
                          </div>
                        )}

                        {m.text}

                        {m.pendingActions && m.pendingActions.length > 0 && (
                          <div className="mt-2.5 space-y-2 border-t border-border/40 pt-2">
                            {m.pendingActions.map((act) => (
                              <div
                                key={act.id}
                                className="rounded-xl border bg-background/80 p-2.5 space-y-1.5 text-foreground"
                              >
                                <div className="font-semibold text-[11px]">{act.title}</div>
                                <div className="text-[10px] text-muted-foreground">
                                  {act.description}
                                </div>
                                {act.status === "pending" ? (
                                  <div className="flex gap-1.5 pt-1">
                                    <Button
                                      size="sm"
                                      className="h-6 px-2.5 text-[10px] rounded-lg gap-1"
                                      onClick={() => void handleConfirmPendingAction(m.id, act.id)}
                                    >
                                      <CheckCircle2 className="size-3" /> Confirmar
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-6 px-2.5 text-[10px] rounded-lg gap-1"
                                      onClick={() => handleCancelPendingAction(m.id, act.id)}
                                    >
                                      <XCircle className="size-3" /> Cancelar
                                    </Button>
                                  </div>
                                ) : (
                                  <div className="text-[10px] font-semibold text-muted-foreground">
                                    {act.status === "confirmed"
                                      ? "✅ Confirmada e executada"
                                      : "❌ Cancelada"}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {m.research && (
                          <div className="mt-2 border-t border-border/40 pt-2 space-y-1.5">
                            <p className="font-semibold">
                              Dados encontrados — revise antes de aplicar
                            </p>
                            {m.research.fields.map((field) => {
                              const selected = (
                                researchSelections[m.id] ?? m.research!.fields.map((f) => f.key)
                              ).includes(field.key);
                              return (
                                <label
                                  key={field.key}
                                  className="flex items-start gap-1.5 leading-snug"
                                >
                                  <input
                                    type="checkbox"
                                    className="mt-0.5"
                                    checked={selected}
                                    disabled={m.research!.applied}
                                    onChange={(e) =>
                                      setResearchSelections((prev) => {
                                        const current =
                                          prev[m.id] ?? m.research!.fields.map((f) => f.key);
                                        return {
                                          ...prev,
                                          [m.id]: e.target.checked
                                            ? [...new Set([...current, field.key])]
                                            : current.filter((k) => k !== field.key),
                                        };
                                      })
                                    }
                                  />
                                  <span className="min-w-0 break-words">
                                    <b>{field.label}:</b> {field.value}
                                    <span className="block text-[9px] text-muted-foreground">
                                      Fonte: {field.source}
                                    </span>
                                  </span>
                                </label>
                              );
                            })}
                            {!m.research.applied && m.research.fields.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                <button
                                  className="rounded-full border border-primary/40 px-2 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/10"
                                  onClick={() => applyResearchFields(m.id, false)}
                                >
                                  Aplicar selecionados
                                </button>
                                <button
                                  className="rounded-full border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground hover:text-foreground"
                                  onClick={() => applyResearchFields(m.id, true)}
                                >
                                  Aplicar todos
                                </button>
                              </div>
                            )}
                            {m.research.applied && (
                              <p className="text-[10px] font-semibold text-emerald-600">
                                ✅ Campos aprovados aplicados ao cadastro.
                              </p>
                            )}
                          </div>
                        )}

                        {m.isError && m.retryPrompt && (
                          <div className="mt-2 pt-2 border-t border-destructive/20 flex flex-wrap gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 px-2.5 text-[10px] rounded-lg gap-1"
                              onClick={() => void sendMessageText(m.retryPrompt!, true)}
                            >
                              <RefreshCw className="size-3" /> Tentar novamente
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-2.5 text-[10px] rounded-lg"
                              onClick={() => void navigate({ to: "/integracoes" as never })}
                            >
                              Configurar chave de IA
                            </Button>
                          </div>
                        )}

                        {isCopilot && !m.isError && m.id !== "welcome-1" && (
                          <div className="mt-2 pt-1.5 border-t border-border/30 flex justify-end">
                            <button
                              onClick={() => handleCopyText(m.text, m.id)}
                              className="flex items-center gap-1 text-[10px] font-semibold text-muted-foreground hover:text-primary"
                            >
                              {copiedId === m.id ? (
                                <>
                                  <Check className="size-3 text-emerald-500" /> Copiado
                                </>
                              ) : (
                                <>
                                  <Copy className="size-3" /> Copiar
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>

                      {m.quickReplies && m.quickReplies.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-0.5">
                          {m.quickReplies.map((qr) => (
                            <button
                              key={qr}
                              onClick={() => void sendMessageText(qr)}
                              disabled={loading}
                              className="rounded-full border bg-background px-2.5 py-1 text-[10px] font-medium text-primary hover:bg-primary/10 transition-colors"
                            >
                              {qr}
                            </button>
                          ))}
                        </div>
                      )}

                      <span className="text-[9px] text-muted-foreground px-1">{m.timestamp}</span>
                    </div>
                  );
                })}

                {loading && (
                  <div className="flex items-center gap-2 rounded-2xl bg-muted/40 p-3 text-muted-foreground text-xs mr-auto">
                    <Loader2 className="size-3.5 animate-spin text-primary" />
                    <span>Pensando e executando no contexto…</span>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* BARRA DO MODO VOZ (CONTÍNUO COM COOLDOWN 1,5s + MUTE + PARAR) */}
              {voiceActive && (
                <div className="border-t bg-primary/5 px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={cn(
                          "size-2 rounded-full shrink-0",
                          voiceMuted
                            ? "bg-amber-500"
                            : voiceCountdown
                              ? "bg-emerald-500 animate-ping"
                              : "bg-red-500 animate-pulse",
                        )}
                      />
                      <span className="text-[11px] font-semibold text-foreground truncate">
                        {voiceMuted
                          ? "Microfone mutado"
                          : voiceCountdown
                            ? "Enviando em 1,5s…"
                            : "Ouvindo você falar…"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant={voiceMuted ? "default" : "outline"}
                        className="h-6 px-2 text-[10px] rounded-lg gap-1"
                        onClick={() => void toggleVoiceMute()}
                        title={voiceMuted ? "Desmutar microfone" : "Mutar áudio"}
                      >
                        {voiceMuted ? <Mic className="size-3" /> : <MicOff className="size-3" />}
                        {voiceMuted ? "Desmutar" : "Mutar"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        className="h-6 px-2 text-[10px] rounded-lg gap-1"
                        onClick={stopVoiceMode}
                        title="Parar modo de voz"
                      >
                        <Square className="size-2.5" /> Parar
                      </Button>
                    </div>
                  </div>
                  {voicePreview && (
                    <p className="text-[10px] text-muted-foreground italic truncate">
                      “{voicePreview}”
                    </p>
                  )}
                  {voiceError && <p className="text-[10px] text-destructive">{voiceError}</p>}
                </div>
              )}

              {/* PRÉVIA DE ANEXOS PENDENTES */}
              {pendingAttachments.length > 0 && (
                <div className="border-t bg-muted/20 px-3 py-2 flex flex-wrap gap-1.5">
                  {pendingAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-1.5 rounded-lg border bg-background px-2 py-1 text-[10px] max-w-44"
                    >
                      {att.previewUrl ? (
                        <img
                          src={att.previewUrl}
                          alt={att.name}
                          className="size-5 rounded object-cover shrink-0"
                        />
                      ) : att.kind === "video" ? (
                        <Film className="size-3.5 text-primary shrink-0" />
                      ) : (
                        <FileText className="size-3.5 text-primary shrink-0" />
                      )}
                      <span className="truncate">{att.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) => prev.filter((x) => x.id !== att.id))
                        }
                        className="text-muted-foreground hover:text-destructive shrink-0"
                        title="Remover anexo"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* INPUT DE MENSAGEM + ANEXO + VOZ */}
              <div className="border-t p-3 bg-card rounded-b-2xl">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,video/*,.pdf,.csv,.txt,.json,.xlsx,.xls,.md"
                  className="hidden"
                  onChange={(e) => void handleFilesSelected(e.target.files)}
                />
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessageText(input);
                  }}
                  className="flex items-center gap-1.5"
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={loading || processingFiles}
                    onClick={() => fileInputRef.current?.click()}
                    title="Anexar foto, vídeo, PDF ou planilha"
                    className="size-9 rounded-xl shrink-0"
                  >
                    {processingFiles ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Paperclip className="size-3.5" />
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant={voiceActive ? (voiceMuted ? "secondary" : "destructive") : "outline"}
                    size="icon"
                    onClick={() => {
                      if (voiceActive) stopVoiceMode();
                      else void startVoiceMode();
                    }}
                    title={
                      voiceActive
                        ? "Parar modo de voz"
                        : "Falar com a IA (envia automaticamente após 1,5s de silêncio)"
                    }
                    aria-label={voiceActive ? "Parar modo de voz" : "Ativar modo de voz"}
                    className="size-9 rounded-xl shrink-0"
                  >
                    {voiceActive ? (
                      voiceMuted ? (
                        <MicOff className="size-3.5" />
                      ) : (
                        <Square className="size-3.5 animate-pulse" />
                      )
                    ) : (
                      <Mic className="size-3.5" />
                    )}
                  </Button>
                  <Input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onPaste={handleInputPaste}
                    placeholder="Pergunte, fale ou anexe foto/vídeo…"
                    className="text-xs h-9 rounded-xl"
                    disabled={loading}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={loading || (!input.trim() && pendingAttachments.length === 0)}
                    className="h-9 px-3 rounded-xl gap-1 shrink-0"
                  >
                    <Send className="size-3.5" />
                  </Button>
                </form>
              </div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
