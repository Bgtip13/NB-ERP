import { MENU_RESOURCE, PermissionAction } from '@/convex/permissionCatalog';
import type { MenuItem } from './modules';

type Can = (resource: string, action?: PermissionAction) => boolean;

/** Menu terpetakan → butuh izin Lihat; grup Ringkasan terbuka untuk semua; sisanya hanya administrator. */
export function itemVisible(item: MenuItem, can: Can, isAdmin: boolean): boolean {
  const resource = MENU_RESOURCE[item.label];
  if (resource) return can(resource, 'view');
  if (item.group === 'Ringkasan') return true;
  return isAdmin;
}
