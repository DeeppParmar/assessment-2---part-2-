import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LoginForm } from '../components/LoginForm';
import { Providers } from '../components/Providers';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/login',
}));

describe('LoginForm', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows validation errors on invalid input', async () => {
    render(
      <Providers>
        <LoginForm />
      </Providers>
    );
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(await screen.findByText(/password is required/i)).toBeInTheDocument();
  });

  it('renders server error on failed login', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password', requestId: 'r1' } }),
    }) as unknown as typeof fetch;

    render(
      <Providers>
        <LoginForm />
      </Providers>
    );
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'alice@fincore.test' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrongpass' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('INVALID_CREDENTIALS');
    });
  });

  it('calls onSuccess on valid login', async () => {
    const onSuccess = vi.fn();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        user: { id: 'u1', email: 'alice@fincore.test', role: 'customer', full_name: 'Alice' },
        accessToken: 'tok',
        refreshToken: 'ref',
      }),
    }) as unknown as typeof fetch;

    render(
      <Providers>
        <LoginForm onSuccess={onSuccess} />
      </Providers>
    );
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'alice@fincore.test' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'DemoPass123!' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });
});
