/**
 * StorageService Interface
 *
 * Abstract interface for file storage operations.
 * Implemented by LocalStorageProvider (filesystem) and S3StorageProvider (S3/RustFS).
 */

import type { Readable } from 'node:stream';

export interface StorageService {
  /** Initialize storage (e.g. create bucket if needed). Called once on startup. */
  init(): Promise<void>;

  /** Upload a file to storage */
  upload(key: string, data: Buffer | Readable, contentType: string): Promise<void>;

  /** Download a file as a Buffer */
  download(key: string): Promise<Buffer>;

  /** Get a readable stream for a file */
  getStream(key: string): Promise<Readable>;

  /** Generate a pre-signed URL for direct access (S3 only; local returns file path) */
  getSignedUrl(key: string, expiresIn?: number): Promise<string>;

  /** Delete a single file */
  delete(key: string): Promise<void>;

  /** Delete all files with a given key prefix */
  deletePrefix(prefix: string): Promise<void>;

  /** Check if a file exists */
  exists(key: string): Promise<boolean>;

  /** List files with a given prefix */
  list(prefix: string): Promise<StorageFileInfo[]>;
}

export interface StorageFileInfo {
  key: string;
  size: number;
  lastModified: Date;
}
