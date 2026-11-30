'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { StateChip } from '@/components/StateChip';

export default function OpsConsolePage() {
  const qc = useQueryClient();
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const alertsQuery = useQuery({
    queryKey: ['ops-alerts'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; entity_type: string; entity_id: string; score: string; flags: string[]; advisory: string; status: string }> }>(
        '/ops/risk-alerts'
      ),
  });

  const transfersQuery = useQuery({
    queryKey: ['ops-transfers'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; amount: string; currency: string; state: string; created_at: string }> }>('/transfers?limit=15'),
  });

  const disputesQuery = useQuery({
    queryKey: ['ops-disputes'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; transfer_id: string; transfer_amount: string; reason: string; status: string }> }>('/disputes?limit=15'),
  });

  const reconQuery = useQuery({
    queryKey: ['ops-recon'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; provider: string; expected_amount: string; settled_amount: string; status: string }> }>('/ops/reconciliation'),
  });

  const auditQuery = useQuery({
    queryKey: ['ops-audit'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; actor_role: string; action: string; resource_type: string; created_at: string }> }>('/ops/audit?limit=15'),
  });

  const updateAlert = async (id: string, status: 'REVIEWED' | 'DISMISSED') => {
    setActionErr(null);
    try {
      await apiFetch(`/ops/risk-alerts/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setActionMsg(`Alert marked ${status}`);
      qc.invalidateQueries({ queryKey: ['ops-alerts'] });
      qc.invalidateQueries({ queryKey: ['ops-audit'] });
    } catch (err) {
      setActionErr((err as Error).message);
    }
  };

  const reverseTransfer = async (id: string) => {
    setActionErr(null);
    try {
      await apiFetch(`/transfers/${id}/reverse`, { method: 'POST', body: JSON.stringify({ reason: 'Reversed via Ops Console' }) });
      setActionMsg(`Transfer ${id.slice(0, 8)}... reversed`);
      qc.invalidateQueries({ queryKey: ['ops-transfers'] });
      qc.invalidateQueries({ queryKey: ['ops-audit'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['transfers'] });
    } catch (err) {
      setActionErr((err as Error).message);
    }
  };

  const resolveDispute = async (id: string, status: 'RESOLVED_REFUND' | 'RESOLVED_REJECTED') => {
    setActionErr(null);
    try {
      await apiFetch(`/disputes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolutionNote: `Resolved as ${status} via Ops Console` }),
      });
      setActionMsg(`Dispute ${id.slice(0, 8)}... updated to ${status}`);
      qc.invalidateQueries({ queryKey: ['ops-disputes'] });
      qc.invalidateQueries({ queryKey: ['ops-transfers'] });
      qc.invalidateQueries({ queryKey: ['ops-audit'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['transfers'] });
    } catch (err) {
      setActionErr((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Operations &amp; Risk Console</h1>
      {actionMsg && <div role="status" className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{actionMsg}</div>}
      {actionErr && <div role="alert" className="rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{actionErr}</div>}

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
        <h2 className="mb-3 text-lg font-bold">Recent Transfers &amp; Reversals</h2>
        <table className="w-full text-left text-sm">
          <thead className="border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="py-2">Transfer ID</th>
              <th className="py-2">Amount</th>
              <th className="py-2">State</th>
              <th className="py-2">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {transfersQuery.data?.items.map((t) => (
              <tr key={t.id}>
                <td className="py-2 font-mono text-xs">{t.id.slice(0, 8)}...</td>
                <td className="py-2 font-semibold">{t.amount} {t.currency}</td>
                <td className="py-2"><StateChip state={t.state} /></td>
                <td className="py-2">
                  {t.state === 'POSTED' && (
                    <button type="button" onClick={() => reverseTransfer(t.id)} className="rounded bg-rose-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-800">
                      Reverse
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Disputes Queue</h2>
        {disputesQuery.data?.items.length === 0 && <p className="text-sm text-slate-500">No disputes.</p>}
        <div className="space-y-2">
          {disputesQuery.data?.items.map((d) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-100 p-3 text-sm">
              <div>
                <span className="font-mono text-xs">{d.transfer_id.slice(0, 8)}...</span> (${d.transfer_amount}) — {d.reason}
              </div>
              <div className="flex items-center gap-2">
                <StateChip state={d.status} />
                {(d.status === 'OPEN' || d.status === 'UNDER_REVIEW') && (
                  <>
                    <button type="button" onClick={() => resolveDispute(d.id, 'RESOLVED_REFUND')} className="rounded bg-emerald-700 px-2 py-1 text-xs text-white">Refund</button>
                    <button type="button" onClick={() => resolveDispute(d.id, 'RESOLVED_REJECTED')} className="rounded border border-slate-300 px-2 py-1 text-xs">Reject</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Reconciliation &amp; Settlements</h2>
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
