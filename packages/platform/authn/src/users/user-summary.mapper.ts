export type UserSummaryForAdmin = Readonly<{
  userId: string;
  name: string;
  createdAt: string;
}>;

export const toUserSummary = (row: {
  id: string;
  name: string;
  createdAt: Date;
}): UserSummaryForAdmin => ({
  userId: row.id,
  name: row.name,
  createdAt: row.createdAt.toISOString(),
});
