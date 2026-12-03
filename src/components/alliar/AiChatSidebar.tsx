/**
 * ETAPA 9: AiChatSidebar - Chatbot Inline Copiloto
 * 
 * Componente flutuante que assiste usuários em tempo real no site Alliar.
 * Integrado com tools B2B (researchCompany, suggestB2BSearchTerms, diagnoseB2BSearch, answerB2BQuestion).
 * Atalho: ⌘+K / Ctrl+K
 */

import { useEffect, useState } from "react";
import { useSupabase } from "@supabase/supabase-react-js";
import { Button, Card, CardHeader, CardTitle, CardContent, Input, Label, Sonner } from "@/components/ui";
import { aiChatMessage } from "@/lib/ai.chat.server";
import { useRouter, usePathname } from "@tanstack/react-router";
import { ChatTypingIndicator, AIIndicator } from "@/components/ui/atoms/loading";

export const AiChatSidebar: React.FC = () => {
  const { data: supabase } = useSupabase();
  const router = useRouter();
  const pathname = usePathname();

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [aiIsThinking, setAiIsThinking] = useState(false);

  // Iniciar/sessão existente
  useEffect(() => {
    // Gerar ou reutilizar session ID
    const newSessionId = `chat_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    setSessionId(newSessionId);
  }, []);

  // Fechar com Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Atalho ⌘+K / Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Enviar mensagem
  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !sessionId) return;

    setIsLoading(true);
    setMessages(prev => [...prev, { role: "user", content: input }]);
    setAiIsThinking(true);

    try {
      // Chamar server function
      const result = await aiChatMessage({
        message: input,
        pageContext: pathname,
        sessionId: sessionId!,
        userProvidedContext: "", // poderia ser preenchido com dados do lead/usuario
      });

      // Adicionar resposta da IA
      setMessages(prev => [...prev, { role: "assistant", content: result.text }]);

      // Se tools foram mencionadas, pode-se exibir info adicional
      if (result.toolMentions && result.toolMentions.length > 0) {
        // Log ou display de which tools were used
        console.log(`[Chat] Tools mentioned: ${result.toolMentions.join(", ")}`);
      }

      // Limpar input
      setInput("");

      // Se blocked, mostrar motivo
      if (result.blocked) {
        Sonner.error(result.reason || "Erro na IA");
      }
    } catch (err) {
      console.error("[Chat] Erro ao enviar mensagem:", err);
      Sonner.error("Desculpe, ocorreu um erro. Tente novamente.");
    } finally {
      setIsLoading(false);
      setAiIsThinking(false);
    }
  };

  // Se está apenas carregando, mostrar estado
  if (isLoading) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader className="p-0">
          <CardContent className="p-4">
            <span className="animate-spin inline-block mr-2 h-4 w-4 border-b-2 border-current"></span>
            <span className="text-sm text-muted-foreground">Enviando...</span>
          </CardContent>
        </CardHeader>
      </Card>
    );
  }

  // Renderizar indicador de IA pensando
  const aiThinkingRender = aiIsThinking ? (
    <AIIndicator isLoading={aiIsThinking} message="IA analisando sua mensagem" />
  ) : null;

  // Renderizar mensagens
  const messagesRender = messages.map((msg, index) => (
    <div key={index} className="flex items-start gap-3 my-2">
      <div className={msg.role === "user" ? "self-end mr-4" : "self-start ml-4"}>
        <div className={`px-3 py-2 rounded bg-primary/10 text-primary max-w-xs animate-bounce`}>
          {msg.content}
        </div>
      </div>
      <div className={msg.role === "assistant" ? "self-start ml-4" : "self-end mr-4"}>
        <div className={`px-3 py-2 rounded bg-secondary/10 text-secondary max-w-xs`}>
          {msg.content}
        </div>
      </div>
    </div>
  ));

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2">
      {/* Botão de abrir/fechar */}
      <button
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-2 rounded-full bg-primary/20 hover:bg-primary/30 transition-colors p-2.5 shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:ring-offset-2 focus:ring-offset-white`}
        aria-label="Abrir/fechar chat com IA Copiloto"
      >
        <svg
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM13 3a5 5 0 015 5v5h-5v-5zm-3 9a5 5 0 015-5h5v-5h-5v5zM0 0h24h24v24V0z"
          />
        </svg>
      </button>

      {/* Painel do chat (visível quando open) */}
      {open && (
        <Card className="w-80 max-w-full shadow-xl border">
          <CardHeader className="flex items-center justify-between border-b p-3">
            <CardTitle className="font-medium">Copiloto IA</CardTitle>
            <button
              onClick={() => setOpen(false)}
              className="text-xs text-muted-foreground hover underline"
              aria-label="Fechar chat"
            >
              Fechar
            </button>
          </CardHeader>

          <CardContent className="h-96 p-4 overflow-y-auto space-y-2">
            {/* Histórico de mensagens */}
            {messagesRender}
            {aiThinkingRender}

            {/* Área de entrada quando não há loading */}
            {!isLoading && messages.length > 0 ? (
              <div className="pt-2 border-t">
                <form onSubmit={sendMessage} className="flex gap-2">
                  <Input
                    placeholder="Digite uma mensagem..."
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={isLoading}
                    className="flex-1 rounded-lg border border-input px-3 py-2 focus-outline-none focus:ring-2 focus:ring-primary"
                  />
                  <button
                    type="submit"
                    disabled={isLoading || !input.trim()}
                    className="px-4 py-2 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-50 transition-colors"
                  >
                    Enviar
                  </button>
                </form>
              </div>
            ) : ""}
          </CardContent>

          {/* Suggestões rápidas quando há poucas mensagens */}
          {messages.length < 3 && !isLoading && (
            <div className="pt-2 text-xs text-muted-foreground">
              <p className="mb-1">Tente perguntar:</p>
              <ul className="space-y-1 text-sm">
                <li>
                  "Quais são as melhores sources para leads de tecnologia?"
                </li>
                <li>
                  "Pesquise empresas do segmento varejo no Rio de Janeiro"
                </li>
                <li>
                  "Diagnostique por que lead X não está convertendo"
                </li>
              </ul>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};