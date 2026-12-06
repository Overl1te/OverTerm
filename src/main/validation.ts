const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function text(value: unknown, max: number, min = 1): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}

export function label(value: unknown, max = 128): value is string {
  return text(value, max) && value.trim().length > 0 && !/[\u0000-\u001f\u007f]/.test(value);
}

export function id(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && uuid.test(value);
}
