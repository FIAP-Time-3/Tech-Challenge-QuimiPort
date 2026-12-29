import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';
import configuration from './src/infra/configurations/configurations.js';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: configuration().database.url,
  },
});
