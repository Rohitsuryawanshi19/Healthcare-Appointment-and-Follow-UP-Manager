import React, { useState, useEffect } from 'react';
import { PageHeader } from '../../layouts/PageHeader';
import { PageTransition } from '../../components/ui/PageTransition';
import { Badge } from '../../components/ui/Badge';
import { ConsentSharingPanel } from '../../components/vault/ConsentSharingPanel';
import { vaultService } from '../../services/vaultService';

export default function PatientPrivacyConsentPage() {
  const [records, setRecords] = useState([]);

  useEffect(() => {
    vaultService
      .listRecords()
      .then((res) => setRecords(res.data || []))
      .catch(() => setRecords([]));
  }, []);

  return (
    <PageTransition className="space-y-6 text-left max-w-5xl mx-auto">
      <PageHeader
        title="Privacy & Consent Controls"
        description="Manage who can view your medical records, configure time-bounded access grants, revoke sharing, and inspect your audit trail."
        breadcrumbs={[
          { label: 'Dashboard', to: '/patient/dashboard' },
          { label: 'Privacy & Consent' },
        ]}
        badge={<Badge variant="primary">Server-Enforced</Badge>}
      />

      <ConsentSharingPanel records={records} />
    </PageTransition>
  );
}
