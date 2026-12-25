import { Module } from '@nestjs/common';
import { CircuitBreakerInterceptor } from './circuit-breaker.interceptor';

@Module({
  providers: [CircuitBreakerInterceptor],
  exports: [CircuitBreakerInterceptor],
})
export class CircuitBreakerModule {}