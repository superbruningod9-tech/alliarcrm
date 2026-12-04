/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Search,
  Send,
  Paperclip,
  Image as ImageIcon,
  Mic,
  Camera,
  Square,
  X,
  UserRound,
  Contact2,
  FileText,
  Loader2,
  CheckCheck,
  Check,
  Phone,
  Mail,
  Building2,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type TeamMember = {
  user_id: string;
  display_name: string | null;
  email: string | null;
  role: string;
  avatar_url?: string | null;
};

type TeamMessage = {
  id: string;
  tenant_id: string;
  sender_id: string;
  recipient_id: string;
  kind: "text" | "image" | "audio" | "file" | "contact";
  body: string | null;
  metadata: any;
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  created_at: string;
  read_at: string | null;
};

type LeadContact = {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  company?: string | null;
};

function fmtTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function fmtDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  } catch {
    return "";
  }
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function publicUrl(path?: string | null) {
  if (!path) return null;
  const { data } = supabase.storage.from("team-chat").getPublicUrl(path);
  return data?.publicUrl ?? null;
}

export function TeamChat() {
  const app = useApp();
  const { user } = useAuth();
  const qc = useQueryClient();
  const me = user?.id || "";
  const tenantId = app.tenantId || "";

  const [search, setSearch] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const membersQ = useQuery({
    queryKey: ["team-chat-members", tenantId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("tenant_members", { t: tenantId });
      if (error) throw error;
      const members = (data ?? []) as TeamMember[];
      const ids = members.map((m) => m.user_id);
      if (!ids.length) return members;
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id,avatar_url,display_name")
        .in("id", ids);
      const pMap = new Map((profiles ?? []).map((p: any) => [p.id, p]));
      return members.map((m) => {
        const p = pMap.get(m.user_id);
        return {
          ...m,
          avatar_url: p?.avatar_url ?? null,
          display_name: p?.display_name || m.display_name,
        };
      });
    },
    enabled: !!tenantId,
  });

  const members = useMemo(
    () => (membersQ.data ?? []).filter((m) => m.user_id !== me),
    [membersQ.data, me],
  );

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      `${m.display_name || ""} ${m.email || ""} ${m.role || ""}`.toLowerCase().includes(q),
    );
  }, [members, search]);

  const activeMember = useMemo(
    () => members.find((m) => m.user_id === activeId) ?? null,
    [members, activeId],
  );

  const messagesQ = useQuery({
    queryKey: ["team-chat-messages", tenantId, me, activeId],
    queryFn: async () => {
      if (!tenantId || !me || !activeId) return [] as TeamMessage[];
      const { data, error } = await supabase
        .from("team_messages")
        .select("*")
        .eq("tenant_id", tenantId)
        .or(
          `and(sender_id.eq.${me},recipient_id.eq.${activeId}),and(sender_id.eq.${activeId},recipient_id.eq.${me})`,
        )
        .order("created_at", { ascending: true })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as TeamMessage[];
    },
    enabled: !!tenantId && !!me && !!activeId,
    refetchInterval: 5000,
  });

  // Mark as read
  useEffect(() => {
    if (!tenantId || !me || !activeId) return;
    const unread = (messagesQ.data ?? []).filter((m) => m.recipient_id === me && !m.read_at);
    if (!unread.length) return;
    void (async () => {
      await supabase
        .from("team_messages")
        .update({ read_at: new Date().toISOString() })
        .eq("tenant_id", tenantId)
        .eq("recipient_id", me)
        .eq("sender_id", activeId)
        .is("read_at", null);
      qc.invalidateQueries({ queryKey: ["team-chat-unread", tenantId, me] });
    })();
  }, [messagesQ.data, tenantId, me, activeId, qc]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messagesQ.data?.length, activeId]);

  const unreadQ = useQuery({
    queryKey: ["team-chat-unread", tenantId, me],
    queryFn: async () => {
      if (!tenantId || !me) return [] as Pick<TeamMessage, "sender_id">[];
      const { data, error } = await supabase
        .from("team_messages")
        .select("sender_id")
        .eq("tenant_id", tenantId)
        .eq("recipient_id", me)
        .is("read_at", null)
        .limit(500);
      if (error) throw error;
      return (data ?? []) as Pick<TeamMessage, "sender_id">[];
    },
    enabled: !!tenantId && !!me,
    refetchInterval: 10000,
  });

  const unreadBySender = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of unreadQ.data ?? []) map.set(m.sender_id, (map.get(m.sender_id) || 0) + 1);
    return map;
  }, [unreadQ.data]);

  async function uploadAttachment(file: Blob, filename: string, mime: string) {
    const ext = (filename.split(".").pop() || "bin").toLowerCase();
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const path = `${tenantId}/${me}/${safeName}`;
    const { error } = await supabase.storage.from("team-chat").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: mime,
    });
    if (error) throw error;
    return path;
  }

  async function sendMessage(payload: Partial<TeamMessage> & { kind: TeamMessage["kind"] }) {
    if (!tenantId || !me || !activeId) return;
    setSending(true);
    try {
      const { error } = await (supabase as any).from("team_messages").insert({
        tenant_id: tenantId,
        sender_id: me,
        recipient_id: activeId,
        kind: payload.kind,
        body: payload.body ?? null,
        metadata: payload.metadata ?? {},
        attachment_path: payload.attachment_path ?? null,
        attachment_name: payload.attachment_name ?? null,
        attachment_mime: payload.attachment_mime ?? null,
        attachment_size: payload.attachment_size ?? null,
      });
      if (error) throw error;
      setText("");
      await qc.invalidateQueries({ queryKey: ["team-chat-messages", tenantId, me, activeId] });
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível enviar a mensagem.");
    } finally {
      setSending(false);
    }
  }

  async function handleSendText() {
    const body = text.trim();
    if (!body || !activeId) return;
    await sendMessage({ kind: "text", body });
  }

  async function handleFile(file: File, forcedKind?: "image" | "audio" | "file") {
    if (!file || !activeId) return;
    const mime = file.type || "application/octet-stream";
    const kind: TeamMessage["kind"] =
      forcedKind ||
      (mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio" : "file");
    setSending(true);
    try {
      const path = await uploadAttachment(file, file.name || `${kind}`, mime);
      await sendMessage({
        kind,
        body: kind === "file" ? file.name : null,
        attachment_path: path,
        attachment_name: file.name,
        attachment_mime: mime,
        attachment_size: file.size,
      });
    } catch (e: any) {
      toast.error(e?.message || "Falha no upload do anexo.");
    } finally {
      setSending(false);
    }
  }

  async function startRecording() {
    if (recording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mr.mimeType || "audio/webm" });
        if (blob.size > 0) {
          const ext = (mr.mimeType || "audio/webm").includes("mp4") ? "m4a" : "webm";
          await handleFile(
            new File([blob], `audio-${Date.now()}.${ext}`, { type: blob.type }),
            "audio",
          );
        }
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setRecording(true);
    } catch {
      toast.error("Não foi possível acessar o microfone.");
    }
  }

  function stopRecording() {
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== "inactive") mr.stop();
    setRecording(false);
  }

  async function sendContact(lead: LeadContact) {
    await sendMessage({
      kind: "contact",
      body: lead.name,
      metadata: {
        contactId: lead.id,
        name: lead.name,
        phone: lead.phone || null,
        email: lead.email || null,
        company: lead.company || null,
      },
    });
    setContactOpen(false);
  }

  const leadContacts: LeadContact[] = useMemo(() => {
    const leads = (app.leads || []) as any[];
    const q = contactSearch.trim().toLowerCase();
    return leads
      .map((l) => ({
        id: String(l.id),
        name: String(l.name || "Contato"),
        phone: l.phone || l.phoneNumber || null,
        email: l.email || null,
        company: l.company || null,
      }))
      .filter(
        (l) =>
          !q ||
          `${l.name} ${l.phone || ""} ${l.email || ""} ${l.company || ""}`
            .toLowerCase()
            .includes(q),
      )
      .slice(0, 50);
  }, [app.leads, contactSearch]);

  return (
    <div className="grid min-h-[560px] overflow-hidden rounded-2xl border bg-card md:grid-cols-[320px_1fr]">
      {/* Left: sellers */}
      <div className="border-b md:border-b-0 md:border-r">
        <div className="border-b p-3 space-y-2">
          <p className="text-sm font-semibold">Vendedores</p>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar vendedor..."
              className="pl-8 h-9"
            />
          </div>
        </div>
        <ScrollArea className="h-[480px]">
          <div className="p-2 space-y-1">
            {membersQ.isPending ? (
              <p className="p-3 text-xs text-muted-foreground">Carregando equipe...</p>
            ) : filteredMembers.length === 0 ? (
              <p className="p-3 text-xs text-muted-foreground">Nenhum vendedor encontrado.</p>
            ) : (
              filteredMembers.map((m) => {
                const name = m.display_name || m.email || "Vendedor";
                const unread = unreadBySender.get(m.user_id) || 0;
                return (
                  <button
                    key={m.user_id}
                    type="button"
                    onClick={() => setActiveId(m.user_id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg p-2.5 text-left transition-colors hover:bg-muted/60",
                      activeId === m.user_id && "bg-muted",
                    )}
                  >
                    <Avatar className="size-9">
                      <AvatarImage src={m.avatar_url || undefined} alt={name} />
                      <AvatarFallback>{initials(name)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-medium">{name}</p>
                        {unread > 0 && <Badge className="h-5 px-1.5 text-[10px]">{unread}</Badge>}
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {m.role === "admin" ? "Administrador" : "Vendedor"} · {m.email}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </ScrollArea>
      </div>

      {/* Right: chat */}
      <div className="flex min-h-[560px] flex-col">
        {!activeMember ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-muted-foreground">
            <UserRound className="mb-3 size-10 opacity-40" />
            <p className="font-medium text-foreground">Conversa interna da equipe</p>
            <p className="mt-1 max-w-sm text-sm">
              Selecione um vendedor para enviar mensagens, anexos, áudios, fotos e contatos.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b p-3">
              <Avatar className="size-9">
                <AvatarImage
                  src={activeMember.avatar_url || undefined}
                  alt={activeMember.display_name || ""}
                />
                <AvatarFallback>
                  {initials(activeMember.display_name || activeMember.email || "V")}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {activeMember.display_name || activeMember.email}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">{activeMember.email}</p>
              </div>
            </div>

            <ScrollArea className="flex-1 p-3">
              <div className="space-y-2">
                {(messagesQ.data ?? []).map((m) => {
                  const mine = m.sender_id === me;
                  const url = publicUrl(m.attachment_path);
                  return (
                    <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                      <div
                        className={cn(
                          "max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm",
                          mine ? "bg-primary text-primary-foreground" : "bg-muted",
                        )}
                      >
                        {m.kind === "text" && (
                          <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        )}
                        {m.kind === "image" && url && (
                          <div className="space-y-1">
                            <img
                              src={url}
                              alt={m.attachment_name || "Imagem"}
                              className="max-h-64 rounded-lg object-cover"
                            />
                            {m.body && (
                              <p className="whitespace-pre-wrap break-words text-xs opacity-90">
                                {m.body}
                              </p>
                            )}
                          </div>
                        )}
                        {m.kind === "audio" && url && (
                          <div className="space-y-1">
                            <audio controls src={url} className="max-w-full" />
                            {m.body && <p className="text-xs opacity-90">{m.body}</p>}
                          </div>
                        )}
                        {m.kind === "file" && url && (
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className={cn(
                              "flex items-center gap-2 underline underline-offset-2",
                              mine ? "text-primary-foreground" : "text-foreground",
                            )}
                          >
                            <FileText className="size-4" />
                            <span className="break-all">
                              {m.attachment_name || m.body || "Arquivo"}
                            </span>
                          </a>
                        )}
                        {m.kind === "contact" && (
                          <div
                            className={cn(
                              "rounded-lg border p-2 text-xs space-y-1",
                              mine
                                ? "border-primary-foreground/20 bg-primary-foreground/10"
                                : "bg-background",
                            )}
                          >
                            <div className="flex items-center gap-1.5 font-semibold">
                              <Contact2 className="size-3.5" /> Contato compartilhado
                            </div>
                            <div className="font-medium">{m.metadata?.name || m.body}</div>
                            {m.metadata?.company && (
                              <div className="flex items-center gap-1 opacity-90">
                                <Building2 className="size-3" />
                                {m.metadata.company}
                              </div>
                            )}
                            {m.metadata?.phone && (
                              <div className="flex items-center gap-1 opacity-90">
                                <Phone className="size-3" />
                                {m.metadata.phone}
                              </div>
                            )}
                            {m.metadata?.email && (
                              <div className="flex items-center gap-1 opacity-90">
                                <Mail className="size-3" />
                                {m.metadata.email}
                              </div>
                            )}
                          </div>
                        )}
                        <div
                          className={cn(
                            "mt-1 flex items-center justify-end gap-1 text-[10px]",
                            mine ? "text-primary-foreground/80" : "text-muted-foreground",
                          )}
                        >
                          <span>
                            {fmtDate(m.created_at)} {fmtTime(m.created_at)}
                          </span>
                          {mine &&
                            (m.read_at ? (
                              <CheckCheck className="size-3" />
                            ) : (
                              <Check className="size-3" />
                            ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>
            </ScrollArea>

            <div className="border-t p-3 space-y-2">
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept="image/*,audio/*,application/pdf,text/plain"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFile(f);
                    e.currentTarget.value = "";
                  }}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  className="hidden"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFile(f, "image");
                    e.currentTarget.value = "";
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending || recording}
                >
                  <Paperclip className="mr-1.5 size-4" /> Anexar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={sending || recording}
                >
                  <Camera className="mr-1.5 size-4" /> Foto
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={recording ? "destructive" : "outline"}
                  onClick={() => (recording ? stopRecording() : void startRecording())}
                  disabled={sending}
                >
                  {recording ? (
                    <Square className="mr-1.5 size-4" />
                  ) : (
                    <Mic className="mr-1.5 size-4" />
                  )}
                  {recording ? "Parar áudio" : "Áudio"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setContactOpen(true)}
                  disabled={sending || recording}
                >
                  <Contact2 className="mr-1.5 size-4" /> Contato
                </Button>
              </div>
              <div className="flex gap-2">
                <Input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Escreva uma mensagem para o vendedor..."
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendText();
                    }
                  }}
                  disabled={sending || recording}
                />
                <Button
                  onClick={() => void handleSendText()}
                  disabled={sending || recording || !text.trim()}
                >
                  {sending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      <Dialog open={contactOpen} onOpenChange={setContactOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Enviar contato ao vendedor</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Pesquisar lead/contato..."
            />
            <ScrollArea className="h-72 rounded border p-2">
              <div className="space-y-1">
                {leadContacts.length === 0 ? (
                  <p className="p-2 text-xs text-muted-foreground">Nenhum contato encontrado.</p>
                ) : (
                  leadContacts.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className="flex w-full items-start gap-2 rounded-md p-2 text-left hover:bg-muted"
                      onClick={() => void sendContact(l)}
                    >
                      <Contact2 className="mt-0.5 size-4 text-muted-foreground" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{l.name}</p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {[l.company, l.phone, l.email].filter(Boolean).join(" · ") ||
                            "Sem detalhes"}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </ScrollArea>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
