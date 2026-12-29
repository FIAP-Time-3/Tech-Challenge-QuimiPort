import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe, type INestApplication } from '@nestjs/common';
import { AppModule } from './app.module.js';
import configuration from './infra/configurations/configurations.js';
import { DatabaseExceptionFilter } from './infra/filters/database-exception.filter.js';
import { setupSwagger } from './infra/swagger/swagger.js';

type HttpHandler = (req: IncomingMessage, res: ServerResponse) => void;

async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, {});
  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  app.enableCors({
    origin: true,
    credentials: true,
  });

  setupSwagger(app);

  app.useGlobalFilters(new DatabaseExceptionFilter());
  return app;
}

let cachedHandlerPromise: Promise<HttpHandler> | null = null;

function getVercelHandler(): Promise<HttpHandler> {
  if (!cachedHandlerPromise) {
    cachedHandlerPromise = (async () => {
      const app = await createApp();
      await app.init();
      return app.getHttpAdapter().getInstance() as HttpHandler;
    })().catch((error: unknown) => {
      cachedHandlerPromise = null;
      throw error;
    });
  }
  return cachedHandlerPromise;
}

async function bootstrap() {
  const app = await createApp();
  const port = configuration().application.port || 3000;
  await app.listen(port);

  const logger = new Logger('Server');
  logger.log(`Serviço iniciado com sucesso: http://localhost:${port}`);

  logger.log(
    `\n\nCaso seja o primeiro acesso\nrealizar criação do usuário admin inicial em:\nPOST> http://localhost:${port}/api/users/first_access\n
    {
      email: string;
      name: string;
      password: string;
    }
    `,
  );
}

if (!process.env.VERCEL) {
  bootstrap().catch((error: unknown) => {
    new Logger('Server').error(error);
    process.exit(1);
  });
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  let expressHandler: HttpHandler;
  try {
    expressHandler = await getVercelHandler();
  } catch (error) {
    console.error('[Vercel bootstrap error]', error);
    throw error;
  }

  await new Promise<void>((resolve, reject) => {
    res.once('finish', resolve);
    res.once('close', resolve);
    res.once('error', reject);
    expressHandler(req, res);
  });
}
