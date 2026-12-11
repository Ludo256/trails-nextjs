export const permissionGroups = ["trails", "trail_condition_updates", "trail_statuses", "trail_condition_tags", "displays"] as const;
export const permissionActions = ["read", "create", "update", "delete"] as const;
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

export function roleHasReadPermission(group: PermissionGroup, permissions: Permissions): boolean {
  return permissions[`${group}_read`] ||
    permissions[`${group}_create`] ||
    permissions[`${group}_update`] ||
    permissions[`${group}_delete`];
}

export function hasPermission(permissions: Permissions, permission: Permission): boolean {
  const readGroup = permissionGroups.find((group) => permission === `${group}_read`);
  if (readGroup) return roleHasReadPermission(readGroup, permissions);
  if (permission === "trail_reports_read") {
    return permissions.trail_reports_read || permissions.trail_reports_create || permissions.trail_reports_mark_unreliable;
  }
  return permissions[permission];
}

export function canGrantPermissions(actor: Permissions, target: Permissions): boolean {
  return permissionKeys.every((key) => !target[key] || hasPermission(actor, key));
}
