import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GeminiAdapter } from './geminiAdapter';

describe('GeminiAdapter', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, GEMINI_API_KEY: 'test_key' };
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it('maps content-deltas and usage correctly when promptTokensDetails is present', async () => {
    const adapter = new GeminiAdapter({ model: 'gemini-1.5-flash', resolution: 1024 });

    const sseResponse = `data: ${JSON.stringify({
      candidates: [{ content: { parts: [{ text: "Hello" }] } }]
    })}\n\n` + 
    `data: ${JSON.stringify({
      candidates: [{ content: { parts: [{ text: " World" }] } }],
      usageMetadata: {
        promptTokenCount: 300,
        candidatesTokenCount: 10,
        promptTokensDetails: [
          { modality: "TEXT", tokenCount: 50 },
          { modality: "IMAGE", tokenCount: 250 }
        ]
      }
    })}\n\n`;

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(sseResponse));
        controller.close();
      }
    });

    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      body: stream,
    } as any);

    const controller = new AbortController();
    const generator = adapter.call({
      imageBase64: 'base64',
      format: 'png',
      prompt: 'hi',
      context: {}
    }, controller.signal);

    const events = [];
    for await (const event of generator) {
      events.push(event);
    }

    expect(events.length).toBe(4); // 2 deltas, 1 usage, 1 done

    expect(events[0]).toEqual({ type: 'content-delta', text: 'Hello' });
    expect(events[1]).toEqual({ type: 'content-delta', text: ' World' });

    expect(events[2]).toEqual({
      type: 'usage',
      inputText: 50,
      inputImage: 250,
      inputImageSource: 'reported',
      output: 10,
      reasoning: 0,
      cacheRead: 0
    });

    expect(events[3]).toEqual({ type: 'done' });
  });

  it('uses fallback estimation for usage when promptTokensDetails is absent', async () => {
    const adapter = new GeminiAdapter({ model: 'gemini-1.5-flash', resolution: 768 });

    const sseResponse = `data: ${JSON.stringify({
      candidates: [],
      usageMetadata: {
        promptTokenCount: 1000,
        candidatesTokenCount: 5
      }
    })}\n\n`;

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(sseResponse));
        controller.close();
      }
    });

    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      body: stream,
    } as any);

    const controller = new AbortController();
    const generator = adapter.call({
      imageBase64: 'base64',
      format: 'png',
      prompt: 'hi',
      // Provide a context with cropBounds that implies an aspect ratio.
      // E.g., 2000x1000. It scales so longest edge is 768. 
      // 2000 -> 768. 1000 -> 384. 
      // width=768 (ceil(1) = 1 tile), height=384 (ceil(0.5) = 1 tile). Total 1 tile = 258 tokens.
      context: { cropBounds: { w: 2000, h: 1000 } }
    }, controller.signal);

    const events = [];
    for await (const event of generator) {
      events.push(event);
    }

    expect(events[0]).toMatchObject({
      type: 'usage',
      inputImage: 258,
      inputImageSource: 'estimated',
      inputText: 1000 - 258
    });
  });

  it('stops reading stream and emits error if aborted', async () => {
    const adapter = new GeminiAdapter({ model: 'gemini-1.5-flash', resolution: 1024 });

    let readCallCount = 0;
    
    // Create a mock reader that never resolves until aborted
    const mockReader = {
      read: vi.fn().mockImplementation(() => {
        readCallCount++;
        return new Promise((resolve, reject) => {
          if (controller.signal.aborted) {
            return reject(new Error('aborted'));
          }
          controller.signal.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        });
      })
    };

    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      body: { getReader: () => mockReader },
    } as any);

    const controller = new AbortController();
    const generator = adapter.call({
      imageBase64: 'base64',
      format: 'png',
      prompt: 'hi',
      context: {}
    }, controller.signal);

    // Start consuming
    const generatorPromise = generator.next();

    // Give it a moment to start the fetch and enter the read loop
    await new Promise(r => setTimeout(r, 10));

    // Now abort
    controller.abort();

    // Verify the generator throws/yields aborted error
    const result = await generatorPromise;
    expect(result.value).toEqual({ type: 'error', message: 'aborted' });

    const initialReadCount = readCallCount;

    // Call it again to be sure it doesn't keep reading
    await generator.next();

    // The stream read call count should not increment after abort
    expect(readCallCount).toBe(initialReadCount);
  });
});
