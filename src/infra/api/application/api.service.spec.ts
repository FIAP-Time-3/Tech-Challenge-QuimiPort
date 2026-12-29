import { NotFoundException, StreamableFile } from '@nestjs/common';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { ApiService } from './api.service.js';

describe('ApiService', () => {
  let service: ApiService;
  let temporaryDirectory: string;

  beforeEach(async () => {
    service = new ApiService();
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'quimiport-api-test-'));
    await mkdir(join(temporaryDirectory, 'public'));
    await writeFile(
      join(temporaryDirectory, 'public', 'collection.json'),
      JSON.stringify({ openapi: '3.0.0' }),
    );
    vi.spyOn(process, 'cwd').mockReturnValue(temporaryDirectory);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(temporaryDirectory, { recursive: true, force: true });
  });

  it('retorna arquivo público existente como StreamableFile', async () => {
    const file = await service.getPublicFile({ filename: 'collection.json' });

    expect(file).toBeInstanceOf(StreamableFile);
    const content = [];
    for await (const chunk of file.getStream()) {
      content.push(chunk.toString());
    }
    expect(content.join('')).toContain('openapi');
  });

  it('devolve 404 quando o arquivo público não existe', async () => {
    await expect(
      service.getPublicFile({ filename: 'arquivo-inexistente.json' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('usa o diretório temporário quando executando na Vercel', async () => {
    const vercelPublicDir = join(tmpdir(), 'quimiport-public');
    const filename = `vercel-test-${Date.now()}.json`;
    const previousVercel = process.env.VERCEL;
    process.env.VERCEL = '1';

    await mkdir(vercelPublicDir, { recursive: true });
    await writeFile(
      join(vercelPublicDir, filename),
      JSON.stringify({ vercel: true }),
    );

    try {
      const file = await service.getPublicFile({ filename });
      const content = [];
      for await (const chunk of file.getStream()) {
        content.push(chunk.toString());
      }
      expect(content.join('')).toContain('"vercel":true');
    } finally {
      if (previousVercel === undefined) {
        delete process.env.VERCEL;
      } else {
        process.env.VERCEL = previousVercel;
      }
      await rm(join(vercelPublicDir, filename), { force: true });
    }
  });
});
