import { SetMetadata } from '@nestjs/common';

export const CIRCUIT_BREAKER_KEY = 'circuitBreaker';
export const CircuitBreakerDecorator = () =>
  SetMetadata(CIRCUIT_BREAKER_KEY, true);
