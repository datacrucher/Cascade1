"use client";

import { CommitmentBuilder } from "@/components/builder/CommitmentBuilder";
import { Page, PageHeader } from "@/components/ui";

export default function NewCommitmentPage() {
  return (
    <Page>
      <PageHeader
        crumbs={[{ href: "/commitments", label: "Commitments" }, { label: "New" }]}
        title="New commitment"
        description="Define the rule and deposit the escrow. The contract releases it when the conditions are met."
      />
      <CommitmentBuilder />
    </Page>
  );
}
