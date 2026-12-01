/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Search,
  Send,
  Smile,
  Reply,
  Plus,
  Hash,
  Lock,
  Users,
  MessageCircle,
  Paperclip,
  Loader2,
  X,
  Mic,
  Square,
  Trash2,
  Camera,
  FolderOpen,
  Contact2,
  UserCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useApp } from "@/lib/store";
import { getMyTeams, getTeamMembers, type TeamMembership } from "@/lib/teams";
import {
  listConversations,
  listMessages,
  searchMessages,
  sendMessage,
  addReaction,
  removeReaction,
  markRead,
  listUnread,
  listNotifications,
  uploadAttachment,
  type InternalMessage,
  type ConversationKind,
  type CrmReferenceKind,
  type InternalReaction,
} from "@/lib/internal-chat";
import {
  createInternalConversation,
  addConversationMember,
  markNotificationRead,
  editMessage,
  deleteMessage,
} from "@/lib/internal-chat.functions";
import { CrmReferenceCard } from "@/components/alliar/CrmReferenceCard";
import { PublicProfileEditor } from "@/components/alliar/PublicProfileEditor";
import { PublicProfileCard } from "@/components/alliar/PublicProfileCard";
import { getPublicProfiles, type PublicProfile } from "@/lib/profile.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const EMOJIS = ["👍", "❤️", "😂", "🎉", "👀", "✅"];
const REF_KINDS: CrmReferenceKind[] = [
  "lead",
  "company",
  "contact",
  "opportunity",
  "proposal",
  "task",
];

export function TeamChat({
  tenantId,
  currentUserId,
}: {
  tenantId: string;
  currentUserId: string | null;
}) {
  const app = useApp();
  const qc = useQueryClient();
  const createConvFn = useServerFn(createInternalConversation);
  const addMemberFn = useServerFn(addConversationMember);
  const markNotifRead = useServerFn(markNotificationRead);
  const getPublicProfilesFn = useServerFn(getPublicProfiles);
  const editMessageFn = useServerFn(editMessage);
  const deleteMessageFn = useServerFn(deleteMessage);

  const [memberships, setMemberships] = useState<TeamMembership[]>([]);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<InternalMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [createKind, setCreateKind] = useState<ConversationKind>("channel_public");
  const [createName, setCreateName] = useState("");
  const [otherUserId, setOtherUserId] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [refKind, setRefKind] = useState<CrmReferenceKind>("lead");
  const [refId, setRefId] = useState("");
  const [showRef, setShowRef] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordCancelRef = useRef(false);
  const recordTimerRef = useRef<number | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [activeConv, setActiveConv] = useState<string | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const presenceChannelRef = useRef<any>(null);

  useEffect(() => {
    if (!tenantId || !currentUserId) return;
    void getMyTeams(tenantId, currentUserId).then((m) => {
      setMemberships(m);
      setTeamId((prev) => prev ?? m[0]?.teamId ?? null);
    });
  }, [tenantId, currentUserId]);

  useEffect(() => {
    if (!tenantId || !teamId) return;
    void getTeamMembers(tenantId, teamId).then(setTeamMembers);
  }, [tenantId, teamId]);

  const isTeamMember = memberships.some((m) => m.teamId === teamId) || app.isAdmin;

  const convQ = useQuery({
    queryKey: ["team-conversations", tenantId, teamId],
    enabled: !!tenantId && !!teamId,
    queryFn: () => listConversations(tenantId!, teamId!),
    refetchInterval: 10000,
  });
  const conversations = useMemo(() => {
    const all = convQ.data ?? [];
    const q = search.toLowerCase();
    return all.filter(
      (c) => (c.name ?? "").toLowerCase().includes(q) || (c.topic ?? "").toLowerCase().includes(q),
    );
  }, [convQ.data, search]);
  const conversation = conversations.find((c) => c.id === activeConv) ?? conversations[0] ?? null;

  const msgsQ = useQuery({
    queryKey: ["team-messages", tenantId, conversation?.id],
    enabled: !!tenantId && !!conversation?.id,
    queryFn: () => listMessages(tenantId!, conversation!.id),
    refetchInterval: 8000,
  });
  const messages = msgsQ.data ?? [];
  const msgSearchQ = useQuery({
    queryKey: ["team-msg-search", tenantId, teamId, messageSearch],
    enabled: !!tenantId && !!teamId && messageSearch.trim().length > 1,
    queryFn: () => searchMessages(tenantId!, teamId!, messageSearch.trim()),
  });
  const unreadQ = useQuery({
    queryKey: ["team-unread", tenantId, currentUserId, conversation?.id],
    enabled: !!tenantId && !!currentUserId && !!conversation?.id,
    queryFn: () => listUnread(tenantId!, currentUserId!, conversation!.id),
    refetchInterval: 8000,
  });
  const notificationsQ = useQuery({
    queryKey: ["notifications", tenantId, currentUserId],
    enabled: !!tenantId && !!currentUserId,
    queryFn: () => listNotifications(tenantId!, currentUserId!),
    refetchInterval: 8000,
  });

  // Realtime messages/reactions/reads
  useEffect(() => {
    if (!tenantId || !conversation?.id) return;
    const convId = conversation.id;
    const channel = supabase
      .channel(`team-conv-${convId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "internal_messages",
          filter: `conversation_id=eq.${convId}`,
        },
        () => void qc.invalidateQueries({ queryKey: ["team-messages", tenantId, convId] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "internal_message_reactions" },
        () => void qc.invalidateQueries({ queryKey: ["team-messages", tenantId, convId] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "internal_message_reads" },
        () => {
          void qc.invalidateQueries({ queryKey: ["team-messages", tenantId, convId] });
          void qc.invalidateQueries({ queryKey: ["team-unread", tenantId, currentUserId, convId] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [tenantId, conversation?.id, qc, currentUserId]);

  // notifications realtime
  useEffect(() => {
    if (!tenantId || !currentUserId) return;
    const ch = supabase
      .channel(`notif-${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${currentUserId}`,
        },
        () => {
          void qc.invalidateQueries({ queryKey: ["notifications"] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [tenantId, currentUserId, qc]);

  // Supabase Realtime presence + typing (broadcast)
  useEffect(() => {
    if (!tenantId || !teamId || !currentUserId) return;
    const ch = supabase.channel(`presence-${teamId}`, {
      config: { presence: { key: currentUserId } },
    });
    ch.on("presence", { event: "sync" }, () => setOnlineUsers(Object.keys(ch.presenceState())))
      .on("presence", { event: "join" }, () => setOnlineUsers(Object.keys(ch.presenceState())))
      .on("presence", { event: "leave" }, () => setOnlineUsers(Object.keys(ch.presenceState())))
      .on("broadcast", { event: "typing" }, (payload: any) => {
        const id = payload?.payload?.userId;
        if (!id || id === currentUserId) return;
        setTypingUsers((prev) => (prev.includes(id) ? prev : [...prev, id]));
        window.setTimeout(() => setTypingUsers((prev) => prev.filter((x) => x !== id)), 3000);
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED")
          await ch.track({ user_id: currentUserId, online_at: new Date().toISOString() });
      });
    presenceChannelRef.current = ch;
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [tenantId, teamId, currentUserId]);

  // ---- Voice recording (MediaRecorder -> private signed audio attachment) ----
  const stopRecordStream = () => {
    recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    recordStreamRef.current = null;
  };
  const clearRecordTimer = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  };
  const pickAudioMime = (): string => {
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/ogg",
      "audio/mp4",
      "audio/mpeg",
    ];
    for (const c of candidates) {
      try {
        if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) return c;
      } catch {
        /* noop */
      }
    }
    return "";
  };
  const audioExt = (mime: string): string => {
    const base = (mime.split(";")[0] ?? "").trim().toLowerCase();
    if (base === "audio/ogg") return "ogg";
    if (
      base === "audio/mp4" ||
      base === "audio/aac" ||
      base === "audio/m4a" ||
      base === "audio/x-m4a"
    )
      return "m4a";
    if (base === "audio/mpeg" || base === "audio/mp3") return "mp3";
    if (base === "audio/wav" || base === "audio/x-wav") return "wav";
    return "webm";
  };
  const startRecording = async () => {
    if (recording || busy) return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toast.error("Gravação de áudio não suportada neste navegador.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      const mimeType = pickAudioMime();
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = rec;
      recordChunksRef.current = [];
      recordCancelRef.current = false;
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordChunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const chunks = recordChunksRef.current;
        recordChunksRef.current = [];
        stopRecordStream();
        clearRecordTimer();
        setRecording(false);
        setRecordSeconds(0);
        if (recordCancelRef.current) return;
        const rawMime = rec.mimeType || mimeType || "audio/webm";
        const type = (rawMime.split(";")[0] ?? "").trim().toLowerCase() || "audio/webm";
        const blob = new Blob(chunks, { type });
        if (blob.size === 0) {
          toast.error("Nada foi gravado.");
          return;
        }
        const file = new File([blob], `audio-${Date.now()}.${audioExt(rawMime)}`, { type });
        setAttachments((a) => [...a, file]);
        toast.success("Áudio anexado.");
      };
      rec.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch (e) {
      stopRecordStream();
      toast.error(e instanceof Error ? e.message : "Não foi possível acessar o microfone.");
    }
  };
  const stopRecording = () => {
    try {
      recorderRef.current?.stop();
    } catch {
      /* noop */
    }
  };
  const cancelRecording = () => {
    recordCancelRef.current = true;
    try {
      recorderRef.current?.stop();
    } catch {
      stopRecordStream();
      clearRecordTimer();
      setRecording(false);
      setRecordSeconds(0);
    }
  };
  useEffect(
    () => () => {
      recordCancelRef.current = true;
      try {
        recorderRef.current?.stop();
      } catch {
        /* noop */
      }
      stopRecordStream();
      clearRecordTimer();
      stopCamera();
    },
    [],
  );

  // Câmera: permissão `camera=(self)`, `getUserMedia`, foto tirada na hora -> `File` -> anexo privado. Nenhum dado falso.
  const startCamera = async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toast.error("Câmera não suportada.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setCameraOpen(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 0);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Permissão de câmera negada.");
    }
  };
  const stopCamera = () => {
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
  };
  const takePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      toast.error("Câmera ainda carregando.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          toast.error("Falha ao capturar foto.");
          return;
        }
        const file = new File([blob], `foto-${Date.now()}.jpg`, { type: "image/jpeg" });
        setAttachments((a) => [...a, file]);
        toast.success("Foto anexada.");
        stopCamera();
      },
      "image/jpeg",
      0.9,
    );
  };

  const sendTyping = () => {
    if (!presenceChannelRef.current || !currentUserId) return;
    void presenceChannelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: { userId: currentUserId },
    });
  };

  // mark read
  useEffect(() => {
    if (!tenantId || !conversation?.id || !currentUserId || !messages.length) return;
    const last = messages[messages.length - 1];
    if (!last) return;
    void markRead(tenantId, conversation.teamId, conversation.id, last.id, currentUserId);
  }, [tenantId, conversation?.id, conversation?.teamId, currentUserId, messages.length]);
  useEffect(() => {
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    chatEndRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
  }, [messages.length]);

  // Real team members; enrich display name/email from `app.members`. `Equipe` only real members; RLS revalida.
  const memberPool = useMemo(() => {
    const base = teamMembers.length ? teamMembers : app.members;
    return (base as any[]).map((m) => {
      const userId = m.userId ?? m.user_id;
      const profile = app.members.find((x) => x.user_id === userId);
      return {
        ...m,
        userId,
        user_id: userId,
        display_name:
          m.display_name || m.name || profile?.display_name || profile?.email || "Membro",
        email: m.email || profile?.email || "",
        role: m.role || profile?.role || "",
        avatar_url: m.avatar_url || m.avatarUrl || profile?.avatar_url || "",
      };
    });
  }, [teamMembers, app.members]);

  const memberIds = useMemo(
    () => memberPool.map((m) => m.userId ?? m.user_id).filter(Boolean),
    [memberPool],
  );
  const publicProfilesQ = useQuery({
    queryKey: ["public-profiles", tenantId, memberIds.join(",")],
    enabled: !!tenantId && memberIds.length > 0,
    queryFn: () => getPublicProfilesFn({ data: { tenantId: tenantId!, userIds: memberIds } }),
    staleTime: 30000,
  });
  const publicProfiles: PublicProfile[] = publicProfilesQ.data?.profiles ?? [];
  const publicProfileOf = useCallback(
    (userId: string): PublicProfile | null =>
      publicProfiles.find((p) => p.userId === userId) ?? null,
    [publicProfiles],
  );

  const visibleMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return memberPool.filter((m) => {
      const userId = m.userId ?? m.user_id;
      if (onlineOnly && !onlineUsers.includes(userId)) return false;
      if (!q) return true;
      return `${m.display_name} ${m.email} ${m.role}`.toLowerCase().includes(q);
    });
  }, [memberPool, memberSearch, onlineOnly, onlineUsers]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    return app.leads
      .filter(
        (l) => !q || `${l.name} ${l.company} ${l.phone} ${l.contactId}`.toLowerCase().includes(q),
      )
      .slice(0, 50);
  }, [app.leads, contactSearch]);

  const shareContact = (lead: (typeof app.leads)[number]) => {
    setShowRef(true);
    setRefKind("contact");
    setRefId(lead.contactId || lead.id);
    toast.message(`Contato ${lead.name} selecionado para compartilhar.`);
  };

  const nameOf = useCallback(
    (userId: string) => {
      const m = memberPool.find((x) => x.userId === userId || x.user_id === userId);
      const pub = publicProfileOf(userId);
      return (
        pub?.displayName ||
        m?.display_name ||
        app.members.find((x) => x.user_id === userId)?.display_name ||
        "Membro"
      );
    },
    [memberPool, app.members, publicProfileOf],
  );

  const avatarOf = useCallback(
    (userId: string) => {
      const pub = publicProfileOf(userId);
      const m = memberPool.find((x) => x.userId === userId || x.user_id === userId);
      return (
        pub?.avatarUrl ||
        m?.avatar_url ||
        app.members.find((x) => x.user_id === userId)?.avatar_url ||
        null
      );
    },
    [memberPool, app.members, publicProfileOf],
  );

  const doSend = async () => {
    if (!tenantId || !teamId || !conversation || !currentUserId) return;
    if (!text.trim() && attachments.length === 0 && !refId.trim()) return;
    setBusy(true);
    try {
      const attachmentPaths: {
        storagePath: string;
        mimeType?: string | null;
        sizeBytes?: number | null;
        originalName?: string | null;
      }[] = [];
      for (const f of attachments) {
        const up = await uploadAttachment(tenantId, teamId, conversation.id, f);
        if (up.ok && up.storagePath)
          attachmentPaths.push({
            storagePath: up.storagePath,
            mimeType: f.type,
            sizeBytes: f.size,
            originalName: f.name,
          });
        else toast.error(up.error || "Falha no anexo");
      }
      const res = await sendMessage({
        tenantId,
        teamId,
        conversationId: conversation.id,
        senderId: currentUserId,
        body: text.trim(),
        replyToId: replyTo?.id ?? null,
        referenceKind: showRef && refId.trim() ? refKind : null,
        referenceId: showRef && refId.trim() ? refId.trim() : null,
        referenceTenantId: tenantId,
        attachmentPaths,
      });
      if (!res.ok) {
        toast.error(res.error || "Falha ao enviar");
        return;
      }
      setText("");
      setReplyTo(null);
      setRefId("");
      setShowRef(false);
      setAttachments([]);
      if (fileRef.current) fileRef.current.value = "";
      void qc.invalidateQueries({ queryKey: ["team-messages", tenantId, conversation.id] });
    } finally {
      setBusy(false);
    }
  };

  const createConversation = async () => {
    if (!tenantId || !teamId || !currentUserId) return;
    if (!createName.trim() && createKind !== "direct") {
      toast.error("Nome obrigatório.");
      return;
    }
    if (createKind === "direct" && !otherUserId.trim()) {
      toast.error("Escolha o vendedor para conversa direta.");
      return;
    }
    try {
      const slug = createName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const memberIds =
        createKind === "group"
          ? teamMembers
              .map((m) => m.userId ?? m.user_id)
              .filter((x: string) => x && x !== currentUserId)
          : [];
      const res = await createConvFn({
        data: {
          tenantId,
          teamId,
          kind: createKind,
          name: createName.trim() || null,
          slug: slug || null,
          memberIds,
          otherUserId: createKind === "direct" ? otherUserId.trim() : undefined,
          topic: null,
        } as any,
      });
      if (!res?.ok) {
        toast.error("Falha ao criar conversa");
        return;
      }
      setShowCreate(false);
      setCreateName("");
      setOtherUserId("");
      void qc.invalidateQueries({ queryKey: ["team-conversations", tenantId, teamId] });
      // select created
      const convId = (res as any).conversation?.id;
      if (convId) setActiveConv(convId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };

  // Seller-to-seller 1:1. `direct_key` + `internal_conversation_members`. No duplicate.
  const startSellerDirect = async (memberUserId: string) => {
    if (!tenantId || !teamId || !currentUserId || !memberUserId || memberUserId === currentUserId)
      return;
    try {
      const res = await createConvFn({
        data: {
          tenantId,
          teamId,
          kind: "direct",
          name: null,
          memberIds: [],
          otherUserId: memberUserId,
          topic: null,
        } as any,
      });
      if (!res?.ok) {
        toast.error("Falha ao abrir conversa direta");
        return;
      }
      const convId = (res as any).conversation?.id;
      if (convId) setActiveConv(convId);
      void qc.invalidateQueries({ queryKey: ["team-conversations", tenantId, teamId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };

  // Canal exclusivo da empresa: `kind=channel_public`, todos os `team_members`, RLS `can_access_conversation`.
  const startCompanyChannel = async () => {
    if (!tenantId || !teamId || !currentUserId) return;
    try {
      const memberIds = memberPool
        .map((m) => m.userId ?? m.user_id)
        .filter((x) => x && x !== currentUserId)
        .slice(0, 100);
      const res = await createConvFn({
        data: {
          tenantId,
          teamId,
          kind: "channel_public",
          name: "Empresa",
          slug: "empresa",
          memberIds,
          otherUserId: undefined,
          topic: "Canal exclusivo da empresa · todos falam junto",
        } as any,
      });
      if (!res?.ok) {
        toast.error("Falha ao abrir canal da empresa");
        return;
      }
      const convId = (res as any).conversation?.id;
      if (convId) setActiveConv(convId);
      void qc.invalidateQueries({ queryKey: ["team-conversations", tenantId, teamId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };

  const addMember = async (conversationId: string, userIdToAdd: string) => {
    if (!tenantId || !teamId) return;
    try {
      await addMemberFn({ data: { tenantId, teamId, conversationId, userIdToAdd } });
      toast.success("Membro adicionado");
      void qc.invalidateQueries({ queryKey: ["team-conversations", tenantId, teamId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };

  const onEditMessage = async (messageId: string, body: string) => {
    if (!tenantId) return;
    try {
      await editMessageFn({ data: { tenantId, messageId, body } });
      void qc.invalidateQueries({ queryKey: ["team-messages", tenantId, conversation?.id] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };
  const onDeleteMessage = async (messageId: string) => {
    if (!tenantId) return;
    if (!window.confirm("Apagar mensagem?")) return;
    try {
      await deleteMessageFn({ data: { tenantId, messageId } });
      void qc.invalidateQueries({ queryKey: ["team-messages", tenantId, conversation?.id] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };
  const markNotificationReadNow = async (notificationId: string) => {
    try {
      await markNotifRead({ data: { notificationId } });
      void qc.invalidateQueries({ queryKey: ["notifications", tenantId, currentUserId] });
    } catch {}
  };

  const react = async (messageId: string, emoji: string) => {
    if (!tenantId || !teamId || !currentUserId) return;
    await addReaction(tenantId, teamId, messageId, currentUserId, emoji);
    void qc.invalidateQueries({ queryKey: ["team-messages", tenantId, conversation?.id] });
  };
  const unreact = async (messageId: string, emoji: string) => {
    if (!tenantId || !currentUserId) return;
    await removeReaction(tenantId, messageId, currentUserId, emoji);
    void qc.invalidateQueries({ queryKey: ["team-messages", tenantId, conversation?.id] });
  };

  return (
    <div className="mx-auto grid h-[calc(100dvh-18rem)] w-full max-w-[1600px] min-w-0 grid-cols-1 overflow-hidden rounded-2xl border border-[#E0D5C3] bg-[#FFFDF9] shadow-sm md:grid-cols-[260px_1fr_260px] animate-in fade-in duration-300 motion-reduce:animate-none">
      <div className="flex flex-col border-r border-[#EAE2D5] bg-[#FBF9F5]">
        <div className="p-3 border-b border-[#EAE2D5] space-y-2">
          {memberships.length > 1 && (
            <select
              className="w-full h-8 rounded-lg border border-[#DED4C5] bg-white px-2 text-xs"
              value={teamId ?? ""}
              onChange={(e) => {
                setTeamId(e.target.value);
                setActiveConv(null);
              }}
            >
              {memberships.map((m) => (
                <option key={m.teamId} value={m.teamId}>
                  {m.team?.name ?? "Equipe"}
                </option>
              ))}
            </select>
          )}
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar conversa…"
              className="pl-8 h-9 text-xs bg-white rounded-lg border-[#DED4C5]"
            />
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <Input
              value={messageSearch}
              onChange={(e) => setMessageSearch(e.target.value)}
              placeholder="Buscar mensagens…"
              className="pl-8 h-8 text-xs bg-white rounded-lg border-[#DED4C5]"
            />
          </div>
          {messageSearch.trim().length > 1 && (
            <div className="max-h-32 overflow-y-auto text-[11px] space-y-1">
              {(msgSearchQ.data ?? []).map((m) => (
                <button
                  key={m.id}
                  className="block w-full text-left hover:bg-[#EFE8DC] p-1.5 rounded"
                  onClick={() => {
                    setActiveConv(m.conversationId);
                    setMessageSearch("");
                  }}
                >
                  {m.body.slice(0, 60)}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="p-2 flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase text-[#554D43] flex items-center gap-1">
            <Users className="size-3.5" /> Equipe
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px]"
            onClick={() => setShowCreate((v) => !v)}
            disabled={!isTeamMember}
          >
            <Plus className="size-3" /> Canal
          </Button>
        </div>
        {showCreate && (
          <div className="p-2 space-y-1.5 border-b border-[#EAE2D5] animate-in fade-in slide-in-from-top-1 duration-150 motion-reduce:animate-none">
            <select
              className="w-full h-8 rounded-lg border bg-white px-2 text-xs"
              value={createKind}
              onChange={(e) => setCreateKind(e.target.value as ConversationKind)}
            >
              <option value="channel_public">Canal público</option>
              <option value="channel_private">Canal privado</option>
              <option value="group">Grupo</option>
              <option value="direct">Direto</option>
            </select>
            {createKind === "direct" ? (
              <select
                className="w-full h-8 rounded-lg border bg-white px-2 text-xs"
                value={otherUserId}
                onChange={(e) => setOtherUserId(e.target.value)}
              >
                <option value="">Escolher vendedor…</option>
                {memberPool
                  .filter((m: any) => (m.userId ?? m.user_id) !== currentUserId)
                  .map((m: any) => (
                    <option key={m.userId ?? m.user_id} value={m.userId ?? m.user_id}>
                      {m.display_name || m.name || m.email || "Membro"}
                    </option>
                  ))}
              </select>
            ) : (
              <Input
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="Nome…"
                className="h-8 text-xs"
              />
            )}
            <Button size="sm" className="w-full h-8 text-xs" onClick={createConversation}>
              Criar
            </Button>
            <p className="text-[10px] text-muted-foreground">
              `todos` podem criar canais; RLS valida.
            </p>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          {conversations.map((c) => {
            const Icon =
              c.kind === "channel_private"
                ? Lock
                : c.kind === "channel_public"
                  ? Hash
                  : c.kind === "direct"
                    ? MessageCircle
                    : Users;
            return (
              <button
                key={c.id}
                onClick={() => setActiveConv(c.id)}
                className={cn(
                  "w-full p-2.5 text-left flex items-center gap-2 hover:bg-[#F3EDE2] transition-colors animate-in fade-in duration-150 motion-reduce:animate-none min-w-0",
                  conversation?.id === c.id &&
                    "bg-[#EFE8DC] font-medium border-l-2 border-[#C25E38]",
                )}
              >
                <Icon className="size-3.5 shrink-0 text-[#C25E38]" />
                <span className="truncate text-xs">{c.name ?? "Conversa"}</span>
              </button>
            );
          })}
          {!conversations.length && (
            <p className="p-3 text-[11px] text-muted-foreground">
              Nenhuma conversa interna. Crie um canal. Sem dados fictícios.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col min-h-0 bg-[#FAF7F2]">
        <div className="flex items-center justify-between border-b border-[#EAE2D5] bg-white px-4 py-2.5">
          <div>
            <div className="text-sm font-bold">{conversation?.name ?? "Equipe"}</div>
            <div className="text-[11px] text-muted-foreground">
              {conversation?.topic ?? "Comunicação interna"}
            </div>
          </div>
          <div className="text-[10px] text-muted-foreground">
            {unreadQ.data ?? 0} não lidas ·{" "}
            {(notificationsQ.data ?? []).filter((n: any) => !n.read_at).length} notificações ·{" "}
            {onlineUsers.length} online
          </div>
        </div>
        <div
          className="flex-1 overflow-y-auto p-4 space-y-3"
          aria-live="polite"
          aria-label="Mensagens"
        >
          {msgsQ.isPending ? (
            <div className="py-10 text-center">
              <Loader2 className="mx-auto size-5 animate-spin" />
            </div>
          ) : (
            messages.map((m) => (
              <MessageBubble
                key={m.id}
                m={m}
                mine={m.senderId === currentUserId}
                currentUserId={currentUserId}
                name={nameOf(m.senderId)}
                avatar={avatarOf(m.senderId)}
                profile={publicProfileOf(m.senderId)}
                onReply={() => setReplyTo(m)}
                onReact={react}
                onUnreact={unreact}
                onEdit={onEditMessage}
                onDelete={onDeleteMessage}
                tenantId={tenantId}
              />
            ))
          )}
          {!messages.length && !msgsQ.isPending && (
            <p className="py-10 text-center text-xs text-muted-foreground">
              Sem mensagens. Envie a primeira.
            </p>
          )}
          {typingUsers.length > 0 && (
            <p className="text-[10px] text-muted-foreground">
              {typingUsers.map(nameOf).join(", ")} digitando…
            </p>
          )}
          <div ref={chatEndRef} />
        </div>
        {replyTo && (
          <div className="px-3 py-1.5 border-t border-[#EAE2D5] bg-white text-[11px] flex items-center justify-between gap-2 animate-in fade-in slide-in-from-bottom-1 duration-150 motion-reduce:animate-none">
            <span className="truncate">Respondendo: {replyTo.body.slice(0, 80)}</span>
            <button onClick={() => setReplyTo(null)} aria-label="Cancelar resposta">
              <X className="size-3" />
            </button>
          </div>
        )}
        <form
          className="border-t border-[#EAE2D5] bg-white p-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void doSend();
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-[11px]"
              onClick={() => setShowRef((v) => !v)}
            >
              Referência CRM
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-[11px]"
              onClick={() => fileRef.current?.click()}
            >
              <Paperclip className="size-3" /> Anexo
            </Button>
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              multiple
              accept="image/*,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                setAttachments((a) => [...a, ...picked]);
                if (fileRef.current) fileRef.current.value = "";
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-[11px]"
              onClick={() => void startCamera()}
              aria-label="Tirar foto agora"
              title="Tirar foto agora"
            >
              <Camera className="size-3" /> Foto agora
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-[11px]"
              onClick={() =>
                (document.getElementById("team-folder-input") as HTMLInputElement | null)?.click()
              }
              aria-label="Anexar pasta"
              title="Anexar pasta"
            >
              <FolderOpen className="size-3" /> Pasta
            </Button>
            <input
              id="team-folder-input"
              type="file"
              className="hidden"
              multiple
              {...({ webkitdirectory: "", directory: "" } as any)}
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                if (picked.length) setAttachments((a) => [...a, ...picked]);
                (e.target as HTMLInputElement).value = "";
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-[11px]"
              onClick={() => setShowRef(true)}
              aria-label="Compartilhar contato salvo"
              title="Compartilhar contato salvo"
            >
              <Contact2 className="size-3" /> Contato
            </Button>
            {!recording ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-[11px]"
                onClick={() => void startRecording()}
                disabled={busy}
                aria-label="Gravar áudio"
                title="Gravar áudio"
              >
                <Mic className="size-3" /> Áudio
              </Button>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] text-rose-700"
                role="status"
                aria-live="polite"
              >
                <span className="size-2 rounded-full bg-rose-500 animate-pulse motion-reduce:animate-none" />{" "}
                Gravando {Math.floor(recordSeconds / 60)}:
                {String(recordSeconds % 60).padStart(2, "0")}
                <button
                  type="button"
                  onClick={stopRecording}
                  className="ml-1 rounded p-0.5 hover:bg-rose-100"
                  aria-label="Parar gravação"
                  title="Parar e anexar"
                >
                  <Square className="size-3" />
                </button>
                <button
                  type="button"
                  onClick={cancelRecording}
                  className="rounded p-0.5 hover:bg-rose-100"
                  aria-label="Cancelar gravação"
                  title="Cancelar"
                >
                  <Trash2 className="size-3" />
                </button>
              </span>
            )}
            {attachments.map((f, i) => (
              <span
                key={`${f.name}-${f.size}-${i}`}
                className="text-[10px] bg-[#F7F3EB] rounded px-1.5 py-0.5 max-w-[180px] truncate"
              >
                {f.type.startsWith("audio/") ? "🎤 " : ""}
                {f.name}{" "}
                <button
                  type="button"
                  onClick={() => setAttachments((a) => a.filter((_, j) => j !== i))}
                  aria-label={`Remover ${f.name}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          {cameraOpen && (
            <div className="rounded-xl border border-[#E0D5C3] bg-[#F7F3EB] p-2 space-y-2">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="w-full max-h-64 rounded-lg bg-black object-contain"
              />
              <div className="flex gap-2">
                <Button type="button" size="sm" className="h-8 text-[11px]" onClick={takePhoto}>
                  <Camera className="size-3" /> Capturar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-[11px]"
                  onClick={stopCamera}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          )}
          {showRef && (
            <div className="rounded-xl border border-[#E0D5C3] bg-[#F7F3EB] p-2 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                <select
                  className="h-8 rounded-lg border bg-white px-2 text-xs"
                  value={refKind}
                  onChange={(e) => setRefKind(e.target.value as CrmReferenceKind)}
                >
                  {REF_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <Input
                  value={refId}
                  onChange={(e) => setRefId(e.target.value)}
                  placeholder="UUID do registro"
                  className="h-8 text-xs max-w-[220px]"
                />
              </div>
              <div className="space-y-1">
                <div className="relative">
                  <Search className="absolute left-2 top-2 size-3 text-muted-foreground" />
                  <Input
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    placeholder="Encontrar contato salvo…"
                    className="h-8 pl-7 text-[11px]"
                    aria-label="Encontrar contato salvo"
                  />
                </div>
                <div className="max-h-32 overflow-y-auto rounded-lg border border-[#E0D5C3] bg-white">
                  {filteredContacts.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => shareContact(l)}
                      className="block w-full border-b border-[#F3EDE2] px-2 py-1.5 text-left text-[11px] hover:bg-[#F7F3EB]"
                    >
                      <span className="truncate font-semibold">{l.name}</span>{" "}
                      <span className="text-muted-foreground">{l.company}</span>{" "}
                      <span className="text-muted-foreground">{l.phone}</span>
                    </button>
                  ))}
                  {!filteredContacts.length && (
                    <p className="p-2 text-[10px] text-muted-foreground">Nenhum contato salvo.</p>
                  )}
                </div>
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <Input
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                sendTyping();
              }}
              placeholder="Mensagem para a equipe…"
              maxLength={4000}
              className="h-10 text-xs bg-[#FBF9F5] border-[#DED4C5] rounded-xl"
            />
            <Button
              type="submit"
              disabled={busy || recording || (!text.trim() && !attachments.length && !refId.trim())}
              className="h-10 rounded-xl bg-[#C25E38] hover:bg-[#A84F2E] text-white transition-transform active:scale-95 motion-reduce:transition-none"
              aria-label="Enviar mensagem"
            >
              <Send className="size-4" />
            </Button>
          </div>
        </form>
      </div>

      <aside className="hidden md:flex flex-col border-l border-[#EAE2D5] bg-[#FBF9F5] p-3 space-y-3 overflow-y-auto">
        <div className="text-[11px] font-bold uppercase text-[#554D43]">
          Membros · {onlineUsers.length} online
        </div>
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-[11px]"
          onClick={() => void startCompanyChannel()}
          aria-label="Canal exclusivo da empresa"
        >
          <Users className="size-3" /> Canal empresa
        </Button>
        <PublicProfileEditor tenantId={tenantId} currentUserId={currentUserId} />
        {currentUserId && publicProfileOf(currentUserId) && (
          <PublicProfileCard profile={publicProfileOf(currentUserId)!} />
        )}
        <div className="relative">
          <Search className="absolute left-2 top-2.5 size-3 text-muted-foreground" />
          <Input
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="Encontrar vendedor…"
            className="h-8 pl-7 text-[11px]"
            aria-label="Encontrar vendedor"
          />
        </div>
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={onlineOnly}
            onChange={(e) => setOnlineOnly(e.target.checked)}
            className="size-3.5"
          />
          Só logados agora (presence)
        </label>
        {visibleMembers.map((m: any) => (
          <div key={m.userId ?? m.user_id} className="flex min-w-0 items-center gap-2 text-xs">
            <div
              className={cn(
                "size-6 rounded-full grid place-items-center text-[10px] font-bold",
                onlineUsers.includes(m.userId ?? m.user_id)
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-[#C25E38]/10 text-[#C25E38]",
              )}
            >
              {(m.display_name || m.name || m.email || "?").slice(0, 1).toUpperCase()}
            </div>
            <span className="truncate">{m.display_name || m.name || m.email || "Membro"}</span>
            <span className="text-[10px] text-muted-foreground">{m.role}</span>
            {(m.userId ?? m.user_id) !== currentUserId && (
              <button
                onClick={() => startSellerDirect(m.userId ?? m.user_id)}
                className="ml-auto text-[10px] text-[#C25E38] hover:underline shrink-0"
              >
                1:1
              </button>
            )}
          </div>
        ))}
        <div className="text-[10px] text-muted-foreground">
          Presença `Realtime presence`; `typing` broadcast. `RLS`. Sem notificação duplicada
          `dedupe_key`.
        </div>
      </aside>
    </div>
  );
}

function MessageBubble({
  m,
  mine,
  name,
  avatar,
  profile,
  currentUserId,
  onReply,
  onReact,
  onUnreact,
  onEdit,
  onDelete,
  tenantId,
}: {
  m: InternalMessage;
  mine: boolean;
  name: string;
  avatar?: string | null;
  profile?: PublicProfile | null;
  currentUserId: string | null;
  onReply: () => void;
  onReact: (id: string, emoji: string) => void;
  onUnreact: (id: string, emoji: string) => void;
  onEdit: (id: string, body: string) => void;
  onDelete: (id: string) => void;
  tenantId: string;
}) {
  const [showEmoji, setShowEmoji] = useState(false);
  const reactions = m.reactions ?? [];
  const grouped = useMemo(() => {
    const map = new Map<string, InternalReaction[]>();
    for (const r of reactions) {
      const arr = map.get(r.emoji) ?? [];
      arr.push(r);
      map.set(r.emoji, arr);
    }
    return [...map.entries()];
  }, [reactions]);
  return (
    <div
      className={cn(
        "max-w-[80%] min-w-0 rounded-2xl p-3 shadow-2xs text-xs leading-relaxed break-words animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none",
        mine
          ? "ml-auto bg-[#E7F8EE] border border-[#B9EAC8]"
          : "mr-auto bg-white border border-[#E7DED0]",
      )}
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {avatar ? (
            <img src={avatar} alt={name} className="size-6 rounded-full object-cover" />
          ) : (
            <span className="size-6 rounded-full bg-[#C25E38]/10 text-[#C25E38] grid place-items-center text-[9px] font-bold">
              {name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="truncate font-bold">{name}</span>
          {m.senderName && <span className="sr-only">{m.senderName}</span>}
        </span>
        <span
          className="text-[10px] text-muted-foreground shrink-0"
          title={new Date(m.createdAt).toISOString()}
        >
          {new Date(m.createdAt).toLocaleString("pt-BR")}
        </span>
      </div>
      {profile && (
        <PublicProfileCard
          profile={{ ...profile, displayName: profile.displayName || name }}
          className="mb-1.5"
        />
      )}
      {m.replyTo && (
        <div className="text-[10px] border-l-2 border-[#C25E38] pl-1.5 mb-1 text-muted-foreground">
          ↪ {m.replyTo.body.slice(0, 80)}
        </div>
      )}
      <div className="whitespace-pre-wrap break-words">{m.body}</div>
      {m.referenceKind && m.referenceId && (
        <CrmReferenceCard
          kind={m.referenceKind}
          id={m.referenceId}
          tenantId={m.referenceTenantId ?? tenantId}
        />
      )}
      {(m.attachments?.length ?? 0) > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {m.attachments!.map((a) => {
            const isAudio = (a.mimeType ?? "").toLowerCase().startsWith("audio/");
            if (isAudio)
              return (
                <div
                  key={a.id}
                  className="rounded-lg border border-[#E0D5C3] bg-white px-2 py-1.5 text-[11px] max-w-[280px]"
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <Mic className="size-3 shrink-0" />
                    <span className="truncate">{a.originalName ?? a.storagePath}</span>
                  </div>
                  {a.signedUrl ? (
                    <audio
                      controls
                      playsInline
                      preload="metadata"
                      src={a.signedUrl}
                      className="w-full h-9"
                      aria-label={a.originalName ?? "Áudio"}
                    />
                  ) : (
                    <span className="text-muted-foreground">Áudio indisponível.</span>
                  )}
                </div>
              );
            return (
              <a
                key={a.id}
                href={a.signedUrl ?? "#"}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 rounded-lg border border-[#E0D5C3] bg-white px-2 py-1 text-[11px]"
              >
                <Paperclip className="size-3" />
                <span className="truncate">{a.originalName ?? a.storagePath}</span>
                <span className="text-muted-foreground">{a.mimeType}</span>
              </a>
            );
          })}
        </div>
      )}
      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
        <button
          onClick={onReply}
          className="text-[10px] text-muted-foreground hover:text-[#C25E38] flex items-center gap-1"
        >
          <Reply className="size-3" /> Responder
        </button>
        {mine && (
          <>
            <button
              onClick={() => {
                const nb = window.prompt("Editar mensagem", m.body);
                if (nb != null && nb.trim()) onEdit(m.id, nb.trim());
              }}
              className="text-[10px] text-muted-foreground hover:text-[#C25E38]"
            >
              Editar
            </button>
            <button
              onClick={() => onDelete(m.id)}
              className="text-[10px] text-muted-foreground hover:text-rose-600"
            >
              Apagar
            </button>
          </>
        )}
        <button
          onClick={() => setShowEmoji((v) => !v)}
          className="text-[10px] text-muted-foreground hover:text-[#C25E38]"
        >
          <Smile className="size-3" />
        </button>
        {showEmoji &&
          EMOJIS.map((e) => (
            <button
              key={e}
              onClick={() => {
                onReact(m.id, e);
                setShowEmoji(false);
              }}
              className="text-sm"
            >
              {e}
            </button>
          ))}
      </div>
      {grouped.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {grouped.map(([emoji, rs]) => {
            const mineR = rs.some((r) => r.userId === currentUserId);
            return (
              <button
                key={emoji}
                onClick={() => (mineR ? onUnreact(m.id, emoji) : onReact(m.id, emoji))}
                className={cn(
                  "text-[11px] rounded-full border px-1.5 py-0.5",
                  mineR ? "bg-[#C25E38]/10 border-[#C25E38]/30" : "bg-white border-[#E0D5C3]",
                )}
              >
                {emoji} {rs.length}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
