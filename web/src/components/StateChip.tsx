export function StateChip({ state }: { state: string }) {
  const styles: Record<string, string> = {
    POSTED: 'bg-emerald-100 text-emerald-800',
    MATCHED: 'bg-emerald-100 text-emerald-800',
    RESOLVED_REFUND: 'bg-emerald-100 text-emerald-800',
    PENDING: 'bg-amber-100 text-amber-800',
    OPEN: 'bg-amber-100 text-amber-800',
    UNDER_REVIEW: 'bg-blue-100 text-blue-800',
    FAILED: 'bg-rose-100 text-rose-800',
    MISMATCH: 'bg-rose-100 text-rose-800',
    REVERSED: 'bg-purple-100 text-purple-800',
  };
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${styles[state] || 'bg-slate-100 text-slate-700'}`}>
      {state}
    </span>
  );
}
