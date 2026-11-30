'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

interface Beneficiary {
  id: string;
  name: string;
  target_wallet_id: string;
  target_email: string;
  currency: string;
}

export default function BeneficiariesPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [targetWalletId, setTargetWalletId] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['beneficiaries'],
    queryFn: () => apiFetch<{ items: Beneficiary[] }>('/beneficiaries'),
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const step = await apiFetch<{ stepUpToken: string }>('/auth/step-up', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      const isEmail = targetWalletId.includes('@');
      await apiFetch('/beneficiaries', {
        method: 'POST',
        headers: { 'X-Step-Up-Token': step.stepUpToken },
        body: JSON.stringify({ name, ...(isEmail ? { targetEmail: targetWalletId.trim() } : { targetWalletId: targetWalletId.trim() }) }),
      });
      setName('');
      setTargetWalletId('');
      setPassword('');
      qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="mb-3 text-lg font-bold">Saved Beneficiaries</h1>
        {query.isLoading && <p className="text-sm text-slate-500">Loading...</p>}
        {query.data?.items.length === 0 && <p className="text-sm text-slate-500">No beneficiaries saved.</p>}
        <ul className="divide-y divide-slate-100">
          {query.data?.items.map((b) => (
            <li key={b.id} className="py-2.5 text-sm">
              <p className="font-semibold">{b.name}</p>
              <p className="text-xs text-slate-500">
                {b.target_email} ({b.currency}) — {b.target_wallet_id}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Add Beneficiary</h2>
        {err && <p role="alert" className="mb-3 rounded bg-rose-50 p-2 text-xs text-rose-700">{err}</p>}
        <form onSubmit={handleAdd} className="space-y-3">
          <div>
            <label htmlFor="bName" className="block text-xs font-medium text-slate-700">Name</label>
            <input id="bName" value={name} onChange={(e) => setName(e.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="bWallet" className="block text-xs font-medium text-slate-700">Target Email or Wallet UUID</label>
            <input id="bWallet" value={targetWalletId} onChange={(e) => setTargetWalletId(e.target.value)} placeholder="bob@fincore.test" required className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="bPass" className="block text-xs font-medium text-slate-700">Step-up Password</label>
            <input id="bPass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm" />
          </div>
          <button type="submit" className="rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800">
            Save Beneficiary
          </button>
        </form>
      </section>
    </div>
  );
}
