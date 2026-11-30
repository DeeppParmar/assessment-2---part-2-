'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

const transferSchema = z.object({
  senderWalletId: z.string().uuid('Select a sender wallet'),
  receiverTarget: z.string().min(3, 'Enter receiver email or wallet UUID'),
  amount: z.string().regex(/^\d+(\.\d{1,4})?$/, 'Enter a valid decimal amount (up to 4 decimals)'),
  description: z.string().max(200).optional(),
  stepUpPassword: z.string().optional(),
});

type TransferForm = z.infer<typeof transferSchema>;

export default function TransferPage() {
  const qc = useQueryClient();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const walletsQuery = useQuery({
    queryKey: ['wallets'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; currency: string; balance: string }> }>('/wallets'),
  });

  const beneficiariesQuery = useQuery({
    queryKey: ['beneficiaries'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string; target_wallet_id: string; currency: string }> }>('/beneficiaries'),
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<TransferForm>({ resolver: zodResolver(transferSchema) });

  const amountVal = Number(watch('amount') || '0');

  const onSubmit = async (values: TransferForm) => {
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const headers: Record<string, string> = {
        'Idempotency-Key': `web-${crypto.randomUUID()}`,
      };
      if (amountVal >= 1000 && values.stepUpPassword) {
        const step = await apiFetch<{ stepUpToken: string }>('/auth/step-up', {
          method: 'POST',
          body: JSON.stringify({ password: values.stepUpPassword }),
        });
        headers['X-Step-Up-Token'] = step.stepUpToken;
      }
      const isEmail = values.receiverTarget.includes('@');
      const res = await apiFetch<{ transfer: { id: string; state: string; amount: string } }>('/transfers', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          senderWalletId: values.senderWalletId,
          ...(isEmail ? { receiverEmail: values.receiverTarget.trim() } : { receiverWalletId: values.receiverTarget.trim() }),
          amount: values.amount,
          description: values.description,
        }),
      });
      setStatusMsg(`Transfer ${res.transfer.id} ${res.transfer.state} for ${res.transfer.amount}`);
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['transfers'] });
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="mb-4 text-xl font-bold">New Transfer (Simulated Funds)</h1>
      {statusMsg && (
        <div role="status" aria-live="polite" className="mb-4 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {statusMsg}
        </div>
      )}
      {errMsg && (
        <div role="alert" className="mb-4 rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {errMsg}
        </div>
      )}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div>
          <label htmlFor="senderWalletId" className="block text-sm font-medium text-slate-700">
            From Wallet
          </label>
          <select id="senderWalletId" {...register('senderWalletId')} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
            <option value="">Select wallet...</option>
            {walletsQuery.data?.items.map((w) => (
              <option key={w.id} value={w.id}>
                {w.currency} — {w.balance} ({w.id.slice(0, 8)})
              </option>
            ))}
          </select>
          {errors.senderWalletId && <p className="mt-1 text-xs text-rose-600">{errors.senderWalletId.message}</p>}
        </div>
        <div>
          <label htmlFor="beneficiarySelect" className="block text-sm font-medium text-slate-700">
            Quick-Select Saved Beneficiary
          </label>
          <select
            id="beneficiarySelect"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) setValue('receiverTarget', e.target.value, { shouldValidate: true });
            }}
            className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Choose a saved beneficiary (or enter email/UUID below)...</option>
            {beneficiariesQuery.data?.items.map((b) => (
              <option key={b.id} value={b.target_wallet_id}>
                {b.name} ({b.currency})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="receiverTarget" className="block text-sm font-medium text-slate-700">
            Receiver Email or Wallet UUID
          </label>
          <input id="receiverTarget" {...register('receiverTarget')} placeholder="bob@fincore.test" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          {errors.receiverTarget && <p className="mt-1 text-xs text-rose-600">{errors.receiverTarget.message}</p>}
        </div>
        <div>
          <label htmlFor="amount" className="block text-sm font-medium text-slate-700">
            Amount
          </label>
          <input id="amount" {...register('amount')} placeholder="25.0000" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          {errors.amount && <p className="mt-1 text-xs text-rose-600">{errors.amount.message}</p>}
        </div>
        {amountVal >= 1000 && (
          <div>
            <label htmlFor="stepUpPassword" className="block text-sm font-medium text-amber-800">
              Step-up Re-auth Password (required for &ge; 1000.0000)
            </label>
            <input id="stepUpPassword" type="password" {...register('stepUpPassword')} className="mt-1 w-full rounded border border-amber-300 px-3 py-2 text-sm" />
          </div>
        )}
        <div>
          <label htmlFor="description" className="block text-sm font-medium text-slate-700">
            Description (optional)
          </label>
          <input id="description" {...register('description')} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <button type="submit" disabled={isSubmitting} className="w-full rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
          {isSubmitting ? 'Submitting...' : 'Send Transfer'}
        </button>
      </form>
    </div>
  );
}
