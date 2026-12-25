export interface UserRow {
  readonly id: string;
  readonly name: string;
  readonly createdAt: Date;
}

export interface UserSummaryForAdmin {
  readonly userId: string;
  readonly name: string;
  readonly createdAt: string;
}

export function toUserSummary(row: UserRow): UserSummaryForAdmin {
  return {
    userId: row.id,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
  };
}
