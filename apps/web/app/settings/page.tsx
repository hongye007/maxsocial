'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  SettingsPage,
  type SettingsSectionId
} from '../../src/features/settings/settings-page';
import { useI18n } from '../../src/lib/i18n/i18n-provider';
import { AppShell } from '../../src/ui/patterns';

const settingsSectionIds: SettingsSectionId[] = ['personal', 'creation', 'search', 'gpu', 'channels', 'device', 'storage', 'feedback', 'system-logs', 'about'];

function getSettingsSectionFromHash(hash: string): SettingsSectionId | null {
  const raw = hash.replace(/^#/, '');
  const legacySections: Record<string, SettingsSectionId> = {
    account: 'personal', preferences: 'personal', notifications: 'personal',
    'team-advanced': 'device', 'creation-team': 'creation', team: 'personal', email: 'feedback', system: 'feedback'
  };
  const section = legacySections[raw] ?? raw;
  return settingsSectionIds.includes(section as SettingsSectionId) ? (section as SettingsSectionId) : null;
}

export default function SettingsRoutePage() {
  const { t } = useI18n();
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('personal');

  useEffect(() => {
    const syncSectionFromHash = () => {
      const section = getSettingsSectionFromHash(window.location.hash);
      setActiveSection(section ?? 'personal');
    };

    syncSectionFromHash();
    window.addEventListener('hashchange', syncSectionFromHash);
    window.addEventListener('popstate', syncSectionFromHash);
    return () => {
      window.removeEventListener('hashchange', syncSectionFromHash);
      window.removeEventListener('popstate', syncSectionFromHash);
    };
  }, []);

  const handleActiveSectionChange = useCallback((sectionId: SettingsSectionId) => {
    setActiveSection(sectionId);
    if (window.location.hash !== `#${sectionId}`) window.history.pushState(null, '', `#${sectionId}`);
  }, []);

  return (
    <AppShell
      activeHref="/settings"
      breadcrumbRootHref="/settings"
      breadcrumbRootLabel={t('nav.settings')}
    >
      <SettingsPage activeSection={activeSection} onActiveSectionChange={handleActiveSectionChange} />
    </AppShell>
  );
}
