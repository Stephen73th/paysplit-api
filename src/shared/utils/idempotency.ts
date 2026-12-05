import { v4 as uuidv4 } from 'uuid';

/**
 * Generate a deterministic or random idempotency key.
 * Prefer deterministic keys when the operation can be uniquely identified
 * (e.g. split execution, transfer to a specific beneficiary in a cycle).
 */
export function createIdempotencyKey(parts: string[]): string {
  return parts.join(':');
}

export function randomIdempotencyKey(prefix = 'op'): string {
  return `${prefix}:${uuidv4()}`;
}
