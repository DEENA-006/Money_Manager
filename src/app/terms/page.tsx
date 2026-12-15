"use client";

import { Clock, FileText, Lock, Mail, Users, Wifi } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import {
  LegalDocumentView,
  type LegalSectionItem,
} from "@/components/legal/legal-document-view";
import { useI18n } from "@/components/providers/i18n-provider";

export default function TermsPage() {
  const { t } = useI18n();

  const sections: LegalSectionItem[] = [
    {
      id: "service-scope",
      icon: FileText,
      title: t("terms.sections.serviceScopeTitle"),
      body: t("terms.sections.serviceScopeBody"),
    },
    {
      id: "account-security",
      icon: Lock,
      title: t("terms.sections.accountSecurityTitle"),
      body: t("terms.sections.accountSecurityBody"),
    },
    {
      id: "accuracy-offline",
      icon: Wifi,
      title: t("terms.sections.accuracyOfflineTitle"),
      body: t("terms.sections.accuracyOfflineBody"),
    },
    {
      id: "household-conduct",
      icon: Users,
      title: t("terms.sections.householdConductTitle"),
      body: t("terms.sections.householdConductBody"),
    },
    {
      id: "availability-deletion",
      icon: Clock,
      title: t("terms.sections.availabilityDeletionTitle"),
      body: t("terms.sections.availabilityDeletionBody"),
    },
    {
      id: "contact-changes",
      icon: Mail,
      title: t("terms.sections.contactChangesTitle"),
      body: t("terms.sections.contactChangesBody"),
    },
  ];

  return (
    <AppShell>
      <LegalDocumentView
        title={t("terms.title")}
        lastUpdated={t("terms.lastUpdated")}
        draftNotice={t("terms.draftNotice")}
        intro={t("terms.intro")}
        sections={sections}
        otherLegalHref="/privacy"
        otherLegalLabel={t("terms.readPrivacy")}
        helpLabel={t("terms.openHelp")}
        backHomeLabel={t("terms.backHome")}
      />
    </AppShell>
  );
}
