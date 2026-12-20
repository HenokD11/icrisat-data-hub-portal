/** The people list's words: the role counts in one line, and the filter by name or email. */
type Person = { name: string; email: string; access: { role: string } };

const PLURAL: Record<string, [string, string]> = {
  admin: ["administrator", "administrators"],
  curator: ["curator", "curators"],
  contributor: ["contributor", "contributors"],
  disabled: ["disabled", "disabled"],
};

/** "8 people · 2 administrators · 2 curators · 4 contributors"; roles nobody has are left out. */
export function peopleLine(people: Person[]): string {
  const parts = Object.entries(PLURAL).flatMap(([role, [one, many]]) => {
    const n = people.filter((p) => p.access.role === role).length;
    return n ? [`${String(n)} ${n === 1 ? one : many}`] : [];
  });
  return [`${String(people.length)} ${people.length === 1 ? "person" : "people"}`, ...parts].join(" · ");
}

export function matches(person: Person, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return !needle || `${person.name} ${person.email}`.toLowerCase().includes(needle);
}
