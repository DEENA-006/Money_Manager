"use client";

import { Bell, Cookie, Database, Mail, Server, Trash2 } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import {
  LegalDocumentView,
  type LegalSectionItem,
} from "@/components/legal/legal-document-view";
import { useI18n } from "@/components/providers/i18n-provider";

export default function PrivacyPage() {
  const { t } = useI18n();

  const sections: LegalSectionItem[] = [
    {
      id: "data-stored",
      icon: Database,
      title: t("privacy.sections.dataStoredTitle"),
      body: t("privacy.sections.dataStoredBody"),
    },
    {
      id: "hosting-services",
      icon: Server,
      title: t("privacy.sections.hostingServicesTitle"),
      body: t("privacy.sections.hostingServicesBody"),
    },
    {
      id: "cookies-local",
      icon: Cookie,
      title: t("privacy.sections.cookiesLocalTitle"),
      body: t("privacy.sections.cookiesLocalBody"),
    },
    {
      id: "notifications-household",
      icon: Bell,
      title: t("privacy.sections.notificationsHouseholdTitle"),
      body: t("privacy.sections.notificationsHouseholdBody"),
    },
    {
      id: "export-deletion",
      icon: Trash2,
      title: t("privacy.sections.exportDeletionTitle"),
      body: t("privacy.sections.exportDeletionBody"),
    },
    {
      id: "contact-owner",
      icon: Mail,
      title: t("privacy.sections.contactOwnerTitle"),
      body: t("privacy.sections.contactOwnerBody"),
    },
  ];

  return (
    <AppShell>
      <LegalDocumentView
        title={t("privacy.title")}
        lastUpdated={t("privacy.lastUpdated")}
        draftNotice={t("privacy.draftNotice")}
        intro={t("privacy.intro")}
        sections={sections}
        otherLegalHref="/terms"
        otherLegalLabel={t("privacy.readTerms")}
        helpLabel={t("privacy.openHelp")}
        backHomeLabel={t("privacy.backHome")}
      />
    </AppShell>
  );
}
