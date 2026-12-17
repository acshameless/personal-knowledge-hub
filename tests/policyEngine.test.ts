import { describe, expect, it } from 'vitest';
import {
  PolicyViolationError,
  STANDARD_PERSONAL_POLICY,
  STRICT_LOCAL_ONLY_POLICY,
  WEREAD_OFFICIAL_AGENT_POLICY,
  assertPolicyAllowed,
  evaluatePolicy,
  filterAllowedByPolicy,
} from '@pkh/policy-engine';

describe('@pkh/policy-engine', () => {
  it('allows standard RAG/embedding/summarize but always prohibits training', () => {
    expect(evaluatePolicy(STANDARD_PERSONAL_POLICY, 'embedding').allowed).toBe(true);
    expect(evaluatePolicy(STANDARD_PERSONAL_POLICY, 'rag').allowed).toBe(true);
    expect(evaluatePolicy(STANDARD_PERSONAL_POLICY, 'training').allowed).toBe(false);
    expect(() =>
      assertPolicyAllowed(STANDARD_PERSONAL_POLICY, 'training')
    ).toThrow(PolicyViolationError);
  });

  it('strictly blocks WeRead Official Agent API content from embedding, RAG, and training', () => {
    expect(evaluatePolicy(WEREAD_OFFICIAL_AGENT_POLICY, 'embedding').allowed).toBe(false);
    expect(evaluatePolicy(WEREAD_OFFICIAL_AGENT_POLICY, 'rag').allowed).toBe(false);
    expect(evaluatePolicy(WEREAD_OFFICIAL_AGENT_POLICY, 'training').allowed).toBe(false);
    expect(evaluatePolicy(WEREAD_OFFICIAL_AGENT_POLICY, 'summarize').allowed).toBe(false);
    expect(evaluatePolicy(WEREAD_OFFICIAL_AGENT_POLICY, 'cloud_processing').allowed).toBe(false);
    expect(evaluatePolicy(WEREAD_OFFICIAL_AGENT_POLICY, 'mcp_read').allowed).toBe(true);
  });

  it('filters mixed content sets according to policy before RAG', () => {
    const items = [
      { id: '1', policy: STANDARD_PERSONAL_POLICY },
      { id: '2', policy: WEREAD_OFFICIAL_AGENT_POLICY },
      { id: '3', policy: STRICT_LOCAL_ONLY_POLICY },
    ];
    const { allowed, blockedCount } = filterAllowedByPolicy(items, 'rag');
    expect(allowed.map((i) => i.id)).toEqual(['1']);
    expect(blockedCount).toBe(2);
  });
});
