/**
 * Safely convert BigInt fields to string (or JSON-safe values)
 * so Express res.json() never throws TypeError on BigInt values.
 */
export function serializeJson<T>(data: T): T {
  return JSON.parse(
    JSON.stringify(data, (_key, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  ) as T;
}
