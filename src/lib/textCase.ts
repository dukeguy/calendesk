/** Converts freeform typed text into Proper Case: the first letter after
 * the start of the string, a space, hyphen or apostrophe is capitalized,
 * everything else lowercased — so "john O'BRIEN" and "MARY-jane smith"
 * become "John O'Brien" and "Mary-Jane Smith". Used on customer names so
 * they come out tidy regardless of how staff happened to type them. */
export function toProperCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/(^|[\s'-])([a-z])/g, (_match, boundary: string, letter: string) => boundary + letter.toUpperCase());
}
