const PLACEHOLDER_RE = /^(your_|replace_this|<)|example\.com|xxxx+/i;

/**
 * Return true only if an environment variable is set to a non-placeholder value.
 */
export function isConfiguredValue(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_RE.test(trimmed);
}

export function getConfiguredEnv(name, fallback = "") {
  const val = process.env[name];
  return isConfiguredValue(val) ? val.trim() : fallback;
}

const VALID_REASONING_EFFORTS = new Set(["none", "minimal", "low", "medium", "high"]);

export function getReasoningEffort() {
  const val = getConfiguredEnv("AI_REASONING_EFFORT").toLowerCase();
  return VALID_REASONING_EFFORTS.has(val) ? val : undefined;
}
