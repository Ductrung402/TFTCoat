import { FEATURE_NAMES_V1_1, FEATURE_SCHEMA_VERSION, type MatchFeatureVector } from '../ai-features';
import type { ILocalGameplanModel, LocalGameplanOutput, LocalModelReadiness } from './types';

export const LOCAL_AI_MODEL_PATHS = {
  gameplan: 'models/tft_gameplan.onnx',
  pivot: 'models/tft_pivot.onnx',
} as const;

/**
 * Placeholder ONNX Local Policy Provider (CPUExecutionProvider, intra_op_num_threads=2).
 * Keeps runtime inference empty until trained models `models/tft_gameplan.onnx` and
 * `models/tft_pivot.onnx` are placed in modelsDir.
 */
export class PlaceholderLocalOnnxProvider implements ILocalGameplanModel {
  constructor(
    private readonly modelPaths: { gameplan: string; pivot: string } = { ...LOCAL_AI_MODEL_PATHS },
  ) {}

  getStatus(): LocalModelReadiness {
    return {
      ready: false,
      reason: 'model_not_loaded',
      schemaVersion: FEATURE_SCHEMA_VERSION,
      featureCount: FEATURE_NAMES_V1_1.length as 24,
      modelPaths: this.modelPaths,
    };
  }

  predict(_features: MatchFeatureVector): LocalGameplanOutput | null {
    // Model weights intentionally left blank until Colab A100 bundle is exported;
    // LocalAiOrchestrator falls back cleanly to Heuristic Engine (evaluateTempoAdvisor + flex-engine).
    return null;
  }
}
