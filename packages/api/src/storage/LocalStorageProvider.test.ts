/**
 * Tests for LocalStorageProvider
 *
 * Uses real filesystem operations in a temporary directory.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';
import { LocalStorageProvider } from './LocalStorageProvider.js';

describe('LocalStorageProvider', () => {
  let provider: LocalStorageProvider;
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'saveaction-storage-test-'));
    provider = new LocalStorageProvider(tempDir);
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('constructor', () => {
    it('should create base directory if it does not exist', async () => {
      const newDir = path.join(tempDir, 'nested', 'dir');
      new LocalStorageProvider(newDir);
      const stat = await fs.stat(newDir);
      expect(stat.isDirectory()).toBe(true);
    });
  });

  describe('upload', () => {
    it('should upload a buffer', async () => {
      const data = Buffer.from('hello world');
      await provider.upload('test.txt', data, 'text/plain');

      const content = await fs.readFile(path.join(tempDir, 'test.txt'), 'utf-8');
      expect(content).toBe('hello world');
    });

    it('should upload a readable stream', async () => {
      const stream = Readable.from(Buffer.from('stream data'));
      await provider.upload('stream.txt', stream, 'text/plain');

      const content = await fs.readFile(path.join(tempDir, 'stream.txt'), 'utf-8');
      expect(content).toBe('stream data');
    });

    it('should create subdirectories as needed', async () => {
      const data = Buffer.from('nested file');
      await provider.upload('sub/dir/file.txt', data, 'text/plain');

      const content = await fs.readFile(path.join(tempDir, 'sub', 'dir', 'file.txt'), 'utf-8');
      expect(content).toBe('nested file');
    });
  });

  describe('download', () => {
    it('should download a file as buffer', async () => {
      await fs.writeFile(path.join(tempDir, 'dl.txt'), 'download me');

      const buf = await provider.download('dl.txt');
      expect(buf.toString('utf-8')).toBe('download me');
    });

    it('should throw for non-existent file', async () => {
      await expect(provider.download('missing.txt')).rejects.toThrow();
    });
  });

  describe('getStream', () => {
    it('should return a readable stream', async () => {
      await fs.writeFile(path.join(tempDir, 'stream.txt'), 'streamed');

      const stream = await provider.getStream('stream.txt');
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      expect(Buffer.concat(chunks).toString('utf-8')).toBe('streamed');
    });

    it('should throw for non-existent file', async () => {
      await expect(provider.getStream('nope.txt')).rejects.toThrow();
    });
  });

  describe('getSignedUrl', () => {
    it('should return absolute file path', async () => {
      const url = await provider.getSignedUrl('some/key.txt');
      expect(url).toBe(path.resolve(tempDir, 'some', 'key.txt'));
    });
  });

  describe('delete', () => {
    it('should delete a file', async () => {
      await fs.writeFile(path.join(tempDir, 'del.txt'), 'delete me');
      await provider.delete('del.txt');

      await expect(fs.access(path.join(tempDir, 'del.txt'))).rejects.toThrow();
    });

    it('should not throw for non-existent file', async () => {
      await expect(provider.delete('missing.txt')).resolves.toBeUndefined();
    });
  });

  describe('deletePrefix', () => {
    it('should delete all files in a prefix directory', async () => {
      const dir = path.join(tempDir, 'prefix');
      await fs.mkdir(dir);
      await fs.writeFile(path.join(dir, 'a.txt'), 'a');
      await fs.writeFile(path.join(dir, 'b.txt'), 'b');

      await provider.deletePrefix('prefix');

      const entries = await fs.readdir(dir);
      expect(entries).toHaveLength(0);
    });

    it('should not throw for non-existent prefix', async () => {
      await expect(provider.deletePrefix('nope')).resolves.toBeUndefined();
    });
  });

  describe('exists', () => {
    it('should return true for existing file', async () => {
      await fs.writeFile(path.join(tempDir, 'exists.txt'), 'yes');
      expect(await provider.exists('exists.txt')).toBe(true);
    });

    it('should return false for non-existent file', async () => {
      expect(await provider.exists('nope.txt')).toBe(false);
    });
  });

  describe('list', () => {
    it('should list files with prefix', async () => {
      const dir = path.join(tempDir, 'videos');
      await fs.mkdir(dir);
      await fs.writeFile(path.join(dir, 'run-1.webm'), 'video1');
      await fs.writeFile(path.join(dir, 'run-2.webm'), 'video2');

      const files = await provider.list('videos');

      expect(files).toHaveLength(2);
      expect(files.map((f) => f.key).sort()).toEqual(['videos/run-1.webm', 'videos/run-2.webm']);
      expect(files[0].size).toBeGreaterThan(0);
      expect(files[0].lastModified).toBeInstanceOf(Date);
    });

    it('should return empty array for non-existent prefix', async () => {
      const files = await provider.list('nope');
      expect(files).toEqual([]);
    });

    it('should skip directories in listing', async () => {
      const dir = path.join(tempDir, 'mixed');
      await fs.mkdir(dir);
      await fs.writeFile(path.join(dir, 'file.txt'), 'content');
      await fs.mkdir(path.join(dir, 'subdir'));

      const files = await provider.list('mixed');
      expect(files).toHaveLength(1);
      expect(files[0].key).toBe('mixed/file.txt');
    });
  });

  describe('path traversal protection', () => {
    it('should reject path traversal attempts', async () => {
      await expect(
        provider.upload('../escape.txt', Buffer.from('bad'), 'text/plain')
      ).rejects.toThrow('path traversal');
    });

    it('should reject path traversal in download', async () => {
      await expect(provider.download('../../etc/passwd')).rejects.toThrow('path traversal');
    });

    it('should reject null byte injection', async () => {
      await expect(provider.upload('test\0.txt', Buffer.from('bad'), 'text/plain')).rejects.toThrow(
        'null bytes'
      );
    });
  });
});
