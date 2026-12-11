export const permissionGroups = ["trails", "trail_condition_updates", "trail_statuses", "trail_condition_tags", "displays"] as const;
export const permissionActions = ["create", "update", "delete"] as const;
export type PermissionGroup = (typeof permissionGroups)[number];
export type PermissionAction = (typeof permissionActions)[number];
export const reportPermissionKeys = [
  "trail_reports_create",
  "trail_reports_read",
  "trail_reports_mark_unreliable",
  "public_permissions_manage",
] as const;
export type Permission = `${PermissionGroup}_${PermissionAction}` | "roles_assign" | "roles_manage" | "members_manage" | (typeof reportPermissionKeys)[number];
export type Permissions = Record<Permission, boolean>;

export const permissionKeys: Permission[] = [
  ...permissionGroups.flatMap((group) => permissionActions.map((action) => `${group}_${action}` as const)),
  "roles_assign",
  "roles_manage",
  "members_manage",
  ...reportPermissionKeys,
];

export function isPermission(value: string): value is Permission {
  return permissionKeys.some((key) => key === value);
}

export function canGrantPermissions(actor: Permissions, target: Permissions): boolean {
  return permissionKeys.every((key) => !target[key] || actor[key]);
}
