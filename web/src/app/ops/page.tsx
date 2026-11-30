'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { StateChip } from '@/components/StateChip';

export default function OpsConsolePage() {
  const qc = useQueryClient();

  const alertsQuery = useQuery({
    queryKey: ['ops-alerts'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; entity_type: string; score: string; flags: string[]; advisory: string; status: string }> }>('/ops/risk-alerts'),
  });

  const reconQuery = useQuery({
    queryKey: ['ops-recon'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; provider: string; expected_amount: string; settled_amount: string; status: string }> }>('/ops/reconciliation'),
  });

  const auditQuery = useQuery({
    queryKey: ['ops-audit'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; actor_role: string; action: string; resource_type: string; created_at: string }> }>('/ops/audit?limit=15'),
  });

  const updateAlert = async (id: string, status: 'REVIEWED' | 'DISMISSED') => {
    await apiFetch(`/ops/risk-alerts/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    qc.invalidateQueries({ queryKey: ['ops-alerts'] });
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Operations & Risk Console</h1>

      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Risk Alerts (Decision Support, Not Proof of Fraud)</h2>
        {alertsQuery.data?.items.length === 0 && <p className="text-sm text-slate-500">No risk alerts.</p>}
        <div className="space-y-2">
          {alertsQuery.data?.items.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-100 p-3 text-sm">
              <div>
                <span className="font-semibold">Score {a.score}</span> — {a.entity_type} | Flags: {JSON.stringify(a.flags)}
                <p className="text-xs text-slate-500">{a.advisory}</p>
              </div>
              <div className="flex items-center gap-2">
                <StateChip state={a.status} />
                {a.status === 'OPEN' && (
                  <>
                    <button type="button" onClick={() => updateAlert(a.id, 'REVIEWED')} className="rounded bg-slate-900 px-2 py-1 text-xs text-white">Review</button>
                    <button type="button" onClick={() => updateAlert(a.id, 'DISMISSED')} className="rounded border border-slate-300 px-2 py-1 text-xs">Dismiss</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Reconciliation & Settlements</h2>
        {reconQuery.data?.items.length === 0 && <p className="text-sm text-slate-500">No settlement records yet.</p>}
        <table className="w-full text-left text-sm">
          <thead className="border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="py-2">Provider</th>
              <th className="py-2">Expected</th>
              <th className="py-2">Settled</th>
              <th className="py-2">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {reconQuery.data?.items.map((s) => (
              <tr key={s.id}>
                <td className="py-2">{s.provider}</td>
                <td className="py-2 font-mono">{s.expected_amount}</td>
                <td className="py-2 font-mono">{s.settled_amount}</td>
                <td className="py-2"><StateChip state={s.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Audit Trail (Append-Only)</h2>
        <ul className="divide-y divide-slate-100 text-xs">
          {auditQuery.data?.items.map((a) => (
            <li key={a.id} className="flex justify-between py-2">
              <span><strong>{a.action}</strong> ({a.resource_type}) by {a.actor_role || 'system'}</span>
              <span className="text-slate-400">{new Date(a.created_at).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
