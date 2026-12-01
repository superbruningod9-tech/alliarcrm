import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { sanitizeText, isSafeUrl } from "@/lib/security";
import { saveConnection, getConnection } from "@/lib/appUserConnections.server";
import { decryptConnectionKey } from "@/lib/connectionKeyCrypto.server";

export interface PublicProfile {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  jobTitle: string;
  company: string;
  linkedinUrl: string | null;
  email: string | null;
  website: string | null;
  socials: Record<string, string>;
}

const PROFILE_CONNECTOR = "profile";
const UUID = z.string().uuid();

function cleanUrl(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  if (s.startsWith("mailto:")) return null;
  return isSafeUrl(s) ? s : null;
}

function parseProfile(raw: string | null | undefined, userId: string): Partial<PublicProfile> {
  if (!raw) return {};
  try {
    const p = JSON.parse(raw) as Partial<PublicProfile>;
    return {
      bio: sanitizeText(p.bio ?? ""),
      jobTitle: sanitizeText(p.jobTitle ?? ""),
      company: sanitizeText(p.company ?? ""),
      linkedinUrl: cleanUrl(p.linkedinUrl),
      email: p.email ? sanitizeText(p.email) : null,
      website: cleanUrl(p.website),
      socials: Object.fromEntries(
        Object.entries(p.socials ?? {})
          .filter((e): e is [string, string] => typeof e[1] === "string")
          .map(([k, v]) => [k, cleanUrl(v) ?? ""] as const)
          .filter(([, v]) => v),
      ),
      userId,
    };
  } catch {
    return {};
  }
}

const ProfileInput = z.object({
  displayName: z.string().max(120).optional(),
  avatarUrl: z.string().max(1000).optional().nullable(),
  bio: z.string().max(1500).optional(),
  jobTitle: z.string().max(160).optional(),
  company: z.string().max(200).optional(),
  linkedinUrl: z.string().max(500).optional().nullable(),
  email: z.string().max(200).optional().nullable(),
  website: z.string().max(500).optional().nullable(),
  socials: z.record(z.string().max(500)).optional(),
});

export const savePublicProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => ProfileInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const profile: PublicProfile = {
      userId,
      displayName: sanitizeText(data.displayName ?? ""),
      avatarUrl: cleanUrl(data.avatarUrl ?? null),
      bio: sanitizeText(data.bio ?? ""),
      jobTitle: sanitizeText(data.jobTitle ?? ""),
      company: sanitizeText(data.company ?? ""),
      linkedinUrl: cleanUrl(data.linkedinUrl ?? null),
      email: data.email ? sanitizeText(data.email) : null,
      website: cleanUrl(data.website ?? null),
      socials: Object.fromEntries(
        Object.entries(data.socials ?? {})
          .map(([k, v]) => [k, cleanUrl(v) ?? ""])
          .filter(([, v]) => v),
      ),
    };
    await supabase
      .from("profiles")
      .update({ display_name: profile.displayName || null, avatar_url: profile.avatarUrl || null })
      .eq("id", userId);
    await saveConnection(
      "user",
      userId,
      userId,
      PROFILE_CONNECTOR,
      JSON.stringify(profile),
      profile.email,
    );
    return { ok: true, profile };
  });

export const getMyPublicProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({}).parse(d ?? {}))
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    const conn = await getConnection("user", userId, PROFILE_CONNECTOR);
    const parsed = parseProfile(conn?.key ?? null, userId);
    const { data: prof } = await supabase
      .from("profiles")
      .select("display_name,avatar_url")
      .eq("id", userId)
      .maybeSingle();
    const profile: PublicProfile = {
      userId,
      displayName: parsed.displayName || prof?.display_name || "",
      avatarUrl: parsed.avatarUrl ?? prof?.avatar_url ?? null,
      bio: parsed.bio ?? "",
      jobTitle: parsed.jobTitle ?? "",
      company: parsed.company ?? "",
      linkedinUrl: parsed.linkedinUrl ?? null,
      email: parsed.email ?? conn?.email ?? null,
      website: parsed.website ?? null,
      socials: parsed.socials ?? {},
    };
    return { ok: true, profile };
  });

export const getPublicProfiles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ tenantId: UUID, userIds: z.array(UUID).max(100).default([]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    const { data: isMember } = await supabase.rpc("is_member", { t: data.tenantId });
    if (!isMember) return { ok: true, profiles: [] as PublicProfile[] };
    const ids = data.userIds.length ? data.userIds : [];
    const db: any = await (await import("@/integrations/supabase/client.server")).supabaseAdmin;
    const [{ data: profiles }, { data: conns }, { data: members }] = await Promise.all([
      ids.length
        ? db.from("profiles").select("id,display_name,avatar_url").in("id", ids)
        : Promise.resolve({ data: [] as any[] }),
      ids.length
        ? db
            .from("app_user_connections")
            .select("owner_id,connection_key_ciphertext,account_email")
            .eq("owner_kind", "user")
            .eq("connector_id", PROFILE_CONNECTOR)
            .in("owner_id", ids)
        : Promise.resolve({ data: [] as any[] }),
      db
        .from("tenant_members")
        .select("user_id,display_name,email")
        .eq("tenant_id", data.tenantId)
        .in("user_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
    ]);
    const profileRows = (profiles ?? []) as any[];
    const connRows = (conns ?? []) as any[];
    const memberRows = (members ?? []) as any[];
    const out: PublicProfile[] = ids.map((userId) => {
      const prof = profileRows.find((p) => p.id === userId);
      const conn = connRows.find((c) => c.owner_id === userId);
      let stored: Partial<PublicProfile> = {};
      if (conn?.connection_key_ciphertext) {
        try {
          stored = parseProfile(decryptConnectionKey(conn.connection_key_ciphertext), userId);
        } catch {
          stored = {};
        }
      }
      const mem = memberRows.find((m) => m.user_id === userId);
      return {
        userId,
        displayName: stored.displayName || prof?.display_name || mem?.display_name || "Membro",
        avatarUrl: stored.avatarUrl ?? prof?.avatar_url ?? null,
        bio: stored.bio ?? "",
        jobTitle: stored.jobTitle ?? "",
        company: stored.company ?? "",
        linkedinUrl: stored.linkedinUrl ?? null,
        email: stored.email ?? conn?.account_email ?? mem?.email ?? null,
        website: stored.website ?? null,
        socials: stored.socials ?? {},
      };
    });
    return { ok: true, profiles: out };
  });
