"use client";

import Link from "next/link";
import { Alert, Badge, EmptyState, PageHeader, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { limit } from "@/lib/format";
import { NoAccess, useReference } from "./helpers";
import { useWorkspace } from "./workspace";

function PlanLine({ label, used, max }: { label: string; used: number; max: number | null | undefined }) {
  return <span className="num">{label}: <strong className="font-semibold text-ink">{used}</strong> of {limit(max)}</span>;
}

export function CompaniesPage() {
  const { ws, can } = useWorkspace();
  const { ref } = useReference();
  if (!can("company:view")) return <><PageHeader title="Companies" /><NoAccess what="company details" permission="company:view" /></>;
  const stateName = (code: string | null) => (code ? ref?.states.find((s) => s.code === code)?.name ?? code : null);
  const months = ref?.months;
  const u = ws.license.usage;

  return (
    <>
      <PageHeader
        title="Companies"
        description="The companies (sets of books) in this business."
        actions={<span className="text-sm text-muted"><PlanLine label="In your plan" used={u.companies} max={ws.license.limits["limit.companies"]} /></span>}
      />
      <Alert tone="info" className="mb-4">
        This list is read-only. To change the details of the current company, use{" "}
        <Link className="font-medium text-brand-700 underline underline-offset-2" href="/app/settings/business">Business Profile</Link>.
      </Alert>
      {ws.companies.length === 0 ? (
        <EmptyState title="No companies available" description="You haven't been given access to a company yet. Ask the business owner to add you." />
      ) : (
        <TableWrap>
          <Table>
            <thead><tr><Th>Company</Th><Th>Industry</Th><Th>Location</Th><Th>GST registered</Th><Th>Financial year starts</Th><Th>Currency</Th></tr></thead>
            <tbody>
              {ws.companies.map((c) => (
                <tr key={c.id}>
                  <Td>
                    <span className="font-medium">{c.name}</span>
                    <span className="ml-2 inline-flex gap-1">
                      {c.is_primary && <Badge tone="brand">Primary</Badge>}
                      {c.id === ws.company?.id && <Badge tone="success">Current</Badge>}
                    </span>
                  </Td>
                  <Td>{c.industry ?? "—"}</Td>
                  <Td>{[c.city, stateName(c.state_code)].filter(Boolean).join(", ") || "—"}</Td>
                  <Td>{c.gst_registered ? <Badge tone="success">Yes</Badge> : <Badge>No</Badge>}</Td>
                  <Td>{months?.[c.fy_start_month - 1] ?? `Month ${c.fy_start_month}`}</Td>
                  <Td>{c.base_currency}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}

export function BranchesPage() {
  const { ws, can } = useWorkspace();
  if (!can("company:view")) return <><PageHeader title="Branches" /><NoAccess what="branch details" permission="company:view" /></>;
  const u = ws.license.usage;
  return (
    <>
      <PageHeader
        title="Branches"
        description={ws.company ? `Branches of ${ws.company.name}.` : "Branches of the current company."}
        actions={<span className="text-sm text-muted"><PlanLine label="Branches per company in your plan" used={u.branches_max_per_company} max={ws.license.limits["limit.branches"]} /></span>}
      />
      <Alert tone="info" className="mb-4">
        This list is read-only. Use the branch switcher in the top bar to work in a specific branch.
      </Alert>
      {ws.branches.length === 0 ? (
        <EmptyState title="No branches yet" description="This company has no branches set up." />
      ) : (
        <TableWrap>
          <Table>
            <thead><tr><Th>Branch</Th><Th>Code</Th><Th>Type</Th><Th>Selected</Th></tr></thead>
            <tbody>
              {ws.branches.map((b) => (
                <tr key={b.id}>
                  <Td className="font-medium">{b.name}</Td>
                  <Td>{b.code ?? "—"}</Td>
                  <Td>{b.is_head_office ? <Badge tone="brand">Head office</Badge> : <Badge>Branch</Badge>}</Td>
                  <Td>{b.active ? <Badge tone="success">Current</Badge> : "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
