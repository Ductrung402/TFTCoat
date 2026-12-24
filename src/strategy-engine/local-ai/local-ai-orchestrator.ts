import type { AiInferenceMode } from '@core/schemas';
import { evaluateTempoAdvisor, type MatchFeatureVector } from '../ai-features';
import { PlaceholderLocalOnnxProvider } from './placeholder-onnx-provider';
import {
  LocalGameplanOutputSchema,
  type ILocalGameplanModel,
  type LocalGameplanOutput,
} from './types';

export class LocalAiOrchestrator {
  constructor(
    private readonly model: ILocalGameplanModel = new PlaceholderLocalOnnxProvider(),
  ) {}

  getModel(): ILocalGameplanModel {
    return this.model;
  }

  evaluate(
    features: MatchFeatureVector,
    mode: AiInferenceMode = 'heuristic-only',
  ): LocalGameplanOutput {
    const tempo = evaluateTempoAdvisor(features);
    const heuristicOutput: LocalGameplanOutput = {
      gameplan: tempo.gameplan,
      probabilities: tempo.probabilities,
      targetGoldFloor: tempo.targetGoldFloor,
      riskScore: tempo.riskScore,
      topPivotComps: features.compCandidates.map((c) => ({
        compId: c.compId,
        score: c.score,
      })),
      source: 'heuristic-fallback',
      reasons: tempo.reasons,
    };

    if (mode === 'heuristic-only') {
      return heuristicOutput;
    }

    let onnxOutput: LocalGameplanOutput | null = null;
    try {
      onnxOutput = this.model.predict(features);
    } catch {
      onnxOutput = null;
    }

    if (mode === 'shadow-compare') {
      if (!onnxOutput) return heuristicOutput;
      return {
        ...heuristicOutput,
        shadowComparison: {
          onnxGameplan: onnxOutput.gameplan,
          heuristicGameplan: heuristicOutput.gameplan,
          agreed: onnxOutput.gameplan === heuristicOutput.gameplan,
        },
      };
    }

    // 'hybrid-dual-ai' or 'onnx-primary': use ONNX output if available & valid, otherwise fallback seamlessly
    if (onnxOutput) {
      const parsed = LocalGameplanOutputSchema.safeParse({
        ...onnxOutput,
        source: 'onnx-local',
      });
      if (parsed.success) {
        return parsed.data;
      }
    }

    return heuristicOutput;
  }
}
