import { Controller, Get } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from './common/decorators/public.decorator';

@ApiExcludeController()
@Public()
@Controller('health')
export class HealthController {
  @Get()
  getHealth() {
    // App bootstrap already fails closed on database, Redis, secrets and storage;
    // reaching this controller therefore proves the process completed readiness.
    return {
      status: 'ok',
      service: 'shunshi-backend',
      timestamp: new Date().toISOString(),
    };
  }
}
