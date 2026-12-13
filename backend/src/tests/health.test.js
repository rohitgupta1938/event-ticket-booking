import { describe, expect, it } from '@jest/globals';
import request from 'supertest';
import app from '../app.js';
import env from '../config/env.js';

describe('Express Backend Server', () => {
  describe('Environment Configuration', () => {
    it('loads PORT and CLIENT_URL configuration', () => {
      expect(typeof env.port).toBe('number');
      expect(env.port).toBeGreaterThan(0);
      expect(env.clientUrl).toBe(process.env.CLIENT_URL || 'http://localhost:5173');
    });
  });

  describe('GET /api/health', () => {
    it('returns 200 with health status payload', async () => {
      const response = await request(app).get('/api/health');

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toMatch(/application\/json/);
      expect(response.body.status).toBe('ok');
      expect(response.body.environment).toBe(env.nodeEnv);
      expect(Number.isNaN(Date.parse(response.body.timestamp))).toBe(false);
    });

    it('sets CORS headers for allowed CLIENT_URL origin', async () => {
      const response = await request(app)
        .get('/api/health')
        .set('Origin', env.clientUrl);

      expect(response.status).toBe(200);
      expect(response.headers['access-control-allow-origin']).toBe(env.clientUrl);
      expect(response.headers['access-control-allow-credentials']).toBe('true');
    });

    it('does not expose Access-Control-Allow-Origin for disallowed origins', async () => {
      const response = await request(app)
        .get('/api/health')
        .set('Origin', 'http://unauthorized.example.com');

      expect(response.status).toBe(200);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('Middleware & Centralized Error Handling', () => {
    it('returns 404 JSON error for unknown routes', async () => {
      const response = await request(app).get('/api/non-existent');

      expect(response.status).toBe(404);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/Route not found/i);
    });

    it('returns 400 JSON error when express.json() receives malformed JSON', async () => {
      const response = await request(app)
        .post('/api/health')
        .set('Content-Type', 'application/json')
        .send('{"invalid": json}');

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toBeTruthy();
    });
  });
});
