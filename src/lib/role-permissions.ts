export const permissionGroups = ["trails", "reports", "trail_statuses", "trail_conditions", "displays"] as const;
export const permissionActions = ["create", "update", "delete"] as const;
export type PermissionGroup = (typeof permissionGroups)[number];
export type PermissionAction = (typeof permissionActions)[number];
export type Permission = `${PermissionGroup}_${PermissionAction}`;
export type Permissions = Record<Permission, boolean>;

export const permissionKeys: Permission[] = permissionGroups.flatMap((group) =>
  permissionActions.map((action) => `${group}_${action}` as Permission),
);

export function isPermission(value: string): value is Permission {
  return permissionKeys.some((key) => key === value);
}
