import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { toast } from 'sonner';
import { useApp } from '@/lib/store';
import { useAuth } from '@/lib/auth';
import { getB2BStatus, saveB2BConnection, removeB2BConnection } from '@/lib/b2b.functions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function B2BSettings() {
  const { tenantId, isAdmin } = useApp();
  const { user } = useAuth();
  const query = useQueryClient();
  const [key, setKey] = useState('');
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = useQuery({
    queryKey: ['b2b-connection', user?.id, tenantId],
    enabled: !!tenantId && isAdmin,
    queryFn: () => getB2BStatus({ data: { tenantId: tenantId ?? '' } }),
  });
  if (!isAdmin || !tenantId) return null;

  const scope = shared ? 'organization' : 'individual';
  const individualConnected = status.data?.some((c) => c.provider === 'apollo' && c.scope !== 'organization');
  const organizationConnected = status.data?.some((c) => c.provider === 'apollo' && c.scope === 'organization');
  const connected = shared ? organizationConnected : individualConnected;

  async function change(remove = false) {
    if (!tenantId) return;
    setBusy(true);
    try {
      if (remove) await removeB2BConnection({ data: { tenantId, scope } });
      else await saveB2BConnection({ data: { tenantId, apiKey: key, scope } });
      setKey('');
      await query.invalidateQueries({ queryKey: ['b2b-connection'] });
      toast.success(
        remove
          ? shared
            ? 'A credencial da empresa foi removida.'
            : 'Sua conta Apollo foi desconectada.'
          : shared
            ? 'Credencial compartilhada da empresa conectada.'
            : 'Sua conta Apollo foi conectada.'
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Conexão falhou');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 border-t pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Sua conta B2B</h2>
        <Button asChild variant="outline">
          <Link to="/admin/dashboard">Painel B2B</Link>
        </Button>
      </div>
      <p className="text-sm">
        Apollo · {individualConnected ? 'Sua conta conectada nesta empresa' : 'Sua conta não conectada'}
        {organizationConnected ? ' · Credencial da empresa conectada' : ''}
      </p>
      <p className="text-sm text-muted-foreground">
        As consultas usam os créditos da conta escolhida. Seu plano precisa permitir acesso à API.
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={shared}
          onChange={(e) => setShared(e.target.checked)}
          disabled={busy}
        />
        <span>
          Usar esta chave para toda a empresa
          <span className="block text-xs text-muted-foreground">
            A credencial da empresa é usada por todos os administradores quando o membro não tiver uma conta própria conectada.
          </span>
        </span>
      </label>
      <form
        className="flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void change();
        }}
      >
        <Input
          type="password"
          aria-label={shared ? 'Chave API Apollo da empresa' : 'Sua chave API Apollo'}
          placeholder={shared ? 'Chave API Apollo da empresa' : 'Sua chave API Apollo'}
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          minLength={8}
          maxLength={512}
          required
          className="max-w-sm"
        />
        <Button disabled={busy}>
          {busy ? 'Aguarde…' : connected ? 'Substituir chave' : shared ? 'Conectar empresa' : 'Conectar Apollo'}
        </Button>
        {connected && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void change(true)}>
            Desconectar
          </Button>
        )}
      </form>
      {status.error && (
        <p role="alert" className="text-destructive">
          Não foi possível consultar sua conexão.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Chave protegida (AES-256-GCM), exclusiva para você nesta empresa. CSV disponível sem conexão.
      </p>
    </section>
  );
}
