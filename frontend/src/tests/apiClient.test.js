import { describe, expect, it, vi } from 'vitest';
import apiClient, { API_BASE_URL, getHealthStatus } from '../services/apiClient.js';

describe('apiClient service', () => {
  it('configures Axios instance with baseURL and JSON header', () => {
    expect(apiClient.defaults.baseURL).toBe(API_BASE_URL);
    expect(apiClient.defaults.headers['Content-Type']).toBe('application/json');
  });

  it('getHealthStatus fetches /health via Axios and returns response data', async () => {
    const mockData = { status: 'ok' };
    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: mockData });

    const result = await getHealthStatus();

    expect(getSpy).toHaveBeenCalledWith('/health');
    expect(result).toEqual(mockData);

    getSpy.mockRestore();
  });
});
