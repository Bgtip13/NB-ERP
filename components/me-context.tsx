'use client';
import { createContext, useContext, ReactNode } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { AccessProfile, PermissionAction, hasPermission, canSeeSection } from '@/convex/permissionCatalog';

export type Me = {
  id: string; name: string; email: string; accessType: 'administrator' | 'operator';
  accessGroupName: string | null; modules: string[]; permissions: any[]; companyName: string;
};
const MeCtx = createContext<Me | null | undefined>(undefined);

export function MeProvider({ children }: { children: ReactNode }) {
  const me = useQuery(api.users.me) as Me | null | undefined;
  return <MeCtx.Provider value={me}>{children}</MeCtx.Provider>;
}
export const useMe = () => useContext(MeCtx);

const profileOf = (me: Me | null | undefined): AccessProfile =>
  me ? { accessType: me.accessType, modules: me.modules, permissions: me.permissions } : null;

export function useCan() {
  const me = useMe();
  const profile = profileOf(me);
  return {
    me,
    can: (resource: string, action: PermissionAction = 'view') => hasPermission(profile, resource, action),
    seesSection: (section: string) => canSeeSection(profile, section),
    isAdmin: me?.accessType === 'administrator',
  };
}
