# Storage Architecture — RustFS + S3

> **Video, Screenshot, and Recording Storage with S3-Compatible Object Storage**  
> **Last Updated:** March 2026

## Overview

SaveAction uses **RustFS** as the default self-hosted object storage for videos, screenshots, and recording files. RustFS is a high-performance, S3-compatible object storage system built in Rust, licensed under **Apache 2.0**.

All storage access goes through the standard **S3 API** via `@aws-sdk/client-s3`, making it trivial to swap between RustFS (self-hosted) and AWS S3 / Cloudflare R2 (cloud) by changing environment variables.

For local development without Docker, a filesystem-based provider (`local`) is available as the default.

## Why RustFS

| Criteria | RustFS |
|----------|--------|
| **License** | Apache 2.0 — no conflicts with SaveAction's BSL license |
| **S3 Compatibility** | Full S3 API support |
| **Performance** | 2.3x faster than MinIO on small object payloads |
| **Language** | Rust — memory safe, no GC pauses |
| **Kubernetes** | Official Helm charts included |
| **Web Console** | Built-in UI on port 9001 |
| **Docker** | Official image: `rustfs/rustfs:latest` |
| **Community** | 22k+ stars, 110+ contributors, actively maintained |

### Why Not MinIO?

MinIO archived their open-source repository and dropped community support. RustFS is the direct replacement — same port layout (9000/9001), same S3 API, better performance, permissive license.

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│                   SaveAction Platform                     │
│                                                           │
│  ┌─────────────┐    ┌──────────────┐                     │
│  │  API Server  │    │    Worker    │                     │
│  │  (Fastify)   │    │ (Playwright) │                     │
│  └──────┬───────┘    └──────┬───────┘                     │
│         │                   │                              │
│         │  @aws-sdk/client-s3 (Apache 2.0)                │
│         │                   │                              │
│         └─────────┬─────────┘                              │
│                   │                                        │
│                   ▼                                        │
│         ┌─────────────────┐                                │
│         │  StorageService  │                                │
│         │   (interface)    │                                │
│         └────────┬────────┘                                │
│                  │                                         │
│        ┌─────────┼──────────┐                              │
│        ▼                    ▼                              │
│  ┌───────────┐      ┌─────────────┐                       │
│  │   Local    │      │  S3Storage  │                       │
│  │  Storage   │      │             │                       │
│  │ (dev only) │      │  ┌───────┐  │                       │
│  └───────────┘      │  │RustFS │  │  ← Self-hosted        │
│                     │  ├───────┤  │                       │
│                     │  │AWS S3 │  │  ← Cloud              │
│                     │  ├───────┤  │                       │
│                     │  │  R2   │  │  ← Cloudflare         │
│                     │  └───────┘  │                       │
│                     └─────────────┘                       │
└──────────────────────────────────────────────────────────┘
```

## Storage Providers

### 1. Local Filesystem (Development Default)

For bare-metal local development without Docker. Files stored in `./storage/`.

```env
STORAGE_PROVIDER=local
VIDEO_STORAGE_PATH=./storage/videos
SCREENSHOT_STORAGE_PATH=./storage/screenshots
```

### 2. RustFS (Self-Hosted / Docker / Kubernetes)

Default for Docker Compose and Kubernetes deployments.

```env
STORAGE_PROVIDER=s3
S3_ENDPOINT=http://rustfs:9000
S3_BUCKET=saveaction
S3_ACCESS_KEY=rustfsadmin
S3_SECRET_KEY=rustfsadmin
S3_REGION=us-east-1
S3_FORCE_PATH_STYLE=true
```

### 3. AWS S3 (Cloud Production)

For cloud deployments using AWS infrastructure.

```env
STORAGE_PROVIDER=s3
S3_BUCKET=saveaction-prod
S3_ACCESS_KEY=AKIA...
S3_SECRET_KEY=...
S3_REGION=us-east-1
# S3_ENDPOINT omitted — uses AWS default
# S3_FORCE_PATH_STYLE omitted — defaults to false
```

### 4. Cloudflare R2 (Cloud Alternative)

S3-compatible with zero egress fees.

```env
STORAGE_PROVIDER=s3
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
S3_BUCKET=saveaction
S3_ACCESS_KEY=...
S3_SECRET_KEY=...
S3_REGION=auto
S3_FORCE_PATH_STYLE=true
```

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `STORAGE_PROVIDER` | No | `local` | `local` or `s3` |
| `VIDEO_STORAGE_PATH` | When local | `./storage/videos` | Local video directory |
| `SCREENSHOT_STORAGE_PATH` | When local | `./storage/screenshots` | Local screenshot directory |
| `S3_ENDPOINT` | When S3 + self-hosted | — | RustFS/custom endpoint URL |
| `S3_BUCKET` | When S3 | — | Bucket name |
| `S3_ACCESS_KEY` | When S3 | — | Access key ID |
| `S3_SECRET_KEY` | When S3 | — | Secret access key |
| `S3_REGION` | When S3 | `us-east-1` | AWS region or `auto` |
| `S3_FORCE_PATH_STYLE` | No | `false` | `true` for RustFS/self-hosted |

## File Naming Convention

| Type | Pattern | Example |
|------|---------|---------|
| Video | `videos/run-{runId}.webm` | `videos/run-abc123.webm` |
| Screenshot | `screenshots/run-{runId}-{step}.png` | `screenshots/run-abc123-1.png` |

### Bucket Structure (S3 Provider)

```
saveaction/                    # Bucket
├── videos/
│   ├── run-abc123.webm
│   ├── run-def456.webm
│   └── run-ghi789.mp4
├── screenshots/
│   ├── run-abc123-1.png
│   ├── run-abc123-2.png
│   └── run-def456-1.jpg
└── recordings/
    ├── rec-abc123.json
    └── rec-def456.json
```

## Docker Compose

RustFS runs as a service alongside PostgreSQL and Redis:

```yaml
services:
  rustfs:
    image: rustfs/rustfs:latest
    restart: unless-stopped
    ports:
      - "9000:9000"   # S3 API
      - "9001:9001"   # Web Console
    environment:
      RUSTFS_ROOT_USER: ${RUSTFS_ACCESS_KEY:-rustfsadmin}
      RUSTFS_ROOT_PASSWORD: ${RUSTFS_SECRET_KEY:-rustfsadmin}
    volumes:
      - rustfs-data:/data
      - rustfs-logs:/logs
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:9000/minio/health/live"]
      interval: 15s
      timeout: 5s
      retries: 3

volumes:
  rustfs-data:
    driver: local
  rustfs-logs:
    driver: local
```

**Console access:** Open `http://localhost:9001` in your browser (credentials: `rustfsadmin` / `rustfsadmin`).

## Kubernetes

RustFS provides official Helm charts:

```bash
helm repo add rustfs https://charts.rustfs.com
helm install rustfs rustfs/rustfs \
  --namespace saveaction \
  --set replicas=4 \
  --set persistence.size=50Gi \
  --set rootUser=rustfsadmin \
  --set rootPassword=<secure-password>
```

This solves the multi-pod storage problem — all API and Worker pods read/write the same RustFS cluster over the S3 API instead of local filesystem volumes.

## StorageService Interface

```typescript
interface StorageService {
  upload(key: string, data: Buffer | Readable, contentType: string): Promise<void>;
  download(key: string): Promise<Buffer>;
  getStream(key: string): Promise<Readable>;
  getSignedUrl(key: string, expiresIn?: number): Promise<string>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}
```

## Automatic Cleanup

Background jobs automatically delete old files to prevent storage exhaustion.

### Cleanup Schedule

| Job | Schedule | Retention | Cron Expression |
|-----|----------|-----------|-----------------|
| Old Videos | Daily 3:00 AM | 30 days | `0 3 * * *` |
| Old Screenshots | Daily 3:30 AM | 30 days | `30 3 * * *` |
| Orphaned Runs | Hourly | 10 minutes | `0 * * * *` |

### Cleanup Behavior

1. **File Age Check**: Files older than retention period are candidates for deletion
2. **Active Run Protection**: Files associated with currently running tests are never deleted
3. **Orphan Detection**: Files without matching database records are cleaned up
4. **Error Handling**: Individual file errors don't stop the cleanup job
5. **Provider Agnostic**: Cleanup works with both local and S3 storage via `StorageService`

### Supported File Types

| Type | Extensions |
|------|------------|
| Videos | `.webm`, `.mp4` |
| Screenshots | `.png`, `.jpg`, `.jpeg` |

## Manual Cleanup

Trigger cleanup jobs manually via BullMQ:

```typescript
await jobQueueManager.addJob('cleanup', {
  cleanupType: 'old-videos',
  maxAgeDays: 7,
  createdAt: new Date().toISOString(),
});
```

## Monitoring Storage

### Health Endpoint

The `/health` endpoint includes storage accessibility check:

```json
{
  "status": "healthy",
  "checks": {
    "storage": "ok"
  }
}
```

### Disk Usage (Local Provider)

```bash
du -sh ./storage/videos
du -sh ./storage/screenshots
find ./storage -type f | wc -l
```

### Bucket Usage (S3 Provider / RustFS Console)

Use the RustFS web console at `http://localhost:9001` or the AWS CLI:

```bash
aws --endpoint-url http://localhost:9000 s3 ls s3://saveaction/ --recursive --summarize
```

## Storage Estimates

| Scenario | Videos/Day | Screenshots/Day | Daily Storage | Monthly Storage |
|----------|------------|-----------------|---------------|-----------------|
| Small Team | 10 | 50 | ~200 MB | ~6 GB |
| Medium Team | 50 | 250 | ~1 GB | ~30 GB |
| Enterprise | 500 | 2500 | ~10 GB | ~300 GB |

**Assumptions:**
- Average video: ~20 MB (60 seconds)
- Average screenshot: ~500 KB

## Migration from Local to S3

Existing local files can be migrated to RustFS/S3:

1. Start RustFS container
2. Create the `saveaction` bucket (via console at `http://localhost:9001`)
3. Upload existing files:
   ```bash
   aws --endpoint-url http://localhost:9000 s3 sync ./storage/ s3://saveaction/
   ```
4. Set `STORAGE_PROVIDER=s3` with RustFS credentials
5. Restart API and Worker
6. Verify files accessible, then remove old `storage-data` Docker volume

## Dependencies

| Package | License | Purpose |
|---------|---------|---------|
| `@aws-sdk/client-s3` | Apache 2.0 | S3 API client |
| `@aws-sdk/s3-request-presigner` | Apache 2.0 | Pre-signed URL generation |

No RustFS-specific dependencies. The standard AWS SDK works with any S3-compatible service.
