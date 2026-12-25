export class CircuitBreaker {
  private failureCount = 0;
  private lastFailureTime: number | null = null;
  private state: 'CLOSED' | 'OPEN' | 'HALF_OPEN' = 'CLOSED';
  private readonly failureThreshold: number;
  private readonly cooldownPeriod: number;
  private readonly maxCooldown: number;

  constructor(
    failureThreshold = 5,
    cooldownPeriod = 60000,
    maxCooldown = 300000,
  ) {
    this.failureThreshold = failureThreshold;
    this.cooldownPeriod = cooldownPeriod;
    this.maxCooldown = maxCooldown;
  }

  isOpen(): boolean {
    if (this.state === 'CLOSED') {
      return false;
    }

    if (this.state === 'OPEN') {
      const currentCooldown = Math.min(
        this.cooldownPeriod * Math.pow(2, this.failureCount - this.failureThreshold),
        this.maxCooldown,
      );
      if (
        this.lastFailureTime !== null &&
        Date.now() - this.lastFailureTime >= currentCooldown
      ) {
        this.state = 'HALF_OPEN';
        return false;
      }
      return true;
    }

    return false;
  }

  recordSuccess(): void {
    this.failureCount = 0;
    this.state = 'CLOSED';
    this.lastFailureTime = null;
  }

  recordFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    if (this.failureCount >= this.failureThreshold) {
      this.state = 'OPEN';
    }
  }

  reset(): void {
    this.failureCount = 0;
    this.state = 'CLOSED';
    this.lastFailureTime = null;
  }

  getState(): string {
    return this.state;
  }

  getFailureCount(): number {
    return this.failureCount;
  }
}
