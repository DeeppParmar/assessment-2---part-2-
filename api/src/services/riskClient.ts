import { config } from '../config';
import { logger } from '../logger';

export interface RiskScoreInput {
  user_id: string;
  amount: string;
  currency: string;
  is_new_beneficiary: boolean;
  recent_tx_count_1h: number;
  avg_amount_30d: string;
}

export interface RiskScoreResult {
  score: number;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH';
  flags: string[];
  advisory: string;
}

export async function evaluateTransferRisk(input: RiskScoreInput): Promise<RiskScoreResult> {
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(`${config.RISK_SERVICE_URL}/risk/score`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Service-Token': config.RISK_SERVICE_TOKEN,
        },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        return (await res.json()) as RiskScoreResult;
      }
    } catch (err) {
      clearTimeout(timer);
      logger.warn({ attempt, err: (err as Error).message }, 'Risk service call failed');
    }
  }
  return {
    score: 0,
    risk_level: 'LOW',
    flags: ['RISK_SERVICE_UNAVAILABLE'],
    advisory: 'decision support, not proof of fraud',
  };
}
