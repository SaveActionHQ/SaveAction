import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'fs';
import { TestFileService, TestFileError, TestFileErrors } from './TestFileService.js';

// Mock fs
vi.mock('fs', () => ({
  existsSync: vi.fn().mockReturnValue(false),
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn(),
  unlinkSync: vi.fn(),
}));

// Mock repository types
type MockTestFileRepo = {
  create: ReturnType<typeof vi.fn>;
  findByIdAndUser: ReturnType<typeof vi.fn>;
  findByTestId: ReturnType<typeof vi.fn>;
  findByTestIdAndFilename: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  deleteByTestId: ReturnType<typeof vi.fn>;
};

type MockTestRepo = {
  findByIdAndUser: ReturnType<typeof vi.fn>;
  findById: ReturnType<typeof vi.fn>;
};

const sampleTestFile = {
  id: 'file-123',
  userId: 'user-123',
  testId: 'test-123',
  filename: 'photo.jpg',
  originalName: 'photo.jpg',
  mimeType: 'image/jpeg',
  size: 1024,
  storagePath: 'storage/test-files/test-123/photo.jpg',
  createdAt: new Date(),
  updatedAt: new Date(),
};

const sampleTest = {
  id: 'test-123',
  userId: 'user-123',
  name: 'Test',
};

describe('TestFileService', () => {
  let service: TestFileService;
  let mockFileRepo: MockTestFileRepo;
  let mockTestRepo: MockTestRepo;

  beforeEach(() => {
    mockFileRepo = {
      create: vi.fn().mockResolvedValue(sampleTestFile),
      findByIdAndUser: vi.fn().mockResolvedValue(sampleTestFile),
      findByTestId: vi.fn().mockResolvedValue([sampleTestFile]),
      findByTestIdAndFilename: vi.fn().mockResolvedValue(null),
      delete: vi.fn().mockResolvedValue(true),
      deleteByTestId: vi.fn().mockResolvedValue(1),
    };

    mockTestRepo = {
      findByIdAndUser: vi.fn().mockResolvedValue(sampleTest),
      findById: vi.fn().mockResolvedValue(sampleTest),
    };

    service = new TestFileService(
      mockFileRepo as any,
      mockTestRepo as any,
      './test-storage'
    );

    vi.mocked(fs.existsSync).mockReturnValue(false);
  });

  describe('uploadFile', () => {
    it('should upload a file successfully', async () => {
      const buffer = Buffer.from('test file content');
      const result = await service.uploadFile(
        'user-123',
        'test-123',
        'photo.jpg',
        'image/jpeg',
        buffer
      );

      expect(result).toBeDefined();
      expect(result.filename).toBe('photo.jpg');
      expect(mockTestRepo.findByIdAndUser).toHaveBeenCalledWith('test-123', 'user-123');
      expect(mockFileRepo.create).toHaveBeenCalled();
      expect(fs.mkdirSync).toHaveBeenCalled();
      expect(fs.writeFileSync).toHaveBeenCalled();
    });

    it('should throw TEST_NOT_FOUND when test does not exist', async () => {
      mockTestRepo.findByIdAndUser.mockResolvedValue(null);
      const buffer = Buffer.from('data');

      await expect(
        service.uploadFile('user-123', 'bad-test', 'file.txt', 'text/plain', buffer)
      ).rejects.toThrow(TestFileErrors.TEST_NOT_FOUND);
    });

    it('should throw FILE_TOO_LARGE for files over 10MB', async () => {
      const bigBuffer = Buffer.alloc(11 * 1024 * 1024);

      await expect(
        service.uploadFile('user-123', 'test-123', 'big.bin', 'application/octet-stream', bigBuffer)
      ).rejects.toThrow(TestFileErrors.FILE_TOO_LARGE);
    });

    it('should throw FILE_LIMIT_REACHED when at max files', async () => {
      const manyFiles = Array.from({ length: 20 }, (_, i) => ({
        ...sampleTestFile,
        id: `file-${i}`,
        filename: `file-${i}.txt`,
      }));
      mockFileRepo.findByTestId.mockResolvedValue(manyFiles);

      const buffer = Buffer.from('data');

      await expect(
        service.uploadFile('user-123', 'test-123', 'extra.txt', 'text/plain', buffer)
      ).rejects.toThrow(TestFileErrors.FILE_LIMIT_REACHED);
    });

    it('should sanitize filename by removing special characters', async () => {
      const buffer = Buffer.from('data');

      await service.uploadFile(
        'user-123',
        'test-123',
        'my file (1).txt',
        'text/plain',
        buffer
      );

      expect(mockFileRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          filename: 'my_file__1_.txt',
        })
      );
    });

    it('should replace existing file with same name', async () => {
      const existingFile = { ...sampleTestFile, filename: 'photo.jpg' };
      mockFileRepo.findByTestIdAndFilename.mockResolvedValue(existingFile);

      const buffer = Buffer.from('new data');

      await service.uploadFile(
        'user-123',
        'test-123',
        'photo.jpg',
        'image/jpeg',
        buffer
      );

      expect(mockFileRepo.delete).toHaveBeenCalledWith(existingFile.id, 'user-123');
      expect(mockFileRepo.create).toHaveBeenCalled();
    });
  });

  describe('listFiles', () => {
    it('should return files for a test', async () => {
      const result = await service.listFiles('user-123', 'test-123');

      expect(result).toHaveLength(1);
      expect(result[0].filename).toBe('photo.jpg');
      expect(mockTestRepo.findByIdAndUser).toHaveBeenCalledWith('test-123', 'user-123');
    });

    it('should throw TEST_NOT_FOUND when test does not exist', async () => {
      mockTestRepo.findByIdAndUser.mockResolvedValue(null);

      await expect(
        service.listFiles('user-123', 'bad-test')
      ).rejects.toThrow(TestFileErrors.TEST_NOT_FOUND);
    });
  });

  describe('deleteFile', () => {
    it('should delete a file successfully', async () => {
      await service.deleteFile('user-123', 'file-123');

      expect(mockFileRepo.findByIdAndUser).toHaveBeenCalledWith('file-123', 'user-123');
      expect(mockFileRepo.delete).toHaveBeenCalledWith('file-123', 'user-123');
    });

    it('should throw NOT_FOUND when file does not exist', async () => {
      mockFileRepo.findByIdAndUser.mockResolvedValue(null);

      await expect(
        service.deleteFile('user-123', 'bad-file')
      ).rejects.toThrow(TestFileErrors.NOT_FOUND);
    });
  });

  describe('getTestFilesDir', () => {
    it('should return the correct path', () => {
      const dir = service.getTestFilesDir('test-123');
      expect(dir).toContain('test-123');
    });
  });

  describe('TestFileError', () => {
    it('should have correct properties', () => {
      const error = new TestFileError('Test message', 'TEST_CODE', 422);
      expect(error.message).toBe('Test message');
      expect(error.code).toBe('TEST_CODE');
      expect(error.statusCode).toBe(422);
      expect(error.name).toBe('TestFileError');
    });
  });
});
