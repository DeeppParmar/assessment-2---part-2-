import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { AppError } from './errorHandler';

export type Role = 'customer' | 'support_agent' | 'ops_analyst' | 'finance_admin' | 'platform_admin';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  stepUpAt?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) {
    throw new AppError(401, 'UNAUTHORIZED', 'Missing or invalid authorization header');
  }
  const token = header.slice(7);
  try {
    const payload = jwt.verify(token, config.JWT_SECRET) as AuthUser;
    req.user = { id: payload.id, email: payload.email, role: payload.role, stepUpAt: payload.stepUpAt };
    next();
  } catch {
    throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid or expired');
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    if (!roles.includes(req.user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Insufficient role permissions');
    }
    next();
  };
}

export function requireStepUp(req: Request, _res: Response, next: NextFunction): void {
  const stepUpHeader = req.header('x-step-up-token');
  if (stepUpHeader) {
    try {
      const payload = jwt.verify(stepUpHeader, config.JWT_SECRET) as { id: string; stepUp: boolean };
      if (payload.stepUp && payload.id === req.user?.id) {
        return next();
      }
    } catch {
      // fall through to 403
    }
  }
  const stepUpAt = req.user?.stepUpAt || 0;
  if (Date.now() - stepUpAt <= 5 * 60 * 1000) {
    return next();
  }
  throw new AppError(403, 'STEP_UP_REQUIRED', 'Recent step-up re-authentication required for this sensitive action');
}
