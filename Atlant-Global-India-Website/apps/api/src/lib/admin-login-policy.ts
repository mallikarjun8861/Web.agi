export function isAdminLoginAllowed(isSuperAdmin: boolean, roleKey: string, superAdminOnly: boolean) {
  if (roleKey === "hr_manager" || roleKey === "hr_executive") return false;
  return superAdminOnly
    ? isSuperAdmin && roleKey === "super_admin"
    : !isSuperAdmin && roleKey !== "super_admin";
}
