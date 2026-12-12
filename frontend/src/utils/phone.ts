// Same rule as the server's normalizeVietnamPhone (server/src/utils/phone.ts): spaces, dots,
// dashes and brackets are ignored, then 0, 84 or +84 and a valid Vietnamese mobile prefix (3, 5, 7, 8, 9) + 8 digits.

/**
 * A mobile number the way the address book stores it: 0 + 9 digits, mobile prefix 3/5/7/8/9.
 * Same as DOMESTIC_MOBILE_PATTERN in server/src/utils/phone.ts (NEW-02: a saved address must work at Buy now).
 */
export const DOMESTIC_MOBILE_PATTERN = /^0[35789]\d{8}$/

/** "0912 345 678", "84912345678" or "+84912345678" -> "+84912345678"; otherwise undefined. */
export const normalizeVietnamPhone = (value: string): string | undefined => {
  const compact = value.replace(/[\s.\-()]/g, '')
  const match = /^(?:\+84|84|0)([35789]\d{8})$/.exec(compact)
  return match ? `+84${match[1]}` : undefined
}

/** "+84 912 345 678" -> "0912345678", the form the server stores; other text unchanged. */
export const toDomesticPhone = (value: string): string => {
  const normalized = normalizeVietnamPhone(value)
  return normalized ? `0${normalized.slice(3)}` : value
}
