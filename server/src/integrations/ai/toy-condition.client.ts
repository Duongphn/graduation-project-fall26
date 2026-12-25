import { z } from 'zod';

import {
  TOY_CONDITION_LABELS,
  type ToyConditionImage,
  type ToyConditionPrediction,
  type ToyConditionPredictor,
  UnreadableToyImageError,
} from '../../interfaces/toy-condition.ports.js';

const predictionSchema = z.object({
  label: z.enum(TOY_CONDITION_LABELS),
  confidence: z.number().min(0).max(1),
  image_problem: z.enum(['dark', 'blurry']).nullish(),
});

interface ToyConditionClientOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
}

/** Gọi POST /predict của condition-service (FastAPI, model ONNX). */
export class ToyConditionClient implements ToyConditionPredictor {
  public constructor(private readonly options: ToyConditionClientOptions) {}

  public async predict(image: ToyConditionImage): Promise<ToyConditionPrediction> {
    const { baseUrl, apiKey, timeoutMs } = this.options;
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(image.buffer)], { type: image.mimeType }), 'image');

    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/predict`, {
      method: 'POST',
      body: form,
      headers: apiKey ? { 'X-API-Key': apiKey } : {},
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    if (response.status === 400 || response.status === 413) throw new UnreadableToyImageError();
    if (!response.ok) throw new Error(`condition-service answered ${response.status}`);
    const { label, confidence, image_problem } = predictionSchema.parse(await response.json());
    return { label, confidence, imageProblem: image_problem ?? null };
  }
}
