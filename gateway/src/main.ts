import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  const port = 4000;
  await app.listen(port, '127.0.0.1');
  console.log(`Zero-Trust NestJS Gateway running on http://127.0.0.1:${port}`);
}

bootstrap();
