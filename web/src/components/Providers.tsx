'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

export interface UserInfo {
  id: string;
  email: string;
  role: 'customer' | 'support_agent' | 'ops_analyst' | 'finance_admin' | 'platform_admin';
  full_name: string;
}

interface AuthCtx {
  user: UserInfo | null;
  setSession: (user: UserInfo, accessToken: string, refreshToken: string) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthCtx>({
  user: null,
  setSession: () => {},
  logout: () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const [user, setUser] = useState<UserInfo | null>(null);

  useEffect(() => {
    const raw = localStorage.getItem('fincore_user');
    if (raw) {
      try {
        setUser(JSON.parse(raw));
      } catch {
        localStorage.removeItem('fincore_user');
      }
    }
  }, []);

  const setSession = (u: UserInfo, accessToken: string, refreshToken: string) => {
    queryClient.clear();
    localStorage.setItem('fincore_user', JSON.stringify(u));
    localStorage.setItem('fincore_access_token', accessToken);
    localStorage.setItem('fincore_refresh_token', refreshToken);
    setUser(u);
  };

  const logout = () => {
    queryClient.clear();
    localStorage.removeItem('fincore_user');
    localStorage.removeItem('fincore_access_token');
    localStorage.removeItem('fincore_refresh_token');
    setUser(null);
  };

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ user, setSession, logout }}>{children}</AuthContext.Provider>
    </QueryClientProvider>
  );
}
