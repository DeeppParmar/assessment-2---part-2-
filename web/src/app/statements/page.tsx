'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

interface Statement {
  walletId: string;
  currency: string;
  totalCredits: string;
  totalDebits: string;
  netChange: string;
  closingBalance: string;
  entryCount: number;
  entries: Array<{ id: string; direction: string; amount: string; reference_type: string; description: string; created_at: string }>;
}

export default function StatementsPage() {
  const [selectedWallet, setSelectedWallet] = useState('');
  const walletsQuery = useQuery({
    queryKey: ['wallets'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; currency: string; balance: string }> }>('/wallets'),
  });

  const stmtQuery = useQuery({
    queryKey: ['statement', selectedWallet],
    queryFn: () => apiFetch<{ statement: Statement }>(`/statements/${selectedWallet}`),
    enabled: !!selectedWallet,
  });

  const downloadCsv = async () => {
    if (!selectedWallet) return;
    const csv = await apiFetch<string>(`/statements/${selectedWallet}?format=csv`);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `statement-${selectedWallet}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Financial Statements</h1>
        <div className="flex items-center gap-2">
          <select
            aria-label="Select wallet for statement"
            value={selectedWallet}
            onChange={(e) => setSelectedWallet(e.target.value)}
            className="rounded border border-slate-300 px-3 py-1.5 text-sm"
          >
            <option value="">Select wallet...</option>
            {walletsQuery.data?.items.map((w) => (
              <option key={w.id} value={w.id}>
                {w.currency} — {w.balance}
              </option>
            ))}
          </select>
          {selectedWallet && (
            <button type="button" onClick={downloadCsv} className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white">
              Export CSV
            </button>
          )}
        </div>
      </div>

      {stmtQuery.data && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Credits</p>
              <p className="font-bold text-emerald-700">{stmtQuery.data.statement.totalCredits}</p>
            </div>
            <div className="rounded bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Debits</p>
              <p className="font-bold text-rose-700">{stmtQuery.data.statement.totalDebits}</p>
            </div>
            <div className="rounded bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Net Change</p>
              <p className="font-bold">{stmtQuery.data.statement.netChange}</p>
            </div>
            <div className="rounded bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Closing Balance</p>
              <p className="font-bold">{stmtQuery.data.statement.closingBalance}</p>
            </div>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="border-b text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2">Date</th>
                <th className="py-2">Type</th>
                <th className="py-2">Direction</th>
                <th className="py-2">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stmtQuery.data.statement.entries.map((e) => (
                <tr key={e.id}>
                  <td className="py-2 text-xs text-slate-500">{new Date(e.created_at).toLocaleString()}</td>
                  <td className="py-2">{e.reference_type}</td>
                  <td className="py-2">{e.direction}</td>
                  <td className="py-2 font-mono">{e.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
