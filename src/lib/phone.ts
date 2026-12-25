/**
 * Телефон к формату +998…: врачи вводят по-разному — «90 123 45 67», «998901234567», «+998 (90) 123-45-67».
 * Пустой или только «+998» — без телефона.
 */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits || digits === '998') return '';
  if (raw.trim().startsWith('+')) return `+${digits}`;
  if (digits.length === 9) return `+998${digits}`; // местный номер без кода страны
  return `+${digits}`;
}

/** «+998901234567» → «+998 90 123 45 67» для чтения. Другие страны — как есть. */
export const phoneText = (p?: string) => (p ?? '').replace(/^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/, '+998 $1 $2 $3 $4');
