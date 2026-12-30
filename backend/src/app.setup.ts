import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppConfig } from './config/app-config.service.js';

/** HTTP pipeline shared by main.ts and the e2e tests, so tests exercise the real thing. */
export function configureApp(app: INestApplication): void {
  const config = app.get(AppConfig);
  (app as NestExpressApplication).set('trust proxy', 1); // real client IPs behind the load balancer
  app.enableShutdownHooks();
  app.enableCors({ origin: config.corsOrigins, credentials: false });
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip unknown properties
      forbidNonWhitelisted: true, // ...and reject requests that send them
      transform: true,
    }),
  );
}
