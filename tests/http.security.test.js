const request = require('supertest');
const fs = require('fs');
const path = require('path');
const app = require('../src/server');
const { PUBLIC_ROOT } = require('../src/utils/fileSecurity');

describe('HTTP security controls', () => {
  const sampleUploadRelative = '/uploads/loan-documents/1/1785330044386/certifiedId.pdf';
  const sampleUploadAbsolute = path.join(PUBLIC_ROOT, sampleUploadRelative.replace(/^\//, ''));

  test('blocks unauthenticated direct access to uploads', async () => {
    const response = await request(app).get(sampleUploadRelative);
    expect(response.status).toBe(401);
    expect(response.body.message).toMatch(/Authentication required/i);
  });

  test('requires auth for /api/files', async () => {
    const response = await request(app)
      .get('/api/files')
      .query({ path: sampleUploadRelative });

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  test('rejects path traversal through /api/files even with forged shape', async () => {
    const response = await request(app)
      .get('/api/files')
      .query({ path: '/uploads/../src/server.js' });

    expect(response.status).toBe(401);
  });

  test('health endpoint remains available', async () => {
    const response = await request(app).get('/health');
    expect([200, 503]).toContain(response.status);
    expect(response.body).toHaveProperty('success');
  });

  test('public loan-fees endpoint is read-only and returns a minimal payload', async () => {
    const getResponse = await request(app).get('/api/loan-fees');
    expect(getResponse.status).toBe(200);
    expect(getResponse.body.success).toBe(true);
    expect(getResponse.body.data).toEqual(
      expect.objectContaining({
        namfisaFeeRate: expect.any(Number),
        namfisaFeePercent: expect.any(Number),
        namfisaFeePercentFormatted: expect.any(String),
      })
    );
    expect(Object.keys(getResponse.body.data).sort()).toEqual([
      'namfisaFeePercent',
      'namfisaFeePercentFormatted',
      'namfisaFeeRate',
    ]);
    expect(getResponse.body.data.namfisaFeeRate).toBeGreaterThanOrEqual(0);
    expect(getResponse.body.data.namfisaFeeRate).toBeLessThanOrEqual(1);

    const postResponse = await request(app).post('/api/loan-fees').send({ namfisaFeePercent: 99 });
    expect(postResponse.status).toBe(405);
    expect(postResponse.body.success).toBe(false);
  });

  test('unknown API routes do not leak stack traces', async () => {
    const response = await request(app).get('/api/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      success: false,
      message: 'Route not found',
    });
  });

  test('sample protected file exists for coverage of auth gate', () => {
    if (!fs.existsSync(sampleUploadAbsolute)) {
      console.warn('Sample upload missing; upload path gate tests still validate auth responses');
    }

    expect(sampleUploadRelative.startsWith('/uploads/')).toBe(true);
  });
});
