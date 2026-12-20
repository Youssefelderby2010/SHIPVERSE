import type { BootstrapStatus } from '../shared/types.ts';

/** Runtime guard: a bootstrap payload is only trusted when all three flags are real booleans. */
export function isBootstrapStatus(value: unknown): value is BootstrapStatus {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.ownerInitialized === 'boolean' &&
    typeof v.passcodeRequired === 'boolean' &&
    typeof v.setupAllowed === 'boolean'
  );
}
