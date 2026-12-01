/**
 * Academia de Vendas — simulador de cenários com IA.
 *
 * Fonte: etapa 4 da implementação "Alliar AI Intelligence".
 * O simulador reutiliza o núcleo multi-provedor (src/lib/ai) com o task
 * "sales_sim" e o task "sales_eval" do aiAssist.
 */

export type SalesScenarioId =
  | "indeciso"
  | "exigente"
  | "desconfiado"
  | "preco"
  | "apressado"
  | "ja_fornecedor"
  | "objeicoes"
  | "dificil";

export type SalesDifficulty = "facil" | "medio" | "dificil";

export interface SalesScenario {
  id: SalesScenarioId;
  name: string;
  description: string;
  difficulty: SalesDifficulty;
  persona: string;
}

export const SALES_SCENARIOS: SalesScenario[] = [
  {
    id: "indeciso",
    name: "Cliente Indeciso",
    difficulty: "facil",
    description: "Hesita, pede mais detalhes, compara com a concorrência e precisa de garantias antes de decidir.",
    persona: "Você é um cliente B2B indeciso: ainda não decidiu comprar, questiona valor x custo, pede segunda via do orçamento e prova sociais.",
  },
  {
    id: "exigente",
    name: "Cliente Exigente",
    difficulty: "dificil",
    description: "Cobra SLA, condições imediatas, descontos e garantias concretas antes de fechar.",
    persona: "Você é um cliente altamente exigente: cobra SLA, condições comerciais imediatas, descontos e garantias concretas antes de fechar.",
  },
  {
    id: "desconfiado",
    name: "Cliente Desconfiado",
    difficulty: "medio",
    description: "Já teve experiências ruins e questiona implementação, suporte e segurança dos dados.",
    persona: "Você é um cliente cético: já teve experiências ruins, questiona a implementação, o suporte e a segurança dos dados.",
  },
  {
    id: "preco",
    name: "Cliente Sensível a Preço",
    difficulty: "facil",
    description: "Foca em custo, parcelamento, ROI e compara preços com a concorrência.",
    persona: "Você é um cliente sensível ao orçamento: foca em custo, parcelamento, ROI e compara preços com a concorrência.",
  },
  {
    id: "apressado",
    name: "Cliente Apressado",
    difficulty: "facil",
    description: "Quer respostas rápidas, objetividade e vai direto ao ponto.",
    persona: "Você é um cliente apressado: quer respostas rápidas, objetividade e vai direto ao ponto durante a conversa.",
  },
  {
    id: "ja_fornecedor",
    name: "Cliente Que Já Tem Fornecedor",
    difficulty: "dificil",
    persona: "Você é um cliente que já usa um concorrente: compara funcionalidades, tem exigências de migração e resistência à troca.",
    description: "Compara funcionalidades, tem exigências de migração e resiste à troca de fornecedor.",
  },
  {
    id: "objeicoes",
    name: "Objeções Complexas",
    difficulty: "medio",
    description: "Traz objeções inter-relacionadas: timing, budget, autoridade interna e processo de compra.",
    persona: "Você traz objeções complexas e inter-relacionadas: timing, budget, autoridade interna, processo de compra.",
  },
  {
    id: "dificil",
    name: "Cliente Difícil de Convencer",
    difficulty: "dificil",
    description: "Resistência persistente, provoca com perguntas, pressiona e só cede muito pouco.",
    persona: "Você é um cliente hostil/dificílimo: resistência persistente, provoca com perguntas, pressiona e só abre mão de pouco.",
  },
];

export const SALES_SIM_TASKS = {
  sim: "sales_sim",
  eval: "sales_eval",
} as const;
