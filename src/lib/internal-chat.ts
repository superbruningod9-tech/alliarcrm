/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
const s: any = supabase;

export type ConversationKind = "direct" | "group" | "channel_public" | "channel_private";
export type CrmReferenceKind = "lead" | "company" | "contact" | "opportunity" | "proposal" | "task";

export interface InternalConversation {
  id: string;
  tenantId: string;
  teamId: string;
  kind: ConversationKind;
  name?: string | null;
  slug?: string | null;
  topic?: string | null;
  directKey?: string | null;
  createdBy?: string | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  unread?: number;
}
export interface InternalMessage {
  id: string;
  tenantId: string;
  teamId: string;
  conversationId: string;
  senderId: string;
  body: string;
  replyToId?: string | null;
  referenceKind?: CrmReferenceKind | null;
  referenceId?: string | null;
  referenceTenantId?: string | null;
  createdAt: string;
  editedAt?: string | null;
  deletedAt?: string | null;
  attachments?: InternalAttachment[];
  reactions?: InternalReaction[];
  replyTo?: { id: string; senderId: string; body: string } | null;
  senderName?: string | null;
}
export interface InternalAttachment {
  id: string;
  tenantId: string;
  teamId: string;
  messageId: string;
  storagePath: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  originalName?: string | null;
  uploadedBy?: string | null;
  createdAt: string;
  signedUrl?: string | null;
}
export interface InternalReaction {
  id: string;
  tenantId: string;
  teamId: string;
  messageId: string;
  userId: string;
  emoji: string;
  createdAt: string;
}
export interface CrmReference {
  kind: CrmReferenceKind;
  id: string;
  tenantId: string;
  label: string;
  subtitle?: string | null;
  href: string;
  canOpen: boolean;
  /** CRM context reused by `Conversas`, `notifications` and other integrations. */
  value?: number | null;
  stage?: string | null;
  status?: string | null;
  updatedAt?: string | null;
}

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const ALLOWED_MIME =
  /^(image\/(png|jpe?g|gif|webp|svg\+xml)|application\/pdf|application\/(msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document|vnd\.ms-excel|vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.presentationml\.presentation)|text\/(plain|csv|markdown)|audio\/(webm|ogg|mp4|mpeg|wav|x-wav|aac|m4a|mp3|x-m4a))$/i;

export async function listConversations(
  tenantId: string,
  teamId: string,
): Promise<InternalConversation[]> {
  try {
    const { data, error } = await s
      .from("internal_conversations")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("team_id", teamId)
      .eq("is_archived", false)
      .order("updated_at", { ascending: false });
    if (error || !data) return [];
    return data.map(mapConversation);
  } catch {
    return [];
  }
}

export async function listMessages(
  tenantId: string,
  conversationId: string,
  limit = 200,
): Promise<InternalMessage[]> {
  try {
    const { data, error } = await s
      .from("internal_messages")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("conversation_id", conversationId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .limit(limit);
    if (error || !data) return [];
    const msgs: InternalMessage[] = (data as any[]).map(mapMessage);
    const ids: string[] = msgs.map((m: InternalMessage) => m.id);
    if (!ids.length) return msgs;
    const [atts, reacts, replies] = await Promise.all([
      s.from("internal_message_attachments").select("*").in("message_id", ids),
      s.from("internal_message_reactions").select("*").in("message_id", ids),
      s
        .from("internal_messages")
        .select("id,sender_id,body")
        .in(
          "id",
          msgs.map((m: InternalMessage) => m.replyToId).filter((x): x is string => !!x),
        ),
    ]);
    const attList = (atts.data ?? []) as any[];
    const reactList = (reacts.data ?? []) as any[];
    const replyList = (replies.data ?? []) as any[];
    const withAtts = await Promise.all(
      msgs.map(async (m: InternalMessage) => {
        const attachments = attList.filter((a) => a.message_id === m.id).map(mapAttachment);
        for (const a of attachments) {
          a.signedUrl = await getSignedAttachmentUrl(a.storagePath, 300);
        }
        const reactions = reactList.filter((r) => r.message_id === m.id).map(mapReaction);
        const reply = m.replyToId ? replyList.find((r) => r.id === m.replyToId) : null;
        return {
          ...m,
          attachments,
          reactions,
          replyTo: reply ? { id: reply.id, senderId: reply.sender_id, body: reply.body } : null,
        };
      }),
    );
    return withAtts;
  } catch {
    return [];
  }
}

export async function searchMessages(
  tenantId: string,
  teamId: string,
  query: string,
  limit = 50,
): Promise<InternalMessage[]> {
  try {
    const { data, error } = await s
      .from("internal_messages")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("team_id", teamId)
      .is("deleted_at", null)
      .ilike("body", `%${query.replace(/[%_]/g, "")}%`)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data.map(mapMessage);
  } catch {
    return [];
  }
}
export async function listConversationsSearch(
  tenantId: string,
  teamId: string,
  query: string,
): Promise<InternalConversation[]> {
  const all = await listConversations(tenantId, teamId);
  const q = query.toLowerCase();
  return all.filter(
    (c) =>
      (c.name ?? "").toLowerCase().includes(q) ||
      (c.topic ?? "").toLowerCase().includes(q) ||
      (c.slug ?? "").toLowerCase().includes(q),
  );
}

export async function sendMessage(input: {
  tenantId: string;
  teamId: string;
  conversationId: string;
  senderId: string;
  body: string;
  replyToId?: string | null;
  referenceKind?: CrmReferenceKind | null;
  referenceId?: string | null;
  referenceTenantId?: string | null;
  attachmentPaths?: {
    storagePath: string;
    mimeType?: string | null;
    sizeBytes?: number | null;
    originalName?: string | null;
  }[];
}): Promise<{ ok: boolean; message?: InternalMessage; error?: string }> {
  try {
    const { data, error } = await s
      .from("internal_messages")
      .insert({
        tenant_id: input.tenantId,
        team_id: input.teamId,
        conversation_id: input.conversationId,
        sender_id: input.senderId,
        body: input.body,
        reply_to_id: input.replyToId ?? null,
        reference_kind: input.referenceKind ?? null,
        reference_id: input.referenceId ?? null,
        reference_tenant_id: input.referenceTenantId ?? input.tenantId,
      })
      .select()
      .single();
    if (error) return { ok: false, error: error.message };
    const msg = mapMessage(data);
    for (const a of input.attachmentPaths ?? []) {
      await s.from("internal_message_attachments").insert({
        tenant_id: input.tenantId,
        team_id: input.teamId,
        message_id: msg.id,
        storage_path: a.storagePath,
        mime_type: a.mimeType ?? null,
        size_bytes: a.sizeBytes ?? null,
        original_name: a.originalName ?? null,
        uploaded_by: input.senderId,
      });
    }
    await s
      .from("internal_conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", input.conversationId);
    try {
      const { data: mem } = await s
        .from("internal_conversation_members")
        .select("user_id")
        .eq("conversation_id", input.conversationId);
      const recipients = (mem ?? [])
        .map((m: any) => m.user_id)
        .filter((u: string) => u !== input.senderId);
      for (const u of recipients) {
        await s.from("notifications").upsert(
          {
            tenant_id: input.tenantId,
            team_id: input.teamId,
            user_id: u,
            kind: "internal_message",
            title: "Nova mensagem",
            body: input.body.slice(0, 200),
            reference_kind: "message",
            reference_id: msg.id,
            conversation_id: input.conversationId,
            message_id: msg.id,
            dedupe_key: `message:${msg.id}:${u}`,
          },
          { onConflict: "user_id,dedupe_key", ignoreDuplicates: true },
        );
      }
    } catch {}
    return { ok: true, message: msg };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "sendMessage failed" };
  }
}

export async function addReaction(
  tenantId: string,
  teamId: string,
  messageId: string,
  userId: string,
  emoji: string,
): Promise<boolean> {
  try {
    const { error } = await s
      .from("internal_message_reactions")
      .upsert(
        { tenant_id: tenantId, team_id: teamId, message_id: messageId, user_id: userId, emoji },
        { onConflict: "message_id,user_id,emoji", ignoreDuplicates: true },
      );
    return !error;
  } catch {
    return false;
  }
}
export async function removeReaction(
  tenantId: string,
  messageId: string,
  userId: string,
  emoji: string,
): Promise<boolean> {
  try {
    await s
      .from("internal_message_reactions")
      .delete()
      .eq("tenant_id", tenantId)
      .eq("message_id", messageId)
      .eq("user_id", userId)
      .eq("emoji", emoji);
    return true;
  } catch {
    return false;
  }
}
export async function markRead(
  tenantId: string,
  teamId: string,
  conversationId: string,
  messageId: string,
  userId: string,
): Promise<boolean> {
  try {
    const { error } = await s.from("internal_message_reads").upsert(
      {
        tenant_id: tenantId,
        team_id: teamId,
        conversation_id: conversationId,
        message_id: messageId,
        user_id: userId,
        read_at: new Date().toISOString(),
      },
      { onConflict: "conversation_id,user_id,message_id", ignoreDuplicates: true },
    );
    return !error;
  } catch {
    return false;
  }
}
export async function listUnread(
  tenantId: string,
  userId: string,
  conversationId?: string,
): Promise<number> {
  try {
    let q = s
      .from("internal_messages")
      .select("id")
      .eq("tenant_id", tenantId)
      .neq("sender_id", userId)
      .is("deleted_at", null);
    if (conversationId) q = q.eq("conversation_id", conversationId);
    const { data: msgs } = await q;
    const ids = (msgs ?? []).map((m: any) => m.id);
    if (!ids.length) return 0;
    let rq = s
      .from("internal_message_reads")
      .select("message_id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .in("message_id", ids);
    if (conversationId) rq = rq.eq("conversation_id", conversationId);
    const { data: reads } = await rq;
    const readSet = new Set((reads ?? []).map((r: any) => r.message_id));
    return ids.filter((id: string) => !readSet.has(id)).length;
  } catch {
    return 0;
  }
}

export async function uploadAttachment(
  tenantId: string,
  teamId: string,
  conversationId: string,
  file: File,
): Promise<{ ok: boolean; storagePath?: string; error?: string }> {
  if (file.size > MAX_ATTACHMENT_BYTES) return { ok: false, error: "Arquivo maior que 25MB." };
  const mime =
    ((file.type || "").split(";")[0] ?? "").trim().toLowerCase() || "application/octet-stream";
  if (!ALLOWED_MIME.test(mime))
    return { ok: false, error: `Tipo não permitido: ${file.type || "desconhecido"}.` };
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${tenantId}/${teamId}/${conversationId}/${crypto.randomUUID()}.${ext}`;
  try {
    const { error } = await supabase.storage
      .from("internal-chat-attachments")
      .upload(path, file, { cacheControl: "3600", upsert: false, contentType: mime });
    if (error) return { ok: false, error: error.message };
    return { ok: true, storagePath: path };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "upload failed" };
  }
}
export async function getSignedAttachmentUrl(
  storagePath: string,
  expiresIn = 300,
): Promise<string | null> {
  try {
    const { data, error } = await supabase.storage
      .from("internal-chat-attachments")
      .createSignedUrl(storagePath, expiresIn);
    if (error) return null;
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}

export async function listNotifications(
  tenantId: string,
  userId: string,
  limit = 50,
): Promise<any[]> {
  try {
    const { data, error } = await s
      .from("notifications")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data;
  } catch {
    return [];
  }
}

export async function canOpenReference(
  kind: CrmReferenceKind,
  id: string,
  tenantId: string,
): Promise<boolean> {
  const table =
    kind === "lead" || kind === "opportunity"
      ? "leads"
      : kind === "company" || kind === "contact"
        ? "contacts"
        : kind === "proposal"
          ? "proposals"
          : kind === "task"
            ? "tasks"
            : null;
  if (!table) return false;
  try {
    const { data } = await s
      .from(table)
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("id", id)
      .maybeSingle();
    return !!data;
  } catch {
    return false;
  }
}
export function referenceHref(kind: CrmReferenceKind, id: string): string {
  switch (kind) {
    case "lead":
    case "opportunity":
      return `/pipeline?lead=${id}`;
    case "company":
    case "contact":
      return `/contatos?id=${id}`;
    case "proposal":
      return `/propostas?id=${id}`;
    case "task":
      return `/dialer`;
    default:
      return `/inbox`;
  }
}
export async function resolveReference(
  kind: CrmReferenceKind,
  id: string,
  tenantId: string,
): Promise<CrmReference | null> {
  const canOpen = await canOpenReference(kind, id, tenantId);
  if (!canOpen) return null;
  let label = id;
  let subtitle: string | null = null;
  let value: number | null = null;
  let stage: string | null = null;
  let status: string | null = null;
  let updatedAt: string | null = null;
  try {
    if (kind === "lead" || kind === "opportunity") {
      const { data } = await s
        .from("leads")
        .select("contact_id,contacts(name,company),value,stage,updated_at")
        .eq("tenant_id", tenantId)
        .eq("id", id)
        .maybeSingle();
      label = data?.contacts?.name ?? id;
      subtitle = data?.contacts?.company ?? null;
      value =
        typeof data?.value === "number"
          ? data.value
          : data?.value != null
            ? Number(data.value)
            : null;
      stage = data?.stage ?? null;
      updatedAt = data?.updated_at ?? null;
    } else if (kind === "company" || kind === "contact") {
      const { data } = await s
        .from("contacts")
        .select("name,company")
        .eq("tenant_id", tenantId)
        .eq("id", id)
        .maybeSingle();
      label = data?.name ?? id;
      subtitle = data?.company ?? null;
    } else if (kind === "proposal") {
      const { data } = await s
        .from("proposals")
        .select("id,status")
        .eq("tenant_id", tenantId)
        .eq("id", id)
        .maybeSingle();
      label = `Proposta ${data?.id ?? id}`;
      subtitle = data?.status ?? null;
      status = data?.status ?? null;
    } else if (kind === "task") {
      const { data } = await s
        .from("tasks")
        .select("title,status")
        .eq("tenant_id", tenantId)
        .eq("id", id)
        .maybeSingle();
      label = data?.title ?? id;
      subtitle = data?.status ?? null;
      status = data?.status ?? null;
    }
  } catch {}
  return {
    kind,
    id,
    tenantId,
    label,
    subtitle,
    href: referenceHref(kind, id),
    canOpen,
    value,
    stage,
    status,
    updatedAt,
  };
}

function mapConversation(r: any): InternalConversation {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    teamId: r.team_id,
    kind: r.kind,
    name: r.name,
    slug: r.slug,
    topic: r.topic,
    directKey: r.direct_key,
    createdBy: r.created_by,
    isArchived: !!r.is_archived,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function mapMessage(r: any): InternalMessage {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    teamId: r.team_id,
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    body: r.body,
    replyToId: r.reply_to_id,
    referenceKind: r.reference_kind,
    referenceId: r.reference_id,
    referenceTenantId: r.reference_tenant_id,
    createdAt: r.created_at,
    editedAt: r.edited_at,
    deletedAt: r.deleted_at,
  };
}
function mapAttachment(r: any): InternalAttachment {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    teamId: r.team_id,
    messageId: r.message_id,
    storagePath: r.storage_path,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    originalName: r.original_name,
    uploadedBy: r.uploaded_by,
    createdAt: r.created_at,
  };
}
function mapReaction(r: any): InternalReaction {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    teamId: r.team_id,
    messageId: r.message_id,
    userId: r.user_id,
    emoji: r.emoji,
    createdAt: r.created_at,
  };
}
