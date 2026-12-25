import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('returns a stable readiness payload', () => {
    const result = new HealthController().getHealth();
    expect(result.status).toBe('ok');
    expect(result.service).toBe('shunshi-backend');
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });
});
