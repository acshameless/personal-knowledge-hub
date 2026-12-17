import type { DataPolicy, PolicyOperation } from '@pkh/domain';

export class PolicyViolationError extends Error {
  readonly code = 'POLICY_VIOLATION';
  constructor(
    public readonly policyId: string,
    public readonly operation: PolicyOperation,
    message?: string
  ) {
    super(
      message ??
        `Operation "${operation}" is prohibited by policy "${policyId}".`
    );
    this.name = 'PolicyViolationError';
  }
}

export interface PolicyDecision {
  allowed: boolean;
  policyId: string;
  operation: PolicyOperation;
  reason: string;
}

/**
 * Standard personal web / archive / X content policy.
 * Training is ALWAYS prohibited by default.
 */
export const STANDARD_PERSONAL_POLICY: DataPolicy = {
  policyId: 'standard_personal_v1',
  allowedOperations: [
    'store_original',
    'remote_storage',
    'local_processing',
    'cloud_processing',
    'summarize',
    'embedding',
    'rag',
    'export',
    'mcp_read',
  ],
  prohibitedOperations: ['training'],
  attributionRequired: true,
  requiresUserConsent: false,
};

/**
 * WeRead Official Agent API Policy (Tencent WeRead User Agreement §6.4).
 * Strictly blocks embedding, RAG, model training, and cloud AI processing.
 * Permits only user-authorized read/lookup with attribution.
 */
export const WEREAD_OFFICIAL_AGENT_POLICY: DataPolicy = {
  policyId: 'weread_official_agent_v1',
  allowedOperations: ['local_processing', 'mcp_read'],
  prohibitedOperations: [
    'embedding',
    'rag',
    'training',
    'summarize',
    'cloud_processing',
    'remote_storage',
  ],
  retentionPolicy: 'user_authorized_session_only',
  attributionRequired: true,
  requiresUserConsent: true,
};

/**
 * Strict local-only policy for sensitive personal documents.
 */
export const STRICT_LOCAL_ONLY_POLICY: DataPolicy = {
  policyId: 'strict_local_only_v1',
  allowedOperations: ['store_original', 'local_processing', 'export'],
  prohibitedOperations: [
    'remote_storage',
    'cloud_processing',
    'training',
    'mcp_read',
  ],
  attributionRequired: true,
  requiresUserConsent: true,
};

/**
 * Default-Deny Policy Evaluator:
 * 1. Explicit prohibition ALWAYS wins over allow list.
 * 2. Model training is globally denied unless explicitly overridden (and never allowed in PKH presets).
 * 3. Any operation not explicitly listed in allowedOperations is DENIED by default.
 */
export function evaluatePolicy(
  policy: DataPolicy,
  operation: PolicyOperation
): PolicyDecision {
  if (policy.prohibitedOperations.includes(operation)) {
    return {
      allowed: false,
      policyId: policy.policyId,
      operation,
      reason: `Explicitly prohibited by policy ${policy.policyId}.`,
    };
  }

  if (!policy.allowedOperations.includes(operation)) {
    return {
      allowed: false,
      policyId: policy.policyId,
      operation,
      reason: `Default-deny: "${operation}" is not in allowedOperations for ${policy.policyId}.`,
    };
  }

  return {
    allowed: true,
    policyId: policy.policyId,
    operation,
    reason: `Allowed by policy ${policy.policyId}.`,
  };
}

export function assertPolicyAllowed(
  policy: DataPolicy,
  operation: PolicyOperation
): void {
  const decision = evaluatePolicy(policy, operation);
  if (!decision.allowed) {
    throw new PolicyViolationError(policy.policyId, operation, decision.reason);
  }
}

export function filterAllowedByPolicy<T extends { policy: DataPolicy }>(
  items: T[],
  operation: PolicyOperation
): { allowed: T[]; blockedCount: number } {
  const allowed: T[] = [];
  let blockedCount = 0;
  for (const item of items) {
    if (evaluatePolicy(item.policy, operation).allowed) {
      allowed.push(item);
    } else {
      blockedCount++;
    }
  }
  return { allowed, blockedCount };
}
