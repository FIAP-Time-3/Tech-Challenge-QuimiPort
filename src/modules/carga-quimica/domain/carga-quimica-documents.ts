import { Logger, NotFoundException } from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PrismaService } from '../../../infra/database/prisma.service.js';
import { StorageService } from '../../../infra/storage/storage.service.js';
import { TipoDocumentoEnum } from './value-objects/tipo-documento.enum.js';

const logger = new Logger('CargaQuimicaDocuments');

function generateKey(params: { id: number; docId: number }): string {
  return `cargas/${params.id}/documento-${params.docId}.pdf`;
}

function caminhoDocumento(idCarga: number, docId: number): string {
  return join(
    process.cwd(),
    'public',
    'docs',
    String(idCarga),
    `documento-${docId}.pdf`,
  );
}

function isFileNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}

export async function uploadAndSaveDocument(params: {
  storageService?: StorageService;
  prisma: PrismaService;
  documentOptions: {
    id: number;
    tipoDocumento: TipoDocumentoEnum;
    arquivo: Buffer;
  };
}) {
  const { storageService, prisma, documentOptions } = params;
  const { id, tipoDocumento, arquivo } = documentOptions;

  const documento = await prisma.documentoCargas.create({
    data: {
      cargaQuimicaId: id,
      tipoDocumento,
      validado: false,
    },
  });

  try {
    if (storageService?.isS3Enabled()) {
      await storageService.upload({
        key: generateKey({ id, docId: documento.id }),
        body: arquivo,
        contentType: 'application/pdf',
      });
    } else {
      const diretorio = join(process.cwd(), 'public', 'docs', String(id));
      await mkdir(diretorio, { recursive: true });
      await writeFile(caminhoDocumento(id, documento.id), arquivo);
    }
  } catch (error) {
    try {
      await prisma.documentoCargas.delete({
        where: { id: documento.id },
      });
    } catch (cleanupError) {
      logger.error(
        `Não foi possível remover o registro do documento ${documento.id} após falha ao salvar o arquivo.`,
        cleanupError instanceof Error
          ? cleanupError.stack
          : String(cleanupError),
      );
    }
    throw error;
  }

  return documento;
}

export async function downloadDocument(params: {
  storageService?: StorageService;
  prisma: PrismaService;
  id: number;
  docId: number;
}): Promise<Buffer> {
  const { storageService, prisma, id, docId } = params;

  const documento = await prisma.documentoCargas.findFirst({
    where: { id: docId, cargaQuimicaId: id },
    select: { id: true },
  });

  if (!documento) {
    throw new NotFoundException(
      'Arquivo do documento não encontrado nesta carga',
    );
  }

  if (storageService?.isS3Enabled()) {
    try {
      const stream = await storageService.download(generateKey({ id, docId }));
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    } catch (error) {
      const s3Error = error as {
        name?: string;
        $metadata?: { httpStatusCode?: number };
      };
      if (
        s3Error?.name === 'NoSuchKey' ||
        s3Error?.name === 'NotFound' ||
        s3Error?.$metadata?.httpStatusCode === 404
      ) {
        throw new NotFoundException(
          'Arquivo do documento não encontrado nesta carga',
        );
      }
      throw error;
    }
  }

  try {
    return await readFile(caminhoDocumento(id, docId));
  } catch (error) {
    if (isFileNotFound(error)) {
      throw new NotFoundException(
        'Arquivo do documento não encontrado nesta carga',
      );
    }
    throw error;
  }
}
