'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from './Providers';

export function Nav() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const isStaff = user && ['support_agent', 'ops_analyst', 'finance_admin', 'platform_admin'].includes(user.role);

  const links = [
    { href: '/', label: 'Dashboard' },
    { href: '/transfer', label: 'Transfer' },
    { href: '/beneficiaries', label: 'Beneficiaries' },
    { href: '/disputes', label: 'Disputes' },
    { href: '/statements', label: 'Statements' },
    ...(isStaff ? [{ href: '/ops', label: 'Ops Console' }] : []),
  ];

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="text-lg font-bold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
            FinCore
          </Link>
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900" title="All balances are synthetic">
            SIMULATED FUNDS
          </span>
        </div>
        {user && (
          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-2">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={`rounded px-2.5 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  pathname === l.href ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {l.label}
              </Link>
            ))}
            <span className="ml-2 text-xs text-slate-500">
              {user.email} ({user.role})
            </span>
            <button
              type="button"
              onClick={() => {
                logout();
                router.push('/login');
              }}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              Sign out
            </button>
          </nav>
        )}
      </div>
    </header>
  );
}
