/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const ConversationKind = z.enum(["direct", "group", "channel_public", "channel_private"]);
const CrmReferenceKind = z.enum(["lead", "company", "contact", "opportunity", "proposal", "task"]);

// Backend validation. `context.supabase` RLS + `context.userId`. `no `supabaseAdmin`. `no `frontend` only.

export const createInternalConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    tenantId: z.string().uuid(),
    teamId: z.string().uuid(),
    kind: ConversationKind,
    name: z.string().max(200).optional(),
    topic: z.string().max(500).optional(),
    memberIds: z.array(z.string().uuid()).max(100).default([]),
    otherUserId: z.string().uuid().optional(),
    directKey: z.string().max(200).optional(),
    slug: z.string().max(200).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    // verify `is_member` + `is_team_member`
    const { data: member } = await supabase.from("team_members").select("id").eq("tenant_id", data.tenantId).eq("team_id", data.teamId).eq("user_id", userId).maybeSingle();
    const { data: admin } = await supabase.rpc("is_tenant_admin", { t: data.tenantId });
    if (!member && !admin) throw new Error("Sem permissão para criar conversa.");

    let kind = data.kind;
    let directKey = data.directKey ?? null;
    let name = data.name ?? null;
    const memberIds = new Set<string>(data.memberIds ?? []);
    memberIds.add(userId);

    if (kind === "direct") {
      const other = data.otherUserId ?? data.memberIds?.find((x) => x !== userId);
      if (!other) throw new Error("Conversa direta exige outro usuário.");
      // other must be team member
      const { data: om } = await supabase.from("team_members").select("id").eq("tenant_id", data.tenantId).eq("team_id", data.teamId).eq("user_id", other).maybeSingle();
      if (!om) throw new Error("Destinatário não pertence à equipe.");
      const pair = [userId, other].sort();
      directKey = `direct:${pair[0]}:${pair[1]}`;
      name = name ?? null;
      memberIds.add(other);
      // reuse existing
      const { data: existing } = await supabase.from("internal_conversations").select("*").eq("team_id", data.teamId).eq("kind", "direct").eq("direct_key", directKey).maybeSingle();
      if (existing) return { ok: true, conversation: existing, reused: true };
    }

    if (kind === "channel_private") { /* members adicionados abaixo; `no `membership. `can_access` `is_team_member`. */ }
    if (kind === "group" && memberIds.size < 1) memberIds.add(userId);

    const slug = data.slug ?? (name ? name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : null);
    const { data: conv, error } = await supabase.from("internal_conversations").insert({ tenant_id: data.tenantId, team_id: data.teamId, kind, name, slug, topic: data.topic ?? null, direct_key: directKey, created_by: userId, is_archived: false }).select().single();
    if (error) throw new Error(error.message);

    const rows = [...memberIds].map((uid) => ({ tenant_id: data.tenantId, team_id: data.teamId, conversation_id: (conv as any).id, user_id: uid, role: uid === userId ? "admin" : "member" }));
    // `internal_conversation_members` `is_team_member`. `RLS`.
    const { error: me } = await supabase.from("internal_conversation_members").upsert(rows, { onConflict: "conversation_id,user_id" });
    if (me) throw new Error(me.message);
    return { ok: true, conversation: conv, reused: false };
  });

export const addConversationMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tenantId: z.string().uuid(), teamId: z.string().uuid(), conversationId: z.string().uuid(), userIdToAdd: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    // actor `is_team_member`; `no `just any`; `RLS` `icm_insert` `is_team_member`.
    const { data: actor } = await supabase.from("team_members").select("id").eq("tenant_id", data.tenantId).eq("team_id", data.teamId).eq("user_id", userId).maybeSingle();
    if (!actor) throw new Error("Sem permissão.");
    // target `is_team_member`.
    const { data: target } = await supabase.from("team_members").select("id").eq("tenant_id", data.tenantId).eq("team_id", data.teamId).eq("user_id", data.userIdToAdd).maybeSingle();
    if (!target) throw new Error("Usuário não pertence à equipe.");
    const { error } = await supabase.from("internal_conversation_members").upsert({ tenant_id: data.tenantId, team_id: data.teamId, conversation_id: data.conversationId, user_id: data.userIdToAdd, role: "member" }, { onConflict: "conversation_id,user_id" });
    if (error) throw new Error(error.message); return { ok: true };
  });

export const removeConversationMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tenantId: z.string().uuid(), teamId: z.string().uuid(), conversationId: z.string().uuid(), userIdToRemove: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    const { error } = await supabase.from("internal_conversation_members").delete().eq("tenant_id", data.tenantId).eq("conversation_id", data.conversationId).eq("user_id", data.userIdToRemove);
    if (error) throw new Error(error.message); return { ok: true };
  });

export const markNotificationRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ notificationId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", data.notificationId).eq("user_id", userId);
    if (error) throw new Error(error.message); return { ok: true };
  });

export const openCrmReference = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ kind: CrmReferenceKind, id: z.string().uuid(), tenantId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    // revalidate `is_member`. `no `frontend`. `no `cross-tenant`.
    const { data: member } = await supabase.from("user_roles").select("id").eq("tenant_id", data.tenantId).eq("user_id", userId).maybeSingle();
    if (!member) { const { data: isMember } = await supabase.rpc("is_member", { t: data.tenantId }); if (!isMember) throw new Error("Sem permissão."); }
    const table = data.kind === "lead" || data.kind === "opportunity" ? "leads"
      : data.kind === "company" || data.kind === "contact" ? "contacts"
      : data.kind === "proposal" ? "proposals"
      : data.kind === "task" ? "tasks" : null;
    if (!table) throw new Error("Tipo não suportado.");
    const { data: row, error } = await supabase.from(table).select("*").eq("tenant_id", data.tenantId).eq("id", data.id).maybeSingle();
    if (error || !row) throw new Error("Sem permissão ou registro inexistente.");
    return { ok: true, record: row };
  });

export const editMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tenantId: z.string().uuid(), messageId: z.string().uuid(), body: z.string().max(4000) }).parse(d))
  .handler(async ({ data, context }) => { const { supabase } = context as any; const { error } = await supabase.from("internal_messages").update({ body: data.body, edited_at: new Date().toISOString() }).eq("tenant_id", data.tenantId).eq("id", data.messageId); if (error) throw new Error(error.message); return { ok: true }; });

export const deleteMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tenantId: z.string().uuid(), messageId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => { const { supabase } = context as any; const { error } = await supabase.from("internal_messages").update({ deleted_at: new Date().toISOString() }).eq("tenant_id", data.tenantId).eq("id", data.messageId); if (error) throw new Error(error.message); return { ok: true }; });
