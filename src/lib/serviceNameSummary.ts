// Turns a flat list of service names (which may repeat — the same service
// can be booked more than once on one appointment) into a short, natural
// list, grouping repeats as "Name x2" instead of listing the same name
// twice in a row. Order follows each name's first appearance.
//
// e.g. ["Gel Manicure", "Pedicure", "Gel Manicure"] -> "Gel Manicure x2, Pedicure"
export function summarizeServiceNames(names: string[]): string {
  const counts = new Map<string, number>();
  const order: string[] = [];
  for (const name of names) {
    if (!counts.has(name)) {
      counts.set(name, 0);
      order.push(name);
    }
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return order.map((name) => (counts.get(name)! > 1 ? `${name} x${counts.get(name)}` : name)).join(", ");
}
