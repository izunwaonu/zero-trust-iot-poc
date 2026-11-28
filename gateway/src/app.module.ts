import { Module } from '@nestjs/common';
import { BlockchainService } from './blockchain.service';
import { SecurityService } from './security.service';
import { GatewayController } from './gateway.controller';

@Module({
  controllers: [GatewayController],
  providers: [BlockchainService, SecurityService],
})
export class AppModule {}
