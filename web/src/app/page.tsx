'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/Providers';
import { StateChip } from '@/components/StateChip';

interface Wallet {
  id: string;
  currency: string;
  wallet_type: string;
  balance: string;
  status: string;
}

interface Transfer {
  id: string;
  sender_wallet_id: string;
  receiver_wallet_id: string;
  amount: string;
  currency: string;
  state: string;
  created_at: string;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [stateFilter, setStateFilter] = useState<string>('');
  const [cursor, setCursor] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (typeof window !== 'undefined' && !localStorage.getItem('fincore_access_token')) {
      router.push('/login');
    }
  }, [user, router]);

  const walletsQuery = useQuery({
    queryKey: ['wallets'],
    queryFn: () => apiFetch<{ items: Wallet[] }>('/wallets'),
    enabled: !!user,
  });

  const transfersQuery = useQuery({
    queryKey: ['transfers', stateFilter, cursor],
    queryFn: () => {
      const qs = new URLSearchParams({ limit: '10' });
      if (stateFilter) qs.set('state', stateFilter);
      if (cursor) qs.set('cursor', cursor);
      return apiFetch<{ items: Transfer[]; nextCursor: string | null }>(`/transfers?${qs.toString()}`);
    },
    enabled: !!user,
  });

  if (!user) return <p className="text-sm text-slate-600">Redirecting to login...</p>;

  return (
    <div className="space-y-6">
      <section aria-labelledby="wallets-heading">
        <div className="mb-3 flex items-center justify-between">
          <h1 id="wallets-heading" className="text-xl font-bold">
            Wallets
          </h1>
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">SIMULATED FUNDS</span>
        </div>
        {walletsQuery.isLoading && <p className="text-sm text-slate-500">Loading wallets...</p>}
        {walletsQuery.error && <p role="alert" className="text-sm text-rose-600">{(walletsQuery.error as Error).message}</p>}
        {walletsQuery.data && walletsQuery.data.items.length === 0 && (
          <p className="rounded border border-dashed border-slate-300 p-4 text-sm text-slate-500">No wallets found.</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {walletsQuery.data?.items.map((w) => (
            <div key={w.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{w.wallet_type}</span>
                <StateChip state={w.status} />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {w.balance} <span className="text-sm font-medium text-slate-500">{w.currency}</span>
              </p>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-400">
                <span className="truncate font-mono">ID: {w.id.slice(0, 8)}...{w.id.slice(-4)}</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(w.id)}
                  className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100"
                >
                  Copy ID
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="history-heading" className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="history-heading" className="text-lg font-bold">
            Recent Transfers
          </h2>
          <div className="flex items-center gap-2">
            <label htmlFor="stateFilter" className="text-xs font-medium text-slate-600">
              State:
            </label>
            <select
              id="stateFilter"
              value={stateFilter}
              onChange={(e) => {
                setCursor(undefined);
                setStateFilter(e.target.value);
              }}
              className="rounded border border-slate-300 px-2 py-1 text-xs"
            >
              <option value="">All</option>
              <option value="POSTED">POSTED</option>
              <option value="PENDING">PENDING</option>
              <option value="FAILED">FAILED</option>
              <option value="REVERSED">REVERSED</option>
            </select>
          </div>
        </div>

        {transfersQuery.isLoading && <p className="text-sm text-slate-500">Loading transfers...</p>}
        {transfersQuery.error && <p role="alert" className="text-sm text-rose-600">{(transfersQuery.error as Error).message}</p>}
        {transfersQuery.data && transfersQuery.data.items.length === 0 && (
          <p className="py-6 text-center text-sm text-slate-500">No transfers match the current filter.</p>
        )}
        {transfersQuery.data && transfersQuery.data.items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">State</th>
                  <th className="py-2">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transfersQuery.data.items.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 pr-3 font-mono text-xs">
                      {t.id.slice(0, 8)}...{' '}
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(t.id)}
                        className="ml-1 rounded border border-slate-200 px-1 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100"
                      >
                        Copy
                      </button>
                    </td>
                    <td className="py-2 pr-3 font-semibold">
                      {t.amount} {t.currency}
                    </td>
                    <td className="py-2 pr-3">
                      <StateChip state={t.state} />
                    </td>
                    <td className="py-2 text-xs text-slate-500">{new Date(t.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-3 flex justify-end gap-2">
          {cursor && (
            <button
              type="button"
              onClick={() => setCursor(undefined)}
              className="rounded border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-50"
            >
              First Page
            </button>
          )}
          {transfersQuery.data?.nextCursor && (
            <button
              type="button"
              onClick={() => setCursor(transfersQuery.data.nextCursor!)}
              className="rounded bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800"
            >
              Next Page
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
