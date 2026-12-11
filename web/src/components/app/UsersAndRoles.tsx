"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader, Skeleton, Tabs } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { ErrorState } from "./errors";
import { NoAccess, ReadOnlyNotice } from "./helpers";
import { RolesTab } from "./RolesTab";
import type { Catalogue, RoleRow, UsersResponse } from "./types";
import { UsersTab } from "./UsersTab";
import { invalidate, useWorkspace } from "./workspace";

export function UsersAndRoles() {
  const { can, canEdit, refresh } = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const allowed = can("users:view");
  const users = useApi<UsersResponse>(allowed ? "/app/users" : null);
  const roles = useApi<{ roles: RoleRow[] }>(allowed ? "/app/roles" : null);
  const catalogue = useApi<Catalogue>(allowed ? "/app/permissions-catalogue" : null);
  const [tab, setTab] = useState<"users" | "roles">("users");
  const [inviteOpen, setInviteOpen] = useState(false);

  // "?invite=1" (from the command palette) opens the invite dialog once
  useEffect(() => {
    if (params.get("invite") === "1" && canEdit("users:create") && roles.data) {
      setInviteOpen(true);
      router.replace("/app/settings/users");
    }
  }, [params, canEdit, roles.data, router]);

  const header = <PageHeader title="Users & Roles" description="Invite people to this business and control what each of them can do." />;
  if (!allowed) return <>{header}<NoAccess what="user management" permission="users:view" /></>;

  const error = users.error ?? roles.error ?? catalogue.error;
  const loading = !users.data || !roles.data || !catalogue.data;
  const reload = () => { void users.mutate(); void roles.mutate(); void catalogue.mutate(); };
  const changed = () => { void users.mutate(); void roles.mutate(); void refresh(); void invalidate("/app/subscription", "/app/dashboard"); };

  return (
    <>
      {header}
      <ReadOnlyNotice />
      <Tabs
        className="mb-5" value={tab} onChange={setTab}
        tabs={[
          { key: "users", label: "Users", count: users.data?.members.length },
          { key: "roles", label: "Roles", count: roles.data?.roles.length },
        ]}
      />
      {error ? <ErrorState error={error} onRetry={reload} title="We couldn't load users and roles" /> : loading ? (
        <div className="space-y-3" aria-busy="true"><Skeleton className="h-10" /><Skeleton className="h-40" /><Skeleton className="h-32" /></div>
      ) : tab === "users" ? (
        <UsersTab data={users.data!} roles={roles.data!.roles} onChanged={changed} inviteOpen={inviteOpen} setInviteOpen={setInviteOpen} />
      ) : (
        <RolesTab roles={roles.data!.roles} catalogue={catalogue.data!} onChanged={changed} />
      )}
    </>
  );
}
