export const PASSWORD_RULES = 'Use 12 or more characters, including an ASCII letter (A–Z) and a number (0–9), with a maximum of 72 UTF-8 bytes.';

export function validPassword(value) {
  return typeof value === 'string' && value.length >= 12 && new TextEncoder().encode(value).length <= 72 &&
    /[A-Za-z]/.test(value) && /[0-9]/.test(value);
}
