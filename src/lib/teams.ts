/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
const s: any = supabase;

export interface Team { id: string; tenantId: string; name: string; slug?: string | null; description?: string | null; parentTeamId?: string | null; rootTeamId?: string | null; level: number; path?: string | null; visibility: string; isArchived: boolean; createdAt: string; updatedAt: string }
export interface TeamMembership { id: string; tenantId: string; teamId: string; userId: string; role: "member" | "admin"; createdAt: string; team?: Team | null }

export async function getMyTeams(tenantId: string, userId: string): Promise<TeamMembership[]> {
  if (!tenantId || !userId) return [];
  try {
    const { data, error } = await s.from("team_members").select("*,teams(*)").eq("tenant_id", tenantId).eq("user_id", userId);
    if (error || !data) return [];
    return data.map((r: any) => ({ id: r.id, tenantId: r.tenant_id, teamId: r.team_id, userId: r.user_id, role: r.role, createdAt: r.created_at, team: r.teams ? mapTeam(r.teams) : null }));
  } catch { return []; }
}

export async function isTeamMember(tenantId: string, teamId: string, userId: string): Promise<boolean> {
  try {
    const { data } = await s.from("team_members").select("id").eq("tenant_id", tenantId).eq("team_id", teamId).eq("user_id", userId).maybeSingle();
    return !!data;
  } catch { return false; }
}

export async function getTeamMembers(tenantId: string, teamId: string): Promise<TeamMembership[]> {
  try {
    const { data, error } = await s.from("team_members").select("*").eq("tenant_id", tenantId).eq("team_id", teamId);
    if (error || !data) return [];
    return data.map((r: any) => ({ id: r.id, tenantId: r.tenant_id, teamId: r.team_id, userId: r.user_id, role: r.role, createdAt: r.created_at }));
  } catch { return []; }
}

export async function getTeams(tenantId: string): Promise<Team[]> {
  try { const { data, error } = await s.from("teams").select("*").eq("tenant_id", tenantId).eq("is_archived", false); if (error || !data) return []; return data.map(mapTeam); } catch { return []; }
}

function mapTeam(r: any): Team { return { id: r.id, tenantId: r.tenant_id, name: r.name, slug: r.slug, description: r.description, parentTeamId: r.parent_team_id, rootTeamId: r.root_team_id, level: r.level ?? 0, path: r.path, visibility: r.visibility ?? "team", isArchived: !!r.is_archived, createdAt: r.created_at, updatedAt: r.updated_at }; }
