export type AdminPermission =
  | `${string}.view`
  | `${string}.create`
  | `${string}.edit`
  | `${string}.delete`
  | `${string}.assign`
  | `${string}.approve`
  | `${string}.reject`
  | `${string}.export`
  | `${string}.publish`
  | `${string}.close`
  | `${string}.manage`
  | `${string}.read`
  | `${string}.respond`
  | `${string}.shortlist`
  | `${string}.enable`
  | `${string}.disable`;

export type AdminRoleDefinition = {
  key: string;
  name: string;
  permissions: AdminPermission[];
  isSystem: boolean;
};

const permissions = (...items: AdminPermission[]) => items;

export const defaultAdminRoles: AdminRoleDefinition[] = [
  { key: "super_admin", name: "Super Admin", permissions: ["*" as AdminPermission], isSystem: true },
  {
    key: "administrator",
    name: "Administrator",
    permissions: permissions(
      "dashboard.view", "notifications.view", "notifications.read",
      "lead_scoring.view", "lead_scoring.manage",
      "shipping.view", "shipping.edit", "shipping.assign",
      "quotations.view", "quotations.manage", "quotations.assign",
      "franchise.view", "franchise.edit", "franchise.assign",
      "contact.view", "contact.respond", "contact.assign",
      "followups.view", "followups.create", "followups.edit",
      "offices.view", "offices.create", "offices.edit", "offices.delete", "applications.assign",
      "careers.view", "applications.view", "applications.edit", "reports.view", "audit.view",
    ),
    isSystem: true,
  },
  {
    key: "hr_manager",
    name: "HR Manager",
    permissions: permissions(
      "notifications.view", "notifications.read",
      "careers.view", "careers.create", "careers.edit", "careers.publish", "careers.close",
      "applications.view", "applications.edit", "applications.assign", "applications.shortlist", "applications.reject",
      "applications.export",
    ),
    isSystem: true,
  },
  {
    key: "hr_executive",
    name: "HR Executive",
    permissions: permissions(
      "notifications.view", "notifications.read",
      "careers.view", "careers.create", "careers.edit", "careers.publish", "careers.close",
      "applications.view", "applications.edit",
      "applications.shortlist", "applications.reject",
    ),
    isSystem: true,
  },
  {
    key: "employee",
    name: "Employee",
    permissions: permissions(
      "requests.assigned.view", "requests.assigned.edit",
      "followups.view", "followups.create", "followups.edit",
      "applications.assigned.view",
      "reports.assigned.view",
    ),
    isSystem: true,
  },
  {
    key: "sales_manager",
    name: "Sales Manager",
    permissions: permissions(
      "dashboard.view", "notifications.view", "notifications.read",
      "lead_scoring.view",
      "shipping.view", "shipping.edit", "shipping.assign", "shipping.export",
      "quotations.view", "quotations.manage", "quotations.assign", "quotations.export",
      "franchise.view", "franchise.edit", "franchise.approve", "franchise.assign",
      "contact.view", "contact.respond", "contact.assign",
      "followups.view", "followups.create", "followups.edit", "followups.assign",
      "lead_scoring.manage", "offices.view",
      "reports.view", "reports.export",
    ),
    isSystem: true,
  },
];

export const defaultAdminRoleMap = new Map(defaultAdminRoles.map((role) => [role.key, role]));
export const availableAdminPermissions: string[] = [...new Set(
  defaultAdminRoles.flatMap((role) => role.permissions.map(String)).filter((permission) => permission !== "*"),
)].sort();

export function permissionsForRole(roleKey: string | null | undefined, customPermissions?: string[] | null) {
  if (Array.isArray(customPermissions)) return customPermissions;
  return defaultAdminRoleMap.get(roleKey ?? "")?.permissions ?? [];
}

export function roleKeyForLegacyRole(role: "admin" | "staff"): string {
  return role === "admin" ? "administrator" : "sales_manager";
}
