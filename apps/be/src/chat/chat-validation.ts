import { ValidationAppException } from '../common/exceptions/domain-exceptions.js';

export function validateObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationAppException('Dữ liệu phải là một object.');
  }
  return value as Record<string, unknown>;
}
export function validateUuid(value: unknown, label = 'id'): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(value)) {
    throw new ValidationAppException(`${label} không hợp lệ.`);
  }
  return value;
}
export function validateChatDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000')) {
    throw new ValidationAppException('Ngày phải hợp lệ theo YYYY-MM-DD.');
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) {
    throw new ValidationAppException('Ngày không tồn tại trên lịch.');
  }
  return value;
}
export function onlyFields(args: Record<string, unknown>, fields: string[]): void {
  if (Object.keys(args).some((key) => !fields.includes(key))) {
    throw new ValidationAppException('Có trường dữ liệu ngoài phạm vi hỗ trợ.');
  }
}
