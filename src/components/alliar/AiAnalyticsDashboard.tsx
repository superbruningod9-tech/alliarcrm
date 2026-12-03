/**
 * ETAPA 8: Dashboard UI React - Visual Analytics for Alliar CRM
 * 
 * Componente que visualiza os dados coletados pelas stages 1-7:
 * - Performance CSS (stage 1)
 * - System prompts + tools B2B (stage 2)
 * - Analytics tracking (stage 3)
 * - Persistência Supabase (stage 4)
 * - Smart cost optimization (stage 5)
 * - Dashboard views SQL (stage 6)
 * - Relatórios automatizados (stage 7)
 */

import { useEffect, useState } from "react";
import { useSupabase } from "@supabase/supabase-react-js";
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, PieChart, Pie, Label, ResponsiveContainer } from "recharts";
import { Button, Card, CardHeader, CardTitle, CardContent, Spinner } from "@/components/ui";

/**
 * Interface for task usage data from vw_ai_usage_by_task
 */
interface TaskUsage {
  task: string;
  total_requests: number;
  success_rate_pct: number;
  total_tokens: number;
  avg_execution_time_ms: number;
}

/**
 * Interface for tool usage data from vw_ai_tool_usage_summary
 */
interface ToolUsage {
  tool_name: string;
  total_uses: number;
  success_rate_pct: number;
  avg_execution_time_ms: number;
  used_by_tasks: string;
}

/**
 * Interface for task success ranking from vw_task_success_ranking
 */
interface TaskSuccessRanking {
  task: string;
  success_rate_pct: number;
  total_requests: number;
  performance_tier: "🟢 Excellent" | "🟡 Good" | "🟠 Fair" | "🔴 Needs Improvement";
}

/**
 * Interface for monthly cost estimate from vw_monthly_cost_estimate
 */
interface MonthlyCost {
  month: string;
  total_requests: number;
  total_tokens: number;
  estimated_cost_usd: number | null;
  error_count: number;
}

/**
 * Interface for system health from vw_ai_system_health
 */
interface SystemHealth {
  total_7d: number;
  success_7d: number;
  error_7d: number;
  total_tokens_7d: number;
  avg_response_time_7d: number;
}

/**
 * ETAPA 8: Dashboard de Analytics de IA
 * 
 * Painel visual que consolida todas as métricas coletadas nas stages anteriores.
 * Consome as 5 views SQL do Supabase e apresenta insights visuais.
 */
export const AiAnalyticsDashboard: React.FC = () => {
  const { data: supabase } = useSupabase();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // State for each section
  const [taskData, setTaskData] = useState<TaskUsage[]>([]);
  const [toolData, setToolData] = useState<ToolUsage[]>([]);
  const [rankingData, setRankingData] = useState<TaskSuccessRanking[]>([]);
  const [costData, setCostData] = useState<MonthlyCost[]>([]);
  const [healthData, setHealthData] = useState<SystemHealth | null>(null);

  useEffect(() => {
    if (!supabase) {
      setError("Supabase client not available");
      setLoading(false);
      return;
    }

    // Buscar todos os dados das views em paralelo
    const loadData = async () => {
      try {
        // 1. Uso por task
        const { data: taskResp, error: taskError } = await supabase
          .from("vw_ai_usage_by_task")
          .select("*")
          .order("total_requests", { ascending: false });

        if (taskError) throw taskError;
        setTaskData(taskResp as TaskUsage[]);

        // 2. Uso de tools B2B
        const { data: toolResp, error: toolError } = await supabase
          .from("vw_ai_tool_usage_summary")
          .select("*")
          .order("total_uses", { ascending: false });

        if (toolError) throw toolError;
        setToolData(toolResp as ToolUsage[]);

        // 3. Ranking de success por task
        const { data: rankingResp, error: rankingError } = await supabase
          .from("vw_task_success_ranking")
          .select("*")
          .order("success_rate_pct", { ascending: false });

        if (rankingError) throw rankingError;
        setRankingData(rankingResp as TaskSuccessRanking[]);

        // 4. Custo mensal estimado (últimos 3 meses)
        const { data: costResp, error: costError } = await supabase
          .from("vw_monthly_cost_estimate")
          .select("*")
          .order("month", { ascending: false })
          .limit(3);

        if (costError) throw costError;
        setCostData(costResp as MonthlyCost[]);

        // 5. Health do sistema (últimos 7 dias)
        const { data: healthResp, error: healthError } = await supabase
          .from("vw_ai_system_health")
          .select("*")
          .single();

        if (healthError) throw healthError;
        setHealthData(healthResp as SystemHealth);

        setLoading(false);
      } catch (err: any) {
        console.error("Erro ao carregar dados do dashboard IA:", err);
        setError(err.message);
        setLoading(false);
      }
    };

    loadData();
  }, [supabase]);

  // Se ainda carregando, mostrar spinner
  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>📊 Painel de Analytics IA</CardTitle>
        </CardHeader>
        <CardContent>
          <Spinner size="lg" className="mx-auto" />
          <p className="text-center mt-4">Carregando dados de analytics...</p>
        </CardContent>
      </Card>
    );
  }

  // Se houve erro
  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>❌ Erro ao carregar dashboard</CardTitle>
        </Header>
        <CardContent>
          <p>Erro: {error}</p>
          <p>Tente recarregar a página ou contate o suporte.</p>
        </CardContent>
      </Card>
    );
  }

  // Calcular totais para insights
  const totalRequests7d = healthData?.total_7d ?? 0;
  const successRate7d = totalRequests7d > 0 ? Math.round((healthData?.success_7d ?? 0) / totalRequests7d * 100) : 0;
  const totalTokens7d = healthData?.total_tokens_7d ?? 0;
  const avgResponseTime7d = healthData?.avg_response_time_7d ?? 0;

  // Total de requests por task
  const totalRequestsByTask = taskData.reduce(
    (acc, task) => acc + task.total_requests, 0
  );

  // Custo total estimado
  const totalEstimatedCost = costData
    .filter((c) => c.estimated_cost_usd !== null)
    .reduce((sum, c) => sum + (c.estimated_cost_usd ?? 0), 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>📊 Painel de Analytics IA</CardTitle>
        <CardDescription>
          Métricas de uso da IA - Últimos 7 dias ({totalRequests7d} requests)
        </CardDescription>
      </CardHeader>

      <CardContent>
        {/* Resumo Superior */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {/* Health Card */}
          <div>
            <h4 className="text-sm font-medium text-muted-foreground mb-2">
              🏥 Health do Sistema
            </h4>
            <div className="space-y-1">
              <p className="text-2xl font-bold {successRate7d >= 80 ? "text-green-600" : successRate7d >= 60 ? "text-yellow-600" : "text-red-600"}">
                {successRate7d}%
              </p>
              <p className="text-xs text-muted-foreground">
                Taxa de sucesso (7 dias)
              </p>
              <p className="text-xs text-muted-foreground">
                {healthData?.error_7d ?? 0} errors | {totalTokens7d} tokens
              </p>
            </div>
          </div>

          {/* Custo Card */}
          <div>
            <h4 className="text-sm font-medium text-muted-foreground mb-2">
              💰 Custo Estimado
            </h4>
            <div className="space-y-1">
              <p className="text-2xl font-bold text-blue-600">
                R$ {totalEstimatedCost.toFixed(2)}
              </p>
              <p className="text-xs text-muted-foreground">
                Últimos 3 meses
              </p>
            </div>
          </div>

          {/* Tasks Card */}
          <div>
            <h4 className="text-sm font-medium text-muted-foreground mb-2">
              📋 Total de Requests
            </h4>
            <div className="space-y-1">
              <p className="text-2xl font-bold text-purple-600">
                {totalRequestsByTask}
              </p>
              <p className="text-xs text-muted-foreground">
                Todas as tasks
              </p>
            </div>
          </div>

          {/* Tempo Médio Card */}
          <div>
            <h4 className="text-sm font-medium text-muted-foreground mb-2">
              ⚡ Tempo Médio
            </h4>
            <div className="space-y-1">
              <p className="text-2xl font-bold text-orange-600">
                {avgResponseTime7d}ms
              </p>
              <p className="text-xs text-muted-foreground">
                Resposta média
              </p>
            </div>
          </div>
        </div>

        {/* Linha 1: Task Usage + Tools Usage */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          {/* Tasks Usage Chart */}
          <div>
            <h4 className="text-lg font-semibold mb-4">Uso por Task</h4>
            {taskData.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={taskData}>
                  <XAxis dataKey="task" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="total_requests" name="Requests" fill="#8884d8" />
                  <Bar dataKey="success_rate_pct" name="Success %" fill="#82ca9d" />
                  <Bar dataKey="avg_execution_time_ms" name="Avg Time (ms)" fill="#ffc658" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-muted-foreground">Nenhum dado disponível</p>
            )}
          </div>

          {/* Tools Usage Chart */}
          <div>
            <h4 className="text-lg font-semibold mb-4">Tools B2B Mais Usadas</h4>
            {toolData.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <PieChart data={toolData}>
                  <Pie dataKey="total_uses" name="Uses" label={<Label position="outside" />} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-muted-foreground">Nenhum dado disponível</p>
            )}
          </div>
        </div>

        {/* Linha 2: Ranking Success + Custo Mensal */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          {/* Task Success Ranking */}
          <div>
            <h4 className="text-lg font-semibold mb-4">Ranking de Success por Task</h4>
            {rankingData.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={rankingData}>
                  <XAxis dataKey="task" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar
                    dataKey="success_rate_pct"
                    name="Success Rate%"
                    fill="#8884d8"
                  />
                  <Bar
                    dataKey="total_requests"
                    name="Requests"
                    fill="#82ca9d"
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-muted-foreground">Nenhum dado disponível</p>
            )}
          </div>

          {/* Monthly Cost Estimate */}
          <div>
            <h4 className="text-lg font-semibold mb-4">Custo Mensal Estimado</h4>
            {costData.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={costData}>
                  <XAxis dataKey="month" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="total_requests" name="Requests" fill="#8884d8" />
                  <Bar
                    dataKey="estimated_cost_usd"
                    name="Custo (R$)"
                    fill="#82ca9d"
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-muted-foreground">Nenhum dado disponível</p>
            )}
          </div>
        </div>

        {/* Insights Finals */}
        <div className="mt-6 p-4 bg-blue-50 rounded border border-blue-200">
          <h4 className="font-medium mb-3">💡 Insights Rápidos</h4>
          <ul className "space-y-2 text-sm">
            <li>
              <strong>Taxa de sucesso geral:</strong> {successRate7d}% nos últimos 7 dias
            </li>
            <li>
              <strong>Task mais usada:</strong> {taskData[0]?.task || 'N/A'} ({taskData[0]?.total_requests ?? 0} requests)
            </li>
            <li>
              <strong>Tool mais usada:</strong> {toolData[0]?.tool_name || 'N/A'} ({toolData[0]?.total_uses ?? 0} uses)
            </li>
            <li>
              <strong>Custo total (3 meses):</strong> R$ {totalEstimatedCost.toFixed(2)}
            </li>
          </ul>
        </div>
      </CardContent>
    </Card>
  );
};