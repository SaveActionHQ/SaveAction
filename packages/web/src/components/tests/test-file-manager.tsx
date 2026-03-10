'use client';

import * as React from 'react';
import { Upload, Trash2, FileIcon, Loader2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, type TestFile } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * File info extracted from a recording's file-upload actions
 */
export interface RequiredFile {
  name: string;
  type: string;
  size: number;
}

interface TestFileManagerProps {
  /** Project ID for API calls */
  projectId: string;
  /** Test ID — null when test hasn't been created yet */
  testId: string | null;
  /** Required files detected from the recording */
  requiredFiles: RequiredFile[];
  /** Whether the form is disabled (e.g. during submission) */
  disabled?: boolean;
}

/**
 * Extract required files from recording data by scanning for file-upload actions
 */
export function extractRequiredFiles(
  recordingData: Record<string, unknown> | null | undefined
): RequiredFile[] {
  if (!recordingData) return [];
  const actions = recordingData.actions as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(actions)) return [];

  const fileMap = new Map<string, RequiredFile>();
  for (const action of actions) {
    if (action.type === 'file-upload') {
      const files = action.files as Array<{ name: string; type: string; size: number }> | undefined;
      if (Array.isArray(files)) {
        for (const f of files) {
          if (f.name && !fileMap.has(f.name)) {
            fileMap.set(f.name, {
              name: f.name,
              type: f.type || 'application/octet-stream',
              size: f.size || 0,
            });
          }
        }
      }
    }
  }
  return Array.from(fileMap.values());
}

function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
}

/**
 * Test File Manager component
 *
 * Displays files needed by file-upload actions in a recording.
 * When testId is available, allows uploading/deleting files via the API.
 * Follows the same Card pattern as the Variables section.
 */
export function TestFileManager({
  projectId,
  testId,
  requiredFiles,
  disabled = false,
}: TestFileManagerProps) {
  const [uploadedFiles, setUploadedFiles] = React.useState<TestFile[]>([]);
  const [isLoading, setIsLoading] = React.useState(false);
  const [uploading, setUploading] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const fileInputRefs = React.useRef<Record<string, HTMLInputElement | null>>({});

  // Load existing files when testId is available
  React.useEffect(() => {
    if (!testId) return;
    setIsLoading(true);
    api
      .listTestFiles(projectId, testId)
      .then(setUploadedFiles)
      .catch(() => setError('Failed to load test files'))
      .finally(() => setIsLoading(false));
  }, [projectId, testId]);

  const uploadedNames = new Set(uploadedFiles.map((f) => f.filename));
  const missingFiles = requiredFiles.filter((f) => !uploadedNames.has(f.name));

  const handleUpload = async (requiredFile: RequiredFile, file: File) => {
    if (!testId) return;
    setUploading(requiredFile.name);
    setError(null);
    try {
      const result = await api.uploadTestFile(projectId, testId, file, requiredFile.name);
      setUploadedFiles((prev) => {
        // Replace existing with same filename
        const filtered = prev.filter((f) => f.filename !== result.filename);
        return [...filtered, result];
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(null);
    }
  };

  const handleDelete = async (fileId: string) => {
    if (!testId) return;
    try {
      await api.deleteTestFile(projectId, testId, fileId);
      setUploadedFiles((prev) => prev.filter((f) => f.id !== fileId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  if (requiredFiles.length === 0) return null;

  const hasMissing = !testId || missingFiles.length > 0;

  return (
    <Card className={cn(hasMissing && testId ? 'border-amber-500' : '')}>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Upload className="h-4 w-4" />
          Test Files
          {hasMissing && testId && (
            <span className="flex items-center gap-1 text-xs font-normal text-amber-600">
              <AlertTriangle className="h-3.5 w-3.5" />
              {missingFiles.length} file{missingFiles.length !== 1 ? 's' : ''} needed
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          This recording contains file upload actions. Upload the needed files so
          they can be used during test execution.
        </p>

        {error && (
          <div className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">
            {error}
          </div>
        )}

        {!testId && (
          <div className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
            Save the test first, then upload files here.
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading files…
          </div>
        ) : (
          <div className="space-y-2">
            {requiredFiles.map((rf) => {
              const uploaded = uploadedFiles.find((f) => f.filename === rf.name);
              const isUploading = uploading === rf.name;

              return (
                <div
                  key={rf.name}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border p-3 transition-colors',
                    uploaded
                      ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/20'
                      : 'border-dashed'
                  )}
                >
                  <FileIcon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      uploaded ? 'text-emerald-600' : 'text-muted-foreground'
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{rf.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {rf.type}
                      {rf.size > 0 && ` · ${formatFileSize(rf.size)}`}
                      {uploaded && (
                        <>
                          {uploaded.originalName !== rf.name && (
                            <span className="ml-1.5" title={`Uploaded: ${uploaded.originalName}`}>
                              ({uploaded.originalName})
                            </span>
                          )}
                          <span className="text-emerald-600 ml-1.5">✓ Uploaded</span>
                        </>
                      )}
                    </p>
                  </div>
                  {testId && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {uploaded ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDelete(uploaded.id)}
                          disabled={disabled || isUploading}
                          title="Remove file"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                      <input
                        ref={(el) => { fileInputRefs.current[rf.name] = el; }}
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleUpload(rf, file);
                          e.target.value = '';
                        }}
                        disabled={disabled || isUploading}
                      />
                      <Button
                        type="button"
                        variant={uploaded ? 'outline' : 'default'}
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => fileInputRefs.current[rf.name]?.click()}
                        disabled={disabled || isUploading || !testId}
                      >
                        {isUploading ? (
                          <Loader2 className="h-3 w-3 animate-spin mr-1" />
                        ) : (
                          <Upload className="h-3 w-3 mr-1" />
                        )}
                        {uploaded ? 'Replace' : 'Upload'}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
