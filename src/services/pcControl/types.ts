import type { KitsuEmotion, PcRiskLevel } from '../../types/kitsu.ts';

export interface PcToolContext {
  approvedFolders: string[];
  allowScreenVisionUpload: boolean;
  source: 'voice' | 'chat' | 'ui';
  signal: AbortSignal;
}

export interface PcToolExecutionOutcome {
  ok: boolean;
  resultSummary: string;
  bengaliResponse: string;
  emotion: KitsuEmotion;
  data?: Record<string, unknown>;
  error?: string;
}

export interface PcToolDefinition {
  name: string;
  intent: string;
  description: string;
  riskLevel: PcRiskLevel;
  confirmPromptBangla?: (params: Record<string, unknown>) => string;
  validate: (params: Record<string, unknown>) => {
    valid: boolean;
    normalized: Record<string, unknown>;
    errorBangla?: string;
  };
  execute: (
    params: Record<string, unknown>,
    ctx: PcToolContext
  ) => Promise<PcToolExecutionOutcome>;
}

export interface PendingPcConfirmation {
  id: string;
  actionId: string;
  toolName: string;
  intent: string;
  riskLevel: PcRiskLevel;
  parameters: Record<string, unknown>;
  confirmPromptBangla: string;
  source: 'voice' | 'chat' | 'ui';
  createdAt: number;
  expiresAt: number;
}

export interface ParsedIntentDecision {
  kind: 'tool' | 'clarification' | 'unsupported';
  toolName?: string;
  intent: string;
  parameters: Record<string, unknown>;
  riskLevel: PcRiskLevel;
  confidence: number;
  usedAiRouter: boolean;
  clarificationBangla?: string;
  emotion: KitsuEmotion;
}
