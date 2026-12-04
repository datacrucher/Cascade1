"use client";

import { ActivityList, AdapterStatus } from "@/components/ActivityFeed";
import { Card, CardHeader, Page, PageHeader } from "@/components/ui";

export default function ActivityPage() {
  return (
    <Page>
      <PageHeader
        title="Activity"
        description="Upstream events from the adapter and every on-chain change to projects and commitments, newest first."
      />
      <Card>
        <CardHeader title="Event log" actions={<AdapterStatus />} />
        <ActivityList variant="full" limit={300} />
      </Card>
    </Page>
  );
}
