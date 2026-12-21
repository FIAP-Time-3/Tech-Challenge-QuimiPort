import { Injectable } from '@nestjs/common';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'stream';
import configurations from '../configurations/configurations.js';

const { storage } = configurations();

@Injectable()
export class StorageService {
  private readonly s3: S3Client | null;
  private readonly bucket = storage.bucket;

  constructor() {
    const endpoint = storage.client?.endpoint;
    this.s3 =
      typeof endpoint === 'string' && endpoint.trim().length > 0
        ? new S3Client(storage.client)
        : null;
  }

  isS3Enabled(): boolean {
    return this.s3 !== null;
  }

  async upload(params: {
    key: string;
    body: Buffer | Uint8Array | string;
    contentType?: string;
  }): Promise<void> {
    if (!this.s3) {
      throw new Error('S3 não configurado (AWS_ENDPOINT_URL_S3 ausente).');
    }

    const { key, body, contentType } = params;

    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async download(key: string): Promise<Readable> {
    if (!this.s3) {
      throw new Error('S3 não configurado (AWS_ENDPOINT_URL_S3 ausente).');
    }

    const response = await this.s3.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );

    if (!response.Body) {
      throw new Error(`Arquivo não encontrado no S3: ${key}`);
    }

    return response.Body as Readable;
  }
}
