import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Zap, CreditCard, Check, AlertCircle, DollarSign, Layers, Mail, Wifi, BarChart2 } from "lucide-react";
import { toast } from "sonner";
import { seo } from "@/lib/seo";

/**
 * Planos e Precoss do Alliar CRM
 */

interface PlanFeature {
  label: string;
  included: boolean;
  paidNote?: string;
}

interface Plan {
  id: string;
  name: string;
  price: string;
  period: string;
  description: string;
  popular: boolean;
  features: PlanFeature[];
  cta: string;
}

const PLANS: Plan[] = [
  {
    id: "gratuito",
    name: "Gratuito",
    price: "R$ 0",
    period: "/mes",
    description: "Para comecar a capturar e gerenciar seus leads.",
    popular: false,
    cta: "Comecar gratis",
    features: [
      { label: "Criador de Landing Pages", included: true },
      { label: "Modelos de Landing Pages", included: true },
      { label: "Campos personalizados (formularios)", included: true },
      { label: "Botao de WhatsApp", included: true },
      { label: "Pop-ups de captura", included: true },
      { label: "Criador de Formularios", included: true },
      { label: "Formularios inteligentes (campos condicionais)", included: false, paidNote: "Plano pago" },
      { label: "Teste A/B de Landing Pages", included: false, paidNote: "Plano pago" },
      { label: "Multiplos Dominios de Landing Pages", included: false, paidNote: "Plano pago" },
      { label: "Web Push (1.000 creditos/mes)", included: true },
      { label: "Email Marketing (disparos)", included: true },
      { label: "Criador de campanhas de email", included: true },
      { label: "Modelos de email", included: true },
      { label: "Historico de engajamento", included: true },
      { label: "Envio inteligente (horario ideal)", included: false, paidNote: "Plano pago" },
      { label: "Teste A/B de Email", included: false, paidNote: "Plano pago" },
      { label: "Automacao de Marketing inicial", included: true },
      { label: "Integracoes (API)", included: true },
      { label: "Mensagem de SMS", included: true },
      { label: "Automacao de Marketing avançada", included: false, paidNote: "Plano pago" },
      { label: "Teste A/B na Automacao", included: false, paidNote: "Plano pago" },
    ],
  },
  {
    id: "intermediario",
    name: "Intermediario",
    price: "R$ 99",
    period: "/mes",
    description: "Para quem precisa de automacao e mais recursos de conversao.",
    popular: false,
    cta: "Assinar Intermediario",
    features: [
      { label: "Criador de Landing Pages", included: true },
      { label: "Modelos de Landing Pages", included: true },
      { label: "Campos personalizados (formularios)", included: true },
      { label: "Botao de WhatsApp", included: true },
      { label: "Pop-ups de captura", included: true },
      { label: "Criador de Formularios", included: true },
      { label: "Formularios inteligentes (campos condicionais)", included: true },
      { label: "Teste A/B de Landing Pages", included: true },
      { label: "Multiplos Dominios de Landing Pages", included: false, paidNote: "Plano avancado" },
      { label: "Web Push (4.000 creditos/mes)", included: true },
      { label: "Email Marketing (7x limite de contatos)", included: true },
      { label: "Criador de campanhas de email", included: true },
      { label: "Modelos de email", included: true },
      { label: "Historico de engajamento", included: true },
      { label: "Envio inteligente (horario ideal)", included: false, paidNote: "Plano avancado" },
      { label: "Teste A/B de Email", included: true },
      { label: "Automacao de Marketing inicial", included: true },
      { label: "Integracoes (API)", included: true },
      { label: "Mensagem de SMS", included: true },
      { label: "Automacao de Marketing avançada", included: false, paidNote: "Plano avancado" },
      { label: "Teste A/B na Automacao", included: false, paidNote: "Plano avancado" },
    ],
  },
  {
    id: "avancado",
    name: "Avancado",
    price: "R$ 199",
    period: "/mes",
    description: "Recursos completos para escala de conversao.",
    popular: true,
    cta: "Assinar Avancado",
    features: [
      { label: "Criador de Landing Pages", included: true },
      { label: "Modelos de Landing Pages", included: true },
      { label: "Campos personalizados (formularios)", included: true },
      { label: "Botao de WhatsApp", included: true },
      { label: "Pop-ups de captura", included: true },
      { label: "Criador de Formularios", included: true },
      { label: "Formularios inteligentes (campos condicionais)", included: true },
      { label: "Teste A/B de Landing Pages", included: true },
      { label: "Multiplos Dominios de Landing Pages", included: true },
      { label: "Web Push (ilimitado)", included: true },
      { label: "Email Marketing (12x limite de contatos)", included: true },
      { label: "Criador de campanhas de email", included: true },
      { label: "Modelos de email", included: true },
      { label: "Historico de engajamento", included: true },
      { label: "Envio inteligente (horario ideal)", included: true },
      { label: "Teste A/B de Email", included: true },
      { label: "Automacao de Marketing inicial", included: true },
      { label: "Integracoes (API)", included: true },
      { label: "Mensagem de SMS", included: true },
      { label: "Automacao de Marketing avançada", included: true },
      { label: "Teste A/B na Automacao", included: true },
    ],
  },
];

function PlanosPage() {
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);

  const choosePlan = (id: string) => {
    setSelectedPlan(id);
    const plan = PLANS.find((p) => p.id === id);
    toast.success(`Plano "${plan?.name}" selecionado. Em producao, aqui abriria o checkout de pagamento.`);
  };

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Planos e Precoss"
        sub="Escolha o plano que melhor se adapta ao seu negocio. Alguns recursos avançados sao pagos."
      >
        <Button variant="outline" size="sm">
          <DollarSign className="mr-1" /> Ver faturamento
        </Button>
      </PageHeader>

      <div className="max-w-5xl mx-auto p-6 space-y-8">
        <div className="bg-card p-4 rounded-xl border border-border">
          <h3 className="font-bold mb-3">O que muda entre os planos?</h3>
          <p className="text-[11px] text-muted-foreground mb-3">
            O plano <strong>Gratuito</strong> ja inclui captura de leads, landing pages, pop-ups,
            email marketing e web push com creditos. Recursos avançados (A/B, multiplos dominios,
            automacao avançada, envio inteligente) exigem upgrade.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {PLANS.map((plan) => {
            const isSelected = selectedPlan === plan.id;
            return (
              <div
                key={plan.id}
                className={`relative flex flex-col rounded-2xl border p-6 transition-all ${
                  plan.popular
                    ? "ring-2 ring-primary bg-primary/5"
                    : isSelected
                    ? "ring-2 ring-primary border-primary"
                    : "border-border hover:border-primary/50"
                }`}
              >
                {plan.popular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground text-[10px] font-bold px-2 py-0.5 rounded-full">
                    Mais escolhido
                  </div>
                )}
                <div className="mb-4">
                  <h3 className="text-lg font-bold">{plan.name}</h3>
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl font-bold">{plan.price}</span>
                    <span className="text-muted-foreground text-sm">{plan.period}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1">{plan.description}</p>
                </div>

                <ul className="space-y-2 mb-6 flex-1">
                  {plan.features.map((f) => (
                    <li key={f.label} className="flex items-start gap-2 text-[11px]">
                      {f.included ? (
                        <Check className="size-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <span className="size-3.5 text-muted-foreground shrink-0 mt-0.5">—</span>
                      )}
                      <span className={f.included ? "text-foreground" : "text-muted-foreground line-through"}>
                        {f.label}
                      </span>
                      {f.paidNote && !f.included && (
                        <span className="ml-1 text-[10px] text-amber-600 italic">({f.paidNote})</span>
                      )}
                    </li>
                  ))}
                </ul>

                <Button
                  onClick={() => choosePlan(plan.id)}
                  variant={plan.popular ? "default" : "outline"}
                  className="w-full"
                >
                  {plan.cta}
                </Button>
              </div>
            );
          })}
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <AlertCircle className="mr-2 size-4 text-amber-600" />
          <span className="text-[11px] text-amber-800">
            Alguns recursos acima sao <strong>pagos</strong> (exigem assinatura ou creditos adicionais).
            Antes de ativar um recurso pago, o sistema avisa o usuario sobre o custo.
          </span>
        </div>
      </div>
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/planos")({
  head: () => seo("Planos", "Planos e preços do Alliar CRM."),
  component: PlanosPage,
});
