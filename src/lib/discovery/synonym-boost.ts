import type { NicheProfile } from "./synonyms";

/**
 * Reforço de sinônimos para buscas B2B em português do Brasil.
 * Complementa (sem substituir) a tabela existente em synonyms.ts.
 */

const strip = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");

const EXTRA: Record<string, { synonyms: string[]; relatedCategories?: string[]; osm?: string[] }> = {
  "clinica de imagem": {
    synonyms: ["clínica de imagem", "radiologia", "diagnóstico por imagem", "ressonância magnética", "tomografia", "ultrassonografia", "mamografia", "raio-x", "ecocardiograma"],
    relatedCategories: ["laboratório de imagens", "equipamentos de radiologia"],
    osm: ["healthcare=radiology", "amenity=clinic"],
  },
  radiologia: {
    synonyms: ["radiologia", "clínica de imagem", "diagnóstico por imagem", "ressonância", "tomografia"],
    osm: ["healthcare=radiology"],
  },
  "clinica medica": {
    synonyms: ["clínica médica", "consultório médico", "clínica geral", "pronto atendimento", "clínica particular", "policlínica"],
    osm: ["amenity=clinic", "amenity=doctors"],
  },
  escola: {
    synonyms: ["escola", "colégio", "instituição de ensino", "escola particular", "pré-escola", "creche"],
    relatedCategories: ["material escolar", "uniformes escolares", "transporte escolar"],
    osm: ["amenity=school", "amenity=kindergarten"],
  },
  academia: {
    synonyms: ["academia de ginástica", "fitness", "musculação", "crossfit", "pilates", "yoga", "studio de treinamento"],
    relatedCategories: ["suplementos alimentares", "equipamentos de academia"],
    osm: ["leisure=fitness_centre", "amenity=gym"],
  },
  farmacia: {
    synonyms: ["farmácia", "drogaria", "farmácia popular", "farmácia de manipulação"],
    osm: ["amenity=pharmacy"],
  },
  imobiliaria: {
    synonyms: ["imobiliária", "corretora de imóveis", "administração de condomínios", "gestão imobiliária"],
    relatedCategories: ["construtora", "incorporadora"],
  },
  contabilidade: {
    synonyms: ["contabilidade", "escritório contábil", "contador", "auditoria contábil", "consultoria tributária"],
  },
  advocacia: {
    synonyms: ["escritório de advocacia", "advocacia", "advogado", "consultoria jurídica"],
  },
  logistica: {
    synonyms: ["logística", "transportadora", "distribuidora", "armazenagem", "frete", "centro de distribuição"],
    relatedCategories: ["frota de veículos", "combustíveis"],
  },
  supermercado: {
    synonyms: ["supermercado", "mercadinho", "mercearia", "atacado", "varejo alimentar", "hipermercado"],
    osm: ["shop=supermarket", "shop=convenience"],
  },
  hotel: {
    synonyms: ["hotel", "pousada", "hostel", "resort", "hotel boutique"],
    osm: ["tourism=hotel", "tourism=guest_house"],
  },
  restaurante: {
    synonyms: ["restaurante", "lanchonete", "bistrô", "cafeteria", "fast food"],
    osm: ["amenity=restaurant", "amenity=cafe", "amenity=fast_food"],
  },
  laboratorio: {
    synonyms: ["laboratório", "laboratório de análises clínicas", "exames laboratoriais", "laboratório de patologia"],
    osm: ["healthcare=laboratory"],
  },
  hospital: {
    synonyms: ["hospital", "centro médico", "pronto-socorro", "clínica hospitalar"],
    osm: ["amenity=hospital"],
  },
  construtora: {
    synonyms: ["construtora", "empreiteira", "incorporadora", "obra civil", "empresa de construção civil"],
    relatedCategories: ["material de construção", "arquitetura"],
  },
  odontologia: {
    synonyms: ["clínica odontológica", "dentista", "ortodontia", "implante dentário", "odontopediatria"],
    osm: ["amenity=dentist"],
  },
};

function variants(term: string): string[] {
  const plain = strip(term);
  if (!plain) return [];
  const out = new Set<string>([plain]);
  if (plain.endsWith("s") && plain.length > 4) out.add(plain.slice(0, -1));
  else out.add(`${plain}s`);
  if (plain.startsWith("clinica ")) out.add(`centro de ${plain}`);
  return [...out];
}

/** Adiciona sinônimos complementares e variantes morfológicas controladas. */
export function boostNicheProfile(profile: NicheProfile, terms: string[]): NicheProfile {
  const synonyms = new Set(profile.synonyms);
  const related = new Set(profile.relatedCategories ?? []);
  const osm = new Set(profile.osm);

  for (const term of terms) {
    const key = strip(term);
    const entry = EXTRA[key] ?? Object.entries(EXTRA).find(([k]) => key.includes(k) || k.includes(key))?.[1];
    if (entry) {
      entry.synonyms.forEach((s) => synonyms.add(s));
      entry.relatedCategories?.forEach((s) => related.add(s));
      entry.osm?.forEach((s) => osm.add(s));
    }
    for (const v of variants(term)) {
      if (v.length >= 4) synonyms.add(v);
    }
  }

  return {
    ...profile,
    synonyms: [...synonyms].slice(0, 32),
    relatedCategories: [...related].slice(0, 16),
    osm: [...osm].slice(0, 16),
  };
}
