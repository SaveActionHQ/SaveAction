import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createSampleRecordingData,
  createTestApp,
  createUser,
  type TestApp,
} from './helpers/index.js';

describe('Extension Auth Integration', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  afterAll(async () => {
    await testApp.close();
  });

  async function login(email: string, password: string): Promise<string> {
    const response = await testApp.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'Content-Type': 'application/json' },
      payload: { email, password },
    });

    const body = JSON.parse(response.payload);
    return body.data.tokens.accessToken as string;
  }

  async function createOrganization(accessToken: string, name: string, slug: string) {
    const response = await testApp.app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      payload: { name, slug },
    });

    expect(response.statusCode).toBe(201);
    return JSON.parse(response.payload).data as { id: string; slug: string; name: string };
  }

  async function createProject(accessToken: string, orgId: string, name: string) {
    const response = await testApp.app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      payload: {
        name,
        orgId,
      },
    });

    expect(response.statusCode).toBe(201);
    return JSON.parse(response.payload).data as { id: string; orgId: string };
  }

  async function createSession() {
    const response = await testApp.app.inject({
      method: 'POST',
      url: '/api/v1/extension-auth/sessions',
      headers: { 'Content-Type': 'application/json' },
      payload: { source: 'browser-extension' },
    });

    expect(response.statusCode).toBe(201);
    return JSON.parse(response.payload).data as {
      sessionId: string;
      verificationCode: string;
      authorizeUrl: string;
      expiresAt: string;
      pollIntervalMs: number;
    };
  }

  describe('browser extension account flow', () => {
    it('should approve a session and allow extension tokens to use org and recording APIs', async () => {
      const user = await createUser({ email: 'extension-flow@example.com' });
      const accessToken = await login(user.email, user.plainPassword);
      const organization = await createOrganization(
        accessToken,
        'Extension Flow Org',
        'extension-flow-org'
      );
      const project = await createProject(accessToken, organization.id, 'Extension Flow Project');
      const session = await createSession();

      const pendingResponse = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/extension-auth/sessions/${session.sessionId}`,
      });

      expect(pendingResponse.statusCode).toBe(200);
      expect(JSON.parse(pendingResponse.payload).data.status).toBe('pending');

      const previewResponse = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/extension-auth/sessions/${session.sessionId}/approval`,
      });

      expect(previewResponse.statusCode).toBe(200);
      expect(JSON.parse(previewResponse.payload).data.verificationCode).toBe(
        session.verificationCode
      );

      const approvalResponse = await testApp.app.inject({
        method: 'POST',
        url: `/api/v1/extension-auth/sessions/${session.sessionId}/approve`,
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      expect(approvalResponse.statusCode).toBe(200);
      expect(JSON.parse(approvalResponse.payload).data.status).toBe('approved');

      const approvedResponse = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/extension-auth/sessions/${session.sessionId}`,
      });
      const approvedRetryResponse = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/extension-auth/sessions/${session.sessionId}`,
      });

      expect(approvedResponse.statusCode).toBe(200);
      const approvedBody = JSON.parse(approvedResponse.payload).data as {
        status: string;
        accessToken: string;
        refreshToken: string;
        accessTokenExpiresAt: string;
        account: { email: string };
      };
      const approvedRetryBody = JSON.parse(approvedRetryResponse.payload).data as {
        refreshToken: string;
      };

      expect(approvedBody.status).toBe('approved');
      expect(approvedBody.account.email).toBe(user.email);
      expect(approvedBody.refreshToken).toBe(approvedRetryBody.refreshToken);

      const workspacesResponse = await testApp.app.inject({
        method: 'GET',
        url: '/api/v1/workspaces',
        headers: {
          Authorization: `Bearer ${approvedBody.accessToken}`,
        },
      });

      expect(workspacesResponse.statusCode).toBe(200);
      const workspaces = JSON.parse(workspacesResponse.payload).data as Array<{
        id: string;
        orgId: string | null;
        type: 'personal' | 'organization';
      }>;
      expect(workspaces).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'personal', orgId: null, type: 'personal' }),
          expect.objectContaining({
            id: organization.id,
            orgId: organization.id,
            type: 'organization',
          }),
        ])
      );

      const orgsResponse = await testApp.app.inject({
        method: 'GET',
        url: '/api/v1/organizations',
        headers: {
          Authorization: `Bearer ${approvedBody.accessToken}`,
        },
      });

      expect(orgsResponse.statusCode).toBe(200);
      const organizations = JSON.parse(orgsResponse.payload).data as Array<{ id: string }>;
      expect(organizations.some((entry) => entry.id === organization.id)).toBe(true);

      const projectsResponse = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/projects?workspaceType=organization&organizationId=${organization.id}`,
        headers: {
          Authorization: `Bearer ${approvedBody.accessToken}`,
        },
      });

      expect(projectsResponse.statusCode).toBe(200);
      const projectsBody = JSON.parse(projectsResponse.payload);
      expect(projectsBody.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: project.id,
            orgId: organization.id,
            organizationId: organization.id,
          }),
        ])
      );

      const recordingResponse = await testApp.app.inject({
        method: 'POST',
        url: '/api/v1/recordings',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${approvedBody.accessToken}`,
        },
        payload: {
          projectId: project.id,
          name: 'Extension Uploaded Recording',
          tags: ['extension'],
          data: createSampleRecordingData(),
        },
      });

      expect(recordingResponse.statusCode).toBe(201);
      expect(JSON.parse(recordingResponse.payload).data.projectId).toBe(project.id);
    });

    it('should rotate refresh tokens and revoke them on logout', async () => {
      const user = await createUser({ email: 'extension-refresh@example.com' });
      const accessToken = await login(user.email, user.plainPassword);
      const session = await createSession();

      const approvalResponse = await testApp.app.inject({
        method: 'POST',
        url: `/api/v1/extension-auth/sessions/${session.sessionId}/approve`,
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      expect(approvalResponse.statusCode).toBe(200);

      const approvedResponse = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/extension-auth/sessions/${session.sessionId}`,
      });
      const approvedBody = JSON.parse(approvedResponse.payload).data as {
        accessToken: string;
        refreshToken: string;
      };

      const refreshResponse = await testApp.app.inject({
        method: 'POST',
        url: '/api/v1/extension-auth/sessions/refresh',
        headers: { 'Content-Type': 'application/json' },
        payload: {
          refreshToken: approvedBody.refreshToken,
        },
      });

      expect(refreshResponse.statusCode).toBe(200);
      const refreshBody = JSON.parse(refreshResponse.payload).data as { refreshToken: string };
      expect(refreshBody.refreshToken).not.toBe(approvedBody.refreshToken);

      const oldRefreshResponse = await testApp.app.inject({
        method: 'POST',
        url: '/api/v1/extension-auth/sessions/refresh',
        headers: { 'Content-Type': 'application/json' },
        payload: {
          refreshToken: approvedBody.refreshToken,
        },
      });

      expect(oldRefreshResponse.statusCode).toBe(401);

      const logoutResponse = await testApp.app.inject({
        method: 'POST',
        url: '/api/v1/extension-auth/logout',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${approvedBody.accessToken}`,
        },
        payload: {
          refreshToken: refreshBody.refreshToken,
        },
      });

      expect(logoutResponse.statusCode).toBe(200);

      const revokedRefreshResponse = await testApp.app.inject({
        method: 'POST',
        url: '/api/v1/extension-auth/sessions/refresh',
        headers: { 'Content-Type': 'application/json' },
        payload: {
          refreshToken: refreshBody.refreshToken,
        },
      });

      expect(revokedRefreshResponse.statusCode).toBe(401);
    });
  });
});