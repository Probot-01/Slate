import type { ModelAdapter, ModelEvent } from '@slate/shared';

export interface GeminiConfig {
  model: string;
  effort?: 'low' | 'medium' | 'high';
  resolution?: number;
}

export class GeminiAdapter implements ModelAdapter {
  constructor(private config: GeminiConfig) {}

  async *call(
    request: { imageBase64: string; format: string; prompt: string; context: object },
    signal: AbortSignal
  ): AsyncGenerator<ModelEvent> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      yield { type: 'error', message: 'GEMINI_API_KEY is not set' };
      return;
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.config.model}:streamGenerateContent?alt=sse&key=${apiKey}`;

    const payload: any = {
      contents: [
        {
          role: "user",
          parts: [
            { text: request.prompt },
            {
              inlineData: {
                mimeType: `image/${request.format === 'jpg' ? 'jpeg' : request.format}`,
                data: request.imageBase64
              }
            }
          ]
        }
      ]
    };

    if (this.config.effort) {
      // Just passing it along in generationConfig for future-proofing
      payload.generationConfig = {
        // Not a standard generic parameter yet, but keeps it from being lost
        customEffort: this.config.effort 
      };
    }

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal 
      });

      if (!response.ok) {
        const err = await response.text();
        throw new Error(`Gemini API Error: ${response.status} - ${err}`);
      }

      if (!response.body) {
        throw new Error("No response body");
      }

      // TEMP DEBUG (step 3 — remove after usageMetadata shape confirmed for gemini-3.5-flash-lite)
      // Log the raw response headers so we can see what the API returns before streaming
      console.log('[geminiAdapter] response status:', response.status);

      // Convert body to async iterator if it's a stream
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let finalUsageMetadata: any = null;

      while (true) {
        if (signal.aborted) {
          throw new Error('aborted');
        }

        const { value, done } = await reader.read();
        
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.trim() === '') continue;
          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6);
            if (dataStr.trim() === '[DONE]') continue;

            let parsed: any;
            try {
              parsed = JSON.parse(dataStr);
            } catch (e) {
              continue;
            }

            if (parsed.candidates && parsed.candidates.length > 0) {
              const content = parsed.candidates[0].content;
              if (content && content.parts) {
                for (const part of content.parts) {
                  if (part.text) {
                    yield { type: 'content-delta', text: part.text };
                  }
                }
              }
            }

            if (parsed.usageMetadata) {
              finalUsageMetadata = parsed.usageMetadata;
            }
          }
        }
      }

      if (finalUsageMetadata) {
        // TEMP DEBUG — log raw usageMetadata shape so we can verify token-extraction logic
        // for gemini-3.5-flash-lite matches what gemini-2.5-flash-lite returned.
        // Remove this log once confirmed (step 4).
        console.log('[geminiAdapter] usageMetadata:', JSON.stringify(finalUsageMetadata, null, 2));

        const candidatesTokenCount = finalUsageMetadata.candidatesTokenCount || 0;
        const promptTokenCount = finalUsageMetadata.promptTokenCount || 0;
        const cacheRead = finalUsageMetadata.cachedContentTokenCount || 0;

        let inputImage = 0;
        let inputText = 0;
        let inputImageSource: "reported" | "estimated" = "reported";

        if (finalUsageMetadata.promptTokensDetails) {
          const details = finalUsageMetadata.promptTokensDetails;
          const imageDetail = details.find((d: any) => d.modality === 'IMAGE');
          const textDetail = details.find((d: any) => d.modality === 'TEXT');
          
          if (imageDetail) inputImage = imageDetail.tokenCount;
          if (textDetail) inputText = textDetail.tokenCount;
        } else {
          console.warn("usageMetadata.promptTokensDetails is absent, falling back to estimation.");
          
          const ctx = request.context as any;
          const origW = ctx?.cropBounds?.w || 1024;
          const origH = ctx?.cropBounds?.h || 1024;
          const resolution = this.config.resolution || 1024;
          
          const scale = resolution / Math.max(origW, origH);
          const finalW = origW * scale;
          const finalH = origH * scale;

          if (finalW <= 384 && finalH <= 384) {
            inputImage = 258;
          } else {
            const tilesX = Math.ceil(finalW / 768);
            const tilesY = Math.ceil(finalH / 768);
            inputImage = tilesX * tilesY * 258;
          }
          
          inputImageSource = "estimated";
          inputText = Math.max(0, promptTokenCount - inputImage);
        }

        yield {
          type: 'usage',
          inputText,
          inputImage,
          inputImageSource,
          output: candidatesTokenCount,
          reasoning: 0,
          cacheRead
        };
      }

      yield { type: 'done' };

    } catch (err: any) {
      if (err.name === 'AbortError' || err.message === 'aborted' || signal.aborted) {
        yield { type: 'error', message: 'aborted' };
      } else {
        yield { type: 'error', message: err.message || 'Unknown error' };
      }
    }
  }
}
