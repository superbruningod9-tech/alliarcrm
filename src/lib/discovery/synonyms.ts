const strip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
import { boostNicheProfile } from "./synonym-boost";

export interface NicheProfile {
  label: string;
  synonyms: string[];
  /** Categorias e vertentes relacionadas separadas (ex: distribuidores, atacado, insumos) */
  relatedCategories?: string[];
  /** CNAEs principais e secundários associados ao nicho */
  cnaes?: string[];
  /** seletores OSM (chave=valor ou chave) */
  osm: string[];
}

/** Gera variações morfológicas (singular/plural) em português */
export function generateMorphologicalVariations(term: string): string[] {
  const t = term.trim().toLowerCase();
  const variations = new Set<string>([t]);

  // Se termina com 's', gera versão no singular
  if (t.endsWith("ns")) {
    variations.add(t.slice(0, -2) + "m");
  } else if (t.endsWith("is") && (t.endsWith("ais") || t.endsWith("eis") || t.endsWith("ois"))) {
    variations.add(t.slice(0, -2) + "l");
  } else if (t.endsWith("res") || t.endsWith("zes") || t.endsWith("ses")) {
    variations.add(t.slice(0, -2));
  } else if (t.endsWith("s") && !t.endsWith("ss") && t.length > 3) {
    variations.add(t.slice(0, -1));
  }

  // Gera versão no plural
  if (t.endsWith("m")) {
    variations.add(t.slice(0, -1) + "ns");
  } else if (t.endsWith("r") || t.endsWith("z")) {
    variations.add(t + "es");
  } else if (t.endsWith("l") && !t.endsWith("el")) {
    variations.add(t.slice(0, -1) + "is");
  } else if (!t.endsWith("s")) {
    variations.add(t + "s");
  }

  return [...variations];
}

const NICHES: { match: string[]; profile: NicheProfile }[] = [
  {
    match: ["pet shop", "petshop", "pet", "veterinario", "veterinaria", "banho e tosa"],
    profile: {
      label: "Pet shop",
      synonyms: ["pet shop", "banho e tosa", "clínica veterinária", "hotel para cães", "agropecuária", "veterinário", "veterinária", "pet care", "estética animal", "hospital veterinário"],
      relatedCategories: ["distribuidora de rações", "produtos agropecuários", "creche canina", "adestramento de cães"],
      cnaes: ["4789-0/04", "7500-1/00", "9609-2/08"],
      osm: ["shop=pet", "amenity=veterinary", "shop=pet_grooming", "amenity=animal_boarding"],
    },
  },
  {
    match: ["odonto", "dentista", "clinica odontologica", "ortodontia"],
    profile: {
      label: "Clínica odontológica",
      synonyms: ["clínica odontológica", "dentista", "ortodontia", "implante dentário", "consultório odontológico", "odontopediatria", "prótese dentária", "endodontia", "harmonização orofacial"],
      relatedCategories: ["laboratório de prótese dentária", "distribuidora de produtos odontológicos", "radiologia odontológica"],
      cnaes: ["8630-5/04", "3250-7/06"],
      osm: ["amenity=dentist", "healthcare=dentist"],
    },
  },
  {
    match: ["oficina", "mecanica", "auto center", "auto eletrica", "funilaria"],
    profile: {
      label: "Oficina mecânica",
      synonyms: ["oficina mecânica", "auto center", "mecânico", "funilaria e pintura", "auto elétrica", "reparação automotiva", "troca de óleo", "pneus", "geometria e balanceamento"],
      relatedCategories: ["loja de autopeças", "distribuidora de peças automotivas", "auto socorro e guincho", "retífica de motores"],
      cnaes: ["4520-0/01", "4520-0/02", "4530-7/03"],
      osm: ["shop=car_repair", "craft=mechanic", "shop=tyres", "shop=car_parts"],
    },
  },
  {
    match: ["academia", "fitness", "crossfit", "pilates", "musculacao"],
    profile: {
      label: "Academia",
      synonyms: ["academia", "crossfit", "pilates", "estúdio fitness", "musculação", "treinamento funcional", "artes marciais", "ginástica", "box de cross training"],
      relatedCategories: ["loja de suplementos", "distribuidora de suplementos alimentares", "fisioterapia esportiva"],
      cnaes: ["9313-1/00", "9312-3/00"],
      osm: ["leisure=fitness_centre", "leisure=sports_centre", "sport=fitness"],
    },
  },
  {
    match: ["farmacia", "drogaria", "manipulacao"],
    profile: {
      label: "Farmácia",
      synonyms: [
        "farmácia", "drogaria", "farmácia de manipulação", "farmácia magistral",
        "farmácia independente", "farmácia de bairro", "farmácia popular", "farmácia especializada",
        "produtos farmacêuticos", "medicamentos"
      ],
      relatedCategories: [
        "distribuidora de medicamentos", "distribuidora farmacêutica",
        "produtos hospitalares", "laboratório farmacêutico"
      ],
      cnaes: ["4771-7/01", "4771-7/02", "4771-7/03", "4644-3/01"],
      osm: ["amenity=pharmacy", "healthcare=pharmacy"],
    },
  },
  {
    match: ["restaurante", "lanchonete", "pizzaria", "hamburgueria", "gastronomia", "bistro", "comida"],
    profile: {
      label: "Restaurante",
      synonyms: ["restaurante", "lanchonete", "pizzaria", "hamburgueria", "bar e restaurante", "churrascaria", "bistrô", "comida caseira", "delivery", "cafeteria", "sushi bar"],
      relatedCategories: ["distribuidora de alimentos", "frigorífico", "hortifruti atacado", "cozinha industrial", "panificação atacado"],
      cnaes: ["5611-2/01", "5611-2/03", "5620-1/01"],
      osm: ["amenity=restaurant", "amenity=fast_food", "amenity=cafe", "amenity=bar"],
    },
  },
  {
    match: ["salao", "beleza", "barbearia", "cabeleireiro", "estetica", "manicure"],
    profile: {
      label: "Salão de beleza",
      synonyms: ["salão de beleza", "barbearia", "cabeleireiro", "estúdio de unhas", "estética", "design de sobrancelhas", "depilação", "podologia", "clínica de estética"],
      relatedCategories: ["distribuidora de cosméticos", "produtos de beleza atacado", "escola de estética e micropigmentação"],
      cnaes: ["9602-5/01", "9602-5/02"],
      osm: ["shop=hairdresser", "shop=beauty", "shop=nails", "amenity=barber"],
    },
  },
  {
    match: ["laboratorio", "analises clinicas", "laboratorio clinico", "exames laboratoriais"],
    profile: {
      label: "Laboratório de análises clínicas",
      synonyms: [
        "laboratório de análises clínicas",
        "laboratório",
        "análises clínicas",
        "laboratório clínico",
        "exames laboratoriais",
      ],
      relatedCategories: ["diagnóstico por imagem", "posto de coleta laboratorial"],
      cnaes: ["8640-2/02", "8640-2/01"],
      osm: ["healthcare=laboratory", "amenity=laboratory"],
    },
  },
  {
    match: ["clinica medica", "medico", "clinica", "consultorio", "saude", "policlinica"],
    profile: {
      label: "Clínica médica",
      synonyms: ["clínica médica", "consultório médico", "policlínica", "clínica de saúde", "centro médico", "medicina diagnóstica", "fisioterapia", "psicologia", "exames laboratoriais"],
      relatedCategories: ["laboratório de análises clínicas", "distribuidora de material hospitalar", "equipamentos médicos"],
      cnaes: ["8630-5/01", "8630-5/02", "8640-2/02"],
      osm: ["amenity=clinic", "amenity=doctors", "healthcare=clinic", "healthcare=doctor"],
    },
  },
  {
    match: ["advocacia", "advogado", "juridico", "direito"],
    profile: {
      label: "Advocacia",
      synonyms: ["escritório de advocacia", "advogado", "assessoria jurídica", "consultoria jurídica", "sociedade de advogados"],
      osm: ["office=lawyer", "office=notary"],
    },
  },
  {
    match: ["contabilidade", "contador", "fiscal"],
    profile: {
      label: "Contabilidade",
      synonyms: ["escritório de contabilidade", "contador", "assessoria contábil", "consultoria tributária", "perícia contábil"],
      osm: ["office=accountant", "office=financial"],
    },
  },
  {
    match: ["arquitetura", "arquiteto", "engenharia", "design de interiores"],
    profile: {
      label: "Arquitetura e Engenharia",
      synonyms: ["escritório de arquitetura", "arquiteto", "design de interiores", "engenharia civil", "projetos estruturais", "construções"],
      osm: ["office=architect", "office=engineer", "craft=carpenter"],
    },
  },
  {
    match: ["escola", "curso", "idiomas", "colegio", "creche"],
    profile: {
      label: "Educação",
      synonyms: ["escola", "curso de idiomas", "escola de música", "reforço escolar", "creche", "colégio", "centro educacional"],
      osm: ["amenity=school", "amenity=language_school", "amenity=kindergarten", "amenity=music_school"],
    },
  },
  {
    match: ["imobiliaria", "corretor", "imoveis"],
    profile: {
      label: "Imobiliária",
      synonyms: ["imobiliária", "corretor de imóveis", "administradora de imóveis", "venda de imóveis", "locação de imóveis"],
      osm: ["office=estate_agent"],
    },
  },
  {
    match: ["hotel", "pousada", "hospedagem", "hostel"],
    profile: {
      label: "Hotelaria",
      synonyms: ["hotel", "pousada", "hostel", "hospedagem", "flat", "resort"],
      osm: ["tourism=hotel", "tourism=guest_house", "tourism=hostel", "tourism=motel"],
    },
  },
  {
    match: ["supermercado", "mercado", "mercearia", "minimercado"],
    profile: {
      label: "Supermercado",
      synonyms: ["supermercado", "mercado", "mercearia", "minimercado", "empório", "hortifruti"],
      osm: ["shop=supermarket", "shop=convenience", "shop=greengrocer"],
    },
  },
  {
    match: ["padaria", "confeitaria", "doceria"],
    profile: {
      label: "Padaria",
      synonyms: ["padaria", "confeitaria", "doceria", "panificadora", "pães artesanais"],
      osm: ["shop=bakery", "shop=pastry"],
    },
  },
  {
    match: ["otica", "oculos", "oticas"],
    profile: {
      label: "Ótica",
      synonyms: ["ótica", "óptica", "optometria", "óculos e lentes"],
      osm: ["shop=optician", "healthcare=optometrist"],
    },
  },
  {
    match: ["loja de roupa", "moda", "vestuario", "calcados", "boutique"],
    profile: {
      label: "Moda e Vestuário",
      synonyms: ["loja de roupas", "boutique", "moda feminina", "moda masculina", "loja de calçados", "acessórios de moda"],
      osm: ["shop=clothes", "shop=boutique", "shop=shoes"],
    },
  },
  {
    match: ["construcao", "material de construcao", "tintas", "ferragens"],
    profile: {
      label: "Material de construção",
      synonyms: ["material de construção", "casa de tintas", "ferragens", "madeireira", "materiais elétricos e hidráulicos"],
      osm: ["shop=doityourself", "shop=hardware", "shop=paint", "shop=trade"],
    },
  },
  {
    match: ["tecnologia", "software", "ti", "informatica", "sistemas", "desenvolvimento"],
    profile: {
      label: "Tecnologia e Software",
      synonyms: ["empresa de software", "tecnologia da informação", "consultoria de ti", "desenvolvimento web", "suporte de informática"],
      osm: ["office=it", "office=company", "shop=computer"],
    },
  },
  {
    match: ["energia solar", "solar", "fotovoltaica"],
    profile: {
      label: "Energia Solar",
      synonyms: ["energia solar", "painéis solares", "energia fotovoltaica", "engenharia solar"],
      osm: ["office=energy", "shop=energy", "office=company"],
    },
  },
  {
    match: ["logistica", "transportadora", "frete"],
    profile: {
      label: "Transporte e Logística",
      synonyms: ["transportadora", "logística", "fretes e encomendas", "armazém logístico", "transportes rodoviários", "courier", "mototaxi", "motoboy"],
      relatedCategories: ["agência de viagens", "locadora de veículos", "armazém e galpão"],
      cnaes: ["4930-2/01", "4930-2/02", "5250-8/05"],
      osm: ["office=logistics", "office=company", "amenity=courier"],
    },
  },
  {
    match: ["clinica estetica", "estetica corporal", "harmonizacao", "botox", "preenchimento", "laser"],
    profile: {
      label: "Clínica Estética",
      synonyms: ["clínica estética", "clínica de harmonização facial", "botox e preenchimento", "laser estético", "emagrecimento", "lipo sem cirurgia", "lipocavitação", "peeling", "drenagem linfática"],
      relatedCategories: ["distribuidora de cosméticos profissionais", "equipamentos estéticos"],
      cnaes: ["9602-5/01", "8630-5/09"],
      osm: ["shop=beauty", "amenity=clinic"],
    },
  },
  {
    match: ["loja de moveis", "moveis", "colchao", "decoracao", "home decor"],
    profile: {
      label: "Móveis e Decoração",
      synonyms: ["loja de móveis", "móveis planejados", "marcenaria", "decoração de interiores", "colchões e camas", "estofados", "home center", "utilidades domésticas"],
      relatedCategories: ["distribuidora de colchões", "atacado de decoração", "tapetes e cortinas"],
      cnaes: ["4754-7/01", "4754-7/02", "3101-2/00"],
      osm: ["shop=furniture", "shop=houseware", "shop=interior_decoration"],
    },
  },
  {
    match: ["eletrodomestico", "eletronica", "informatica", "celular", "assistencia tecnica"],
    profile: {
      label: "Eletrônicos e Assistência Técnica",
      synonyms: ["eletrodomésticos", "eletrônicos", "celular e smartphone", "assistência técnica", "conserto de celular", "informática", "computadores e notebooks", "acessórios de celular"],
      relatedCategories: ["distribuidora de peças eletrônicas", "atacado de smartphones", "importadora de eletrônicos"],
      cnaes: ["4753-9/00", "9521-5/00", "9512-6/00"],
      osm: ["shop=electronics", "shop=mobile_phone", "shop=computer"],
    },
  },
  {
    match: ["agencia de publicidade", "marketing digital", "marketing", "agencia de comunicacao", "social media", "gestao de redes sociais", "trafego pago"],
    profile: {
      label: "Agência de Marketing",
      synonyms: ["agência de publicidade", "marketing digital", "gestão de redes sociais", "agência de comunicação", "produção de conteúdo", "inbound marketing", "tráfego pago", "SEO", "branding", "identidade visual"],
      relatedCategories: ["produtora de vídeo", "estúdio de fotografia comercial", "gráfica e impressão"],
      cnaes: ["7311-4/00", "7319-0/01", "7319-0/02"],
      osm: ["office=advertising_agency", "office=company"],
    },
  },
  {
    match: ["academia de ingles", "escola de idiomas", "curso de ingles", "intercambio"],
    profile: {
      label: "Escola de Idiomas",
      synonyms: ["escola de idiomas", "curso de inglês", "curso de espanhol", "intercâmbio", "aulas particulares de idiomas", "inglês online"],
      relatedCategories: ["escola de música", "cursos de idiomas online"],
      cnaes: ["8599-6/04"],
      osm: ["amenity=language_school"],
    },
  },
  {
    match: ["clinica de fisioterapia", "fisioterapia", "reabilitacao", "ortopedia"],
    profile: {
      label: "Fisioterapia",
      synonyms: ["clínica de fisioterapia", "fisioterapia", "reabilitação física", "ortopedia e traumatologia", "fisioterapia esportiva", "pilates clínico", "acupuntura"],
      relatedCategories: ["equipamentos de fisioterapia", "distribuidora de produtos ortopédicos"],
      cnaes: ["8650-0/01"],
      osm: ["healthcare=physiotherapist", "amenity=clinic"],
    },
  },
  {
    match: ["joalheria", "relojoaria", "bijouteria", "ouro e prata"],
    profile: {
      label: "Joalheria",
      synonyms: ["joalheria", "relojoaria", "bijuteria", "ouro e prata", "semijoias", "ourivesaria", "relógios de luxo"],
      relatedCategories: ["distribuidora de semijoias", "atacado de bijuterias"],
      cnaes: ["4783-1/01", "3211-6/00"],
      osm: ["shop=jewelry", "shop=watches"],
    },
  },
  {
    match: ["lava rapido", "lavagem de carros", "detailing", "higienizacao automotiva"],
    profile: {
      label: "Lava Rápido",
      synonyms: ["lava rápido", "lavagem de carros", "car wash", "higienização automotiva", "detailing", "polimento e cristalização", "martelinho de ouro"],
      relatedCategories: ["distribuidora de produtos automotivos", "acessórios para automóveis"],
      cnaes: ["4529-1/01", "4520-0/08"],
      osm: ["amenity=car_wash"],
    },
  },
  {
    match: ["cartorio", "despachante", "registro de imoveis", "servicos notariais"],
    profile: {
      label: "Cartório e Despachante",
      synonyms: ["cartório", "despachante", "tabelionato", "registro de imóveis", "serviços notariais", "reconhecimento de firma", "autenticação de documentos"],
      relatedCategories: ["escritório de advocacia", "contabilidade"],
      cnaes: ["6912-5/00", "6911-7/01"],
      osm: ["office=notary", "office=government"],
    },
  },
  {
    match: ["clinica psicologica", "psicologo", "terapia", "psiquiatra", "saude mental"],
    profile: {
      label: "Psicologia e Saúde Mental",
      synonyms: ["psicólogo", "terapeuta", "clínica psicológica", "psiquiatria", "terapia cognitivo-comportamental", "saúde mental", "atendimento online", "coaching"],
      relatedCategories: ["clínica médica", "centro de reabilitação"],
      cnaes: ["8630-5/06"],
      osm: ["healthcare=psychotherapist", "amenity=clinic"],
    },
  },
  {
    match: ["fabrica", "fábrica", "industria", "indústria", "manufatura", "metalurgica", "metalúrgica", "usinagem", "fabril"],
    profile: {
      label: "Fábrica / Indústria",
      synonyms: [
        "fábrica",
        "indústria",
        "manufatura",
        "metalúrgica",
        "usinagem",
        "produção industrial",
        "planta industrial",
        "galpão industrial",
      ],
      relatedCategories: ["distribuidora", "transportadora", "logística", "atacado"],
      osm: ["man_made=works", "building=industrial", "landuse=industrial", "industrial=*"],
      google: ["factory", "manufacturer", "industrial"],
      cnaeTerms: ["fabricação", "indústria", "manufatura"],
    },
  },
  {
    match: ["panificadora", "industria alimenticia", "confeitaria industrial", "fabrica de alimentos"],
    profile: {
      label: "Indústria Alimentícia",
      synonyms: ["panificadora", "fábrica de alimentos", "indústria alimentícia", "confeitaria industrial", "processamento de alimentos", "laticínio", "frigorífico", "embutidos e frios"],
      relatedCategories: ["distribuidora alimentícia", "atacadista de alimentos", "fornecedor para restaurantes"],
      cnaes: ["1091-1/01", "1092-9/00", "1013-9/01"],
      osm: ["industrial=food", "shop=deli"],
    },
  },
  {
    match: ["agropecuaria", "fazenda", "pecuaria", "agricultura", "produtor rural"],
    profile: {
      label: "Agropecuária",
      synonyms: ["agropecuária", "produtor rural", "fazenda", "agricultura", "pecuária", "insumos agrícolas", "defensivos agrícolas", "irrigação", "sementes"],
      relatedCategories: ["cooperativa agrícola", "armazém de grãos", "assistência técnica rural"],
      cnaes: ["0111-3/01", "0151-2/01", "4612-1/00"],
      osm: ["landuse=farmyard", "shop=agrarian"],
    },
  },
  {
    match: ["clinica veterinaria", "petshop veterinario", "hospital animal"],
    profile: {
      label: "Clínica Veterinária",
      synonyms: ["clínica veterinária", "hospital veterinário", "médico veterinário", "medicina veterinária", "cirurgia animal", "dermatologia veterinária"],
      relatedCategories: ["pet shop", "distribuidora de produtos veterinários", "creche canina"],
      cnaes: ["7500-1/00"],
      osm: ["amenity=veterinary", "healthcare=veterinary"],
    },
  },
  {
    match: ["grafica", "impressao", "banner", "plotagem", "personalizados"],
    profile: {
      label: "Gráfica e Impressão",
      synonyms: ["gráfica", "impressão digital", "banner e plotagem", "personalização", "brindes corporativos", "cartão de visita", "impressão offset", "sinalização"],
      relatedCategories: ["agência de publicidade", "distribuidora de materiais gráficos"],
      cnaes: ["1813-0/01", "1821-1/00"],
      osm: ["shop=copyshop", "craft=print_shop"],
    },
  },
  {
    match: ["condominio", "administradora de condominio", "sindico profissional"],
    profile: {
      label: "Administração de Condomínios",
      synonyms: ["administradora de condomínios", "síndico profissional", "gestão condominial", "portaria e segurança condominial"],
      relatedCategories: ["empresa de limpeza", "manutenção predial", "segurança patrimonial"],
      cnaes: ["6822-6/00"],
      osm: ["office=company"],
    },
  },
  {
    match: ["limpeza", "servicos de limpeza", "terceirizacao", "dedetizacao", "desinsetizacao"],
    profile: {
      label: "Limpeza e Conservação",
      synonyms: ["empresa de limpeza", "serviços de limpeza", "terceirização de limpeza", "dedetização", "desinsetização", "limpeza de fachada", "higienização"],
      relatedCategories: ["distribuidora de produtos de limpeza", "equipamentos de higiene"],
      cnaes: ["8121-4/00", "8122-2/00"],
      osm: ["office=company"],
    },
  },
  {
    match: ["seguranca", "vigilancia", "monitoramento", "alarme", "cctv"],
    profile: {
      label: "Segurança e Vigilância",
      synonyms: ["empresa de segurança", "vigilância patrimonial", "monitoramento de alarme", "câmeras de segurança", "CCTV", "portaria virtual", "segurança eletrônica", "controle de acesso"],
      relatedCategories: ["instalação de câmeras", "automação residencial", "cercas elétricas"],
      cnaes: ["8011-1/01", "8012-9/00"],
      osm: ["office=company"],
    },
  },
  {
    match: ["clinica renal", "hemodialise", "clinica de infusao", "home care"],
    profile: {
      label: "Home Care e Clínicas Especializadas",
      synonyms: ["home care", "hemodiálise", "clínica de infusão", "cuidados domiciliares", "enfermagem domiciliar", "clínica especializada"],
      relatedCategories: ["distribuidora de materiais hospitalares", "equipamentos médicos"],
      cnaes: ["8650-0/06", "8630-5/02"],
      osm: ["healthcare=clinic", "healthcare=home_care"],
    },
  },
  {
    match: ["incorporadora", "construtora", "obra", "empreendimento imobiliario"],
    profile: {
      label: "Incorporadora e Construtora",
      synonyms: ["construtora", "incorporadora", "empreendimento imobiliário", "obras civis", "reforma e construção", "engenharia civil", "terraplanagem"],
      relatedCategories: ["material de construção", "topografia", "arquitetura"],
      cnaes: ["4110-7/00", "4120-4/00"],
      osm: ["office=construction_company", "office=company"],
    },
  },
];

/** Extrai termos nucleares relevantes de expressões longas sem substituir a consulta original. */
function extractNuclearTerms(term: string): string[] {
  const stop = new Set(["de", "da", "do", "das", "dos", "e", "em", "para", "com", "a", "o", "as", "os"]);
  const words = term
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stop.has(w));
  if (words.length <= 1) return [];

  const out: string[] = [];
  // Primeiro substantivo nuclear (ex: "laboratórios" -> "laboratório")
  const firstSingular = generateMorphologicalVariations(words[0]!)[1] || words[0]!;
  if (firstSingular.length >= 5) out.push(firstSingular);
  if (words.length >= 2) {
    out.push(`${words[words.length - 2]} ${words[words.length - 1]}`);
  }
  return Array.from(new Set(out));
}

/** Gera variações semânticas e seletores OSM para um nicho digitado pelo usuário. */
export function expandNiche(term: string): NicheProfile {
  const t = strip(term);
  const morph = generateMorphologicalVariations(term);
  const nuclear = extractNuclearTerms(term);

  for (const n of NICHES) {
    if (n.match.some((m) => t.includes(strip(m)) || strip(m).includes(t)) && t.length >= 3) {
      const syn = Array.from(new Set([term.trim(), ...nuclear, ...n.profile.synonyms, ...morph]));
      return {
        ...n.profile,
        synonyms: syn,
        relatedCategories: n.profile.relatedCategories,
        cnaes: n.profile.cnaes,
      };
    }
  }

  // Se o termo não estiver na lista fixa, deduz categorias OSM comuns e CNAEs aproximados
  const derivedOsm: string[] = [];
  const derivedRelated: string[] = [];
  const derivedCnaes: string[] = [];

  if (/clinica|saude|medico|odonto|psico/i.test(t)) {
    derivedOsm.push("amenity=clinic", "healthcare=clinic");
    derivedRelated.push("distribuidora de materiais médicos", "laboratório de análises");
    derivedCnaes.push("8630-5/01");
  }
  if (/loja|comercio|venda/i.test(t)) {
    derivedOsm.push("shop=yes");
    derivedRelated.push("distribuidora atacadista", "representação comercial");
    derivedCnaes.push("4712-1/00");
  }
  if (/escritorio|consultoria|empresa/i.test(t)) {
    derivedOsm.push("office=company");
    derivedRelated.push("assessoria empresarial", "serviços administrativos");
    derivedCnaes.push("7020-4/00");
  }
  if (/restaurante|bar|comida|lanche/i.test(t)) {
    derivedOsm.push("amenity=restaurant");
    derivedRelated.push("distribuidora de alimentos", "bebidas atacado");
    derivedCnaes.push("5611-2/01");
  }

  return {
    label: term.trim(),
    synonyms: Array.from(new Set([term.trim(), ...nuclear, ...morph])),
    relatedCategories: derivedRelated,
    cnaes: derivedCnaes,
    osm: derivedOsm,
  };
}

export function expandNiches(terms: string[]): NicheProfile {
  const syn = new Set<string>(), osm = new Set<string>(), rel = new Set<string>(), cnaes = new Set<string>(), labels: string[] = [];
  for (const t of terms.filter((x) => x.trim())) {
    const p = boostNicheProfile(expandNiche(t), [t]);
    labels.push(p.label);
    p.synonyms.forEach((s) => syn.add(s));
    p.osm.forEach((s) => osm.add(s));
    p.relatedCategories?.forEach((r) => rel.add(r));
    p.cnaes?.forEach((c) => cnaes.add(c));
  }
  return {
    label: labels.join(", "),
    synonyms: [...syn],
    osm: [...osm],
    relatedCategories: [...rel],
    cnaes: [...cnaes],
  };
}
