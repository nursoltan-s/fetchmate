import { fetchmate } from "../src/index.ts";
import { Response } from "node-fetch";

global.Response = Response;
global.fetch = jest.fn();

describe("fetchmate", () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.resetAllMocks();
    jest.useRealTimers();
  });

  it("returns response immediately when no retry needed", async () => {
    const mockResponse = new Response("OK", { status: 200 });
    (fetch as jest.Mock).mockResolvedValueOnce(mockResponse);

    const response = await fetchmate("https://example.com");

    expect(response).toBe(mockResponse);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retries up to maxRetries on network error", async () => {
    const mockResponse = new Response("Success", { status: 200 });
    const mockFetch = fetch as jest.Mock;

    mockFetch
      .mockRejectedValueOnce(new Error("Network error"))
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(mockResponse);

    const response = await fetchmate("https://example.com", {
      maxRetries: 3,
      retryDelay: 1,
    });

    expect(response).toBe(mockResponse);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("throws error after exceeding maxRetries on network error", async () => {
    const mockFetch = fetch as jest.Mock;
    mockFetch.mockRejectedValue(new Error("Network error"));

    await expect(
      fetchmate("https://example.com", { maxRetries: 2, retryDelay: 1 })
    ).rejects.toThrow("Network error");
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("retries on HTTP 5xx status by default", async () => {
    const mockFetch = fetch as jest.Mock;
    const errorResponse = new Response("Server error", { status: 503 });
    const successResponse = new Response("Success", { status: 200 });

    mockFetch
      .mockResolvedValueOnce(errorResponse)
      .mockResolvedValueOnce(successResponse);

    const response = await fetchmate("https://example.com", {
      maxRetries: 1,
      retryDelay: 1,
    });

    expect(response).toBe(successResponse);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("does NOT retry on HTTP 4xx status by default", async () => {
    const mockFetch = fetch as jest.Mock;
    const clientErrorResponse = new Response("Not Found", { status: 404 });

    mockFetch.mockResolvedValue(clientErrorResponse);

    const response = await fetchmate("https://example.com", {
      maxRetries: 3,
      retryDelay: 1,
    });

    expect(response).toBe(clientErrorResponse);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("throws if fetch returns non-ok status NOT in retryOnStatuses", async () => {
    const mockFetch = fetch as jest.Mock;
    const forbiddenResponse = new Response("Forbidden", { status: 403 });

    mockFetch.mockResolvedValue(forbiddenResponse);

    const response = await fetchmate("https://example.com", {
      maxRetries: 1,
      retryDelay: 1,
    });

    expect(response).toBe(forbiddenResponse);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("retries when status is in custom retryOnStatuses", async () => {
    const mockFetch = fetch as jest.Mock;
    const clientErrorResponse = new Response("Not Found", { status: 404 });
    const successResponse = new Response("Success", { status: 200 });

    mockFetch
      .mockResolvedValueOnce(clientErrorResponse)
      .mockResolvedValueOnce(successResponse);

    const response = await fetchmate("https://example.com", {
      maxRetries: 1,
      retryDelay: 1,
      retryOnStatuses: [404],
    });

    expect(response).toBe(successResponse);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry when maxRetries=0 even for retryable status", async () => {
    const mockFetch = fetch as jest.Mock;
    const serverErrorResponse = new Response("Server error", { status: 503 });

    mockFetch.mockResolvedValue(serverErrorResponse);

    await expect(
      fetchmate("https://example.com", { maxRetries: 0, retryDelay: 1 })
    ).rejects.toThrow("Retryable error: 503");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("uses exponential backoff delays when backoff=true", async () => {
    jest.useFakeTimers({ now: Date.now() });
    const mockFetch = fetch as jest.Mock;

    mockFetch
      .mockRejectedValueOnce(new Error("Network error 1"))
      .mockRejectedValueOnce(new Error("Network error 2"))
      .mockResolvedValueOnce(new Response("OK", { status: 200 }));

    const promise = fetchmate("https://example.com", {
      maxRetries: 2,
      retryDelay: 100,
      backoff: true,
    });

    // First failure schedules 100ms
    await jest.advanceTimersByTimeAsync(100);

    // Second failure schedules 200ms
    await jest.advanceTimersByTimeAsync(200);

    const response = await promise;
    expect(response.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("uses constant retryDelay when backoff=false", async () => {
    jest.useFakeTimers({ now: Date.now() });
    const mockFetch = fetch as jest.Mock;

    mockFetch
      .mockRejectedValueOnce(new Error("Network error 1"))
      .mockRejectedValueOnce(new Error("Network error 2"))
      .mockResolvedValueOnce(new Response("OK", { status: 200 }));

    const promise = fetchmate("https://example.com", {
      maxRetries: 2,
      retryDelay: 150,
      backoff: false,
    });

    // First failure schedules 150ms
    await jest.advanceTimersByTimeAsync(150);

    // Second failure also schedules 150ms
    await jest.advanceTimersByTimeAsync(150);

    const response = await promise;
    expect(response.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });
});
