export function literalNoteMatch(query: string) {
  // Prisma contains uses PostgreSQL LIKE patterns.
  return { contains: query.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
}

export function noteSearchFilter(query: string) {
  const match = literalNoteMatch(query);
  return { OR: [{ title: match }, { body: match }] };
}
