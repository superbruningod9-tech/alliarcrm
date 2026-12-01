/** Decisão de acesso à IA — executada no servidor, nunca no navegador. */
export interface AccessInput {
  isPaid: boolean;
  paidAuthorized: boolean;
  allowPaid: boolean;
  monthlyTokenLimit: number;
  usedThisMonth: number;
  hasTenant: boolean;
  persistenceReady: boolean;
}

export interface AccessDecision {
  allowed: boolean;
  reason: string | null;
}

export function evaluateAiAccess(input: AccessInput): AccessDecision {
  if (input.isPaid) {
    if (!input.hasTenant) return { allowed: false, reason: "Provedor pago exige uma organização autenticada." };
    if (!input.persistenceReady) return { allowed: false, reason: "Contabilização indisponível: uso pago bloqueado." };
    if (!input.allowPaid) return { allowed: false, reason: "Uso de provedores pagos está desabilitado para esta organização." };
    if (!input.paidAuthorized) return { allowed: false, reason: "Autorização de uso pago não concedida." };
  }
  if (input.monthlyTokenLimit > 0 && input.persistenceReady && input.usedThisMonth >= input.monthlyTokenLimit) {
    return {
      allowed: false,
      reason: `Limite mensal de ${input.monthlyTokenLimit} tokens atingido (${input.usedThisMonth} já utilizados neste mês).`,
    };
  }
  return { allowed: true, reason: null };
}
