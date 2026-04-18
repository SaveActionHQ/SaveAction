import { eq } from 'drizzle-orm';
import { extensionAuthSessions, type ExtensionAuthSession } from '../db/schema/extension-auth.js';
import type { Database } from '../db/index.js';

export interface ExtensionAuthSessionCreateData {
  sessionId: string;
  source: string;
  verificationCode: string;
  expiresAt: Date;
}

export interface ExtensionAuthSessionUpdateData {
  status?: ExtensionAuthSession['status'];
  approvedByUserId?: string | null;
  approvedAt?: Date | null;
  cancelledAt?: Date | null;
  revokedAt?: Date | null;
  expiresAt?: Date;
  refreshTokenExpiresAt?: Date | null;
  tokenVersion?: number;
}

export type SafeExtensionAuthSession = ExtensionAuthSession;

export class ExtensionAuthRepository {
  constructor(private readonly db: Database) {}

  async create(data: ExtensionAuthSessionCreateData): Promise<SafeExtensionAuthSession> {
    const [session] = await this.db
      .insert(extensionAuthSessions)
      .values({
        sessionId: data.sessionId,
        source: data.source,
        verificationCode: data.verificationCode,
        expiresAt: data.expiresAt,
      })
      .returning();

    return session;
  }

  async findBySessionId(sessionId: string): Promise<SafeExtensionAuthSession | null> {
    const [session] = await this.db
      .select()
      .from(extensionAuthSessions)
      .where(eq(extensionAuthSessions.sessionId, sessionId))
      .limit(1);

    return session ?? null;
  }

  async updateBySessionId(
    sessionId: string,
    data: ExtensionAuthSessionUpdateData
  ): Promise<SafeExtensionAuthSession | null> {
    const [session] = await this.db
      .update(extensionAuthSessions)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(eq(extensionAuthSessions.sessionId, sessionId))
      .returning();

    return session ?? null;
  }
}
