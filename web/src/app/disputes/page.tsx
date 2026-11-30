'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { StateChip } from '@/components/StateChip';

interface Dispute {
  id: string;
  transfer_id: string;
  transfer_amount: string;
  reason: string;
  status: string;
  resolution_note?: string;
}

export default function DisputesPage() {
  const qc = useQueryClient();
  const [transferId, setTransferId] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const query = useQuery({
    queryKey: ['disputes'],
    queryFn: () => apiFetch<{ items: Dispute[] }>('/disputes'),
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErr(null);
    setSubmitting(true);
    try {
      await apiFetch('/disputes', {
        method: 'POST',
        body: JSON.stringify({ transferId: transferId.trim(), reason }),
      });
      setTransferId('');
      setReason('');
      qc.invalidateQueries({ queryKey: ['disputes'] });
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="mb-3 text-lg font-bold">Disputes</h1>
        {query.isLoading && <p className="text-sm text-slate-500">Loading...</p>}
        {query.data?.items.length === 0 && <p className="text-sm text-slate-500">No disputes filed.</p>}
        <ul className="divide-y divide-slate-100">
          {query.data?.items.map((d) => (
            <li key={d.id} className="py-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs">{d.transfer_id.slice(0, 8)}... (${d.transfer_amount})</span>
                <StateChip state={d.status} />
              </div>
              <p className="mt-1 text-slate-700">{d.reason}</p>
              {d.resolution_note && <p className="mt-1 text-xs text-slate-500">Resolution: {d.resolution_note}</p>}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Open a Dispute</h2>
        {err && <p role="alert" className="mb-3 rounded bg-rose-50 p-2 text-xs text-rose-700">{err}</p>}
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <label htmlFor="dTransfer" className="block text-xs font-medium text-slate-700">Transfer UUID</label>
            <input id="dTransfer" value={transferId} onChange={(e) => setTransferId(e.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="dReason" className="block text-xs font-medium text-slate-700">Reason</label>
            <textarea id="dReason" value={reason} onChange={(e) => setReason(e.target.value)} required rows={3} className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm" />
          </div>
          <button type="submit" disabled={submitting} className="rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
            {submitting ? 'Submitting...' : 'Submit Dispute'}
          </button>
        </form>
      </section>
    </div>
  );
}
