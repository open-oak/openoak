export function noteSearchFilter(query: string) {
  // Prisma contains uses PostgreSQL LIKE patterns.
  const match = { contains: query.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
  return { OR: [{ title: match }, { body: match }] };
}
