// Pesquisas salvas e compartilháveis (localStorage, escopo por tenant).

export interface SavedSearch {
  id: string;
  name: string;
  tenantId: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  params: {
    niches: string[];
    cities: string[];
    state?: string;
    radiusKm?: number;
    expand?: boolean;
    contactFilter?: string;
    cnaes?: string[];
  };
  shared: boolean;
  lastRunAt?: string;
  lastResultCount?: number;
}

const KEY = "alliar:saved-searches";

function read(): SavedSearch[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SavedSearch[]) : [];
  } catch {
    return [];
  }
}

function write(list: SavedSearch[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
}

export function listSavedSearches(tenantId: string): SavedSearch[] {
  return read().filter((s) => s.tenantId === tenantId);
}

export function saveSearch(search: Omit<SavedSearch, "id" | "createdAt" | "updatedAt">): SavedSearch {
  const now = new Date().toISOString();
  const entry: SavedSearch = {
    ...search,
    id: `ss_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
    updatedAt: now,
  };
  const list = read();
  list.unshift(entry);
  write(list);
  return entry;
}

export function updateSavedSearch(id: string, patch: Partial<SavedSearch>): SavedSearch | null {
  const list = read();
  const idx = list.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  list[idx] = { ...list[idx]!, ...patch, updatedAt: new Date().toISOString() };
  write(list);
  return list[idx]!;
}

export function deleteSavedSearch(id: string): boolean {
  const list = read().filter((s) => s.id !== id);
  write(list);
  return true;
}

export function encodeShareUrl(search: SavedSearch): string {
  const params = new URLSearchParams();
  params.set("ss", search.id);
  return `${window.location.origin}/descoberta?${params.toString()}`;
}

export function decodeShareId(): string | null {
  try {
    return new URLSearchParams(window.location.search).get("ss");
  } catch {
    return null;
  }
}
