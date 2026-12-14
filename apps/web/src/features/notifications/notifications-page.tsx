'use client';

import { type ChangeEvent, useEffect, useMemo, useState } from 'react';

import {
  ApiError,
  clearNotificationEmailSuppression,
  getCurrentUser,
  getNotificationDeliveryDiagnostics,
  getNotificationDeliveryReadiness,
  getNotificationPreferences,
  getNotificationRoutingPreview,
  listNotificationDeliveries,
  listNotificationDeliveryProviders,
  listNotifications,
  markNotificationsRead,
  processNotificationDeliveries,
  retryNotificationDelivery,
  testNotificationDeliveryProvider,
  updateNotificationDeliveryProvider,
  updateNotificationPreferences,
  type CurrentUserResponse,
  type NotificationDeliveryDiagnosticsRecord,
  type NotificationDeliveryJobRecord,
  type NotificationDeliveryProviderRecord,
  type NotificationDeliveryReadinessRecord,
  type NotificationPreferenceRecord,
  type NotificationRecord,
  type NotificationRoutingPreviewRecord
} from '../../lib/api/client';
import { t } from '../../lib/i18n';
import { Badge, Button, Drawer, EmptyState, Input, Skeleton } from '../../ui/primitives';
import { PageHeader } from '../../ui/patterns';

type NotificationsState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | {
      status: 'ready';
	      deliveries: NotificationDeliveryJobRecord[];
	      deliveryDiagnostics: NotificationDeliveryDiagnosticsRecord | null;
	      notifications: NotificationRecord[];
	      preferences: NotificationPreferenceRecord;
	      providers: NotificationDeliveryProviderRecord[];
	      readiness: NotificationDeliveryReadinessRecord;
	      routingPreview: NotificationRoutingPreviewRecord;
      session: CurrentUserResponse;
      workspaceId: string;
    }
  | { status: 'error'; message: string };

export function NotificationsPage() {
  const [state, setState] = useState<NotificationsState>({ status: 'loading' });
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    void loadNotifications();
  }, []);

  async function loadNotifications() {
    try {
      setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
      const session = await getCurrentUser();
      const workspaceId = session.workspaces[0]?.id;

      if (!workspaceId) {
        setState({ status: 'error', message: t('notifications.error.noWorkspace') });
        return;
      }

      const [notifications, preferences, routingPreview, deliveries, providers, readiness] = await Promise.all([
        listNotifications(workspaceId),
        getNotificationPreferences(workspaceId),
        getNotificationRoutingPreview(workspaceId),
        listNotificationDeliveries(workspaceId),
        listNotificationDeliveryProviders(workspaceId),
        getNotificationDeliveryReadiness(workspaceId)
      ]);
      const diagnosticsTarget = deliveries.find((delivery) =>
        ['failed', 'skipped', 'pending'].includes(delivery.status)
      );
      const deliveryDiagnostics = diagnosticsTarget
        ? await getNotificationDeliveryDiagnostics(workspaceId, diagnosticsTarget.id)
        : null;
      setState({
        status: 'ready',
        session,
        workspaceId,
        deliveries,
        deliveryDiagnostics,
        notifications,
        preferences,
        providers,
        readiness,
        routingPreview
      });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setState({ status: 'anonymous' });
        return;
      }

      setState({
        status: 'error',
        message: caught instanceof Error ? caught.message : t('notifications.error.loadFailed')
      });
    }
  }

  async function handleMarkRead(notificationIds?: string[]) {
    if (state.status !== 'ready' || isSaving) {
      return;
    }

    setActionError(null);
    setIsSaving(true);

    try {
      await markNotificationsRead(state.workspaceId, notificationIds);
      await loadNotifications();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('notifications.error.markReadFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  async function handlePreferenceChange(
    key: keyof Pick<
      NotificationPreferenceRecord,
      'criticalEmails' | 'successEmails' | 'failureEmails' | 'reviewEmails' | 'weeklyDigest'
    >,
    value: boolean
  ) {
    if (state.status !== 'ready' || isSaving) {
      return;
    }

    setActionError(null);
    setIsSaving(true);

    try {
      const preferences = await updateNotificationPreferences(state.workspaceId, { [key]: value });
      const routingPreview = await getNotificationRoutingPreview(state.workspaceId);
      setState((current) =>
        current.status === 'ready' ? { ...current, preferences, routingPreview } : current
      );
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('notifications.error.preferenceFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleProcessDeliveries() {
    if (state.status !== 'ready' || isSaving) {
      return;
    }

    setActionError(null);
    setIsSaving(true);

    try {
      await processNotificationDeliveries(state.workspaceId);
      await loadNotifications();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('notifications.error.deliveryFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleProviderUpdate(
    providerId: string,
    input: Parameters<typeof updateNotificationDeliveryProvider>[2]
  ) {
    if (state.status !== 'ready' || isSaving) {
      return;
    }

    setActionError(null);
    setIsSaving(true);

    try {
      await updateNotificationDeliveryProvider(state.workspaceId, providerId, input);
      await loadNotifications();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('notifications.error.providerUpdateFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleProviderTest(providerId: string) {
    if (state.status !== 'ready' || isSaving) {
      return;
    }

    setActionError(null);
    setIsSaving(true);

    try {
      await testNotificationDeliveryProvider(state.workspaceId, providerId);
      await loadNotifications();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('notifications.error.providerTestFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRetryDelivery(deliveryId: string) {
    if (state.status !== 'ready' || isSaving) {
      return;
    }

    setActionError(null);
    setIsSaving(true);

    try {
      await retryNotificationDelivery(state.workspaceId, deliveryId);
      await loadNotifications();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('notifications.error.deliveryRetryFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleClearEmailSuppression() {
    if (state.status !== 'ready' || isSaving) {
      return;
    }

    setActionError(null);
    setIsSaving(true);

    try {
      const result = await clearNotificationEmailSuppression(state.workspaceId, {
        userId: state.preferences.userId,
        reason: 'operator cleared from Notifications page'
      });
      const routingPreview = await getNotificationRoutingPreview(state.workspaceId);
      setState((current) =>
        current.status === 'ready'
          ? { ...current, preferences: result.preference, routingPreview }
          : current
      );
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('notifications.error.clearSuppressionFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  const workspace = state.status === 'ready' ? state.session.workspaces[0] : undefined;
  const unreadCount = useMemo(
    () =>
      state.status === 'ready'
        ? state.notifications.filter((notification) => notification.status === 'unread').length
        : 0,
    [state]
  );

  return (
    <div className="ms-resource-page ms-notifications-page">
      <PageHeader
        actions={
          <>
            <Button variant="secondary" onClick={() => void loadNotifications()}>
              {t('notifications.header.refresh')}
            </Button>
            <Button
              disabled={state.status !== 'ready' || unreadCount === 0}
              isLoading={isSaving}
              onClick={() => void handleMarkRead()}
              variant="primary"
            >
              {t('notifications.header.markAllRead')}
            </Button>
          </>
        }
        description={t('notifications.header.description')}
        eyebrow={workspace?.name ?? t('app.workspace')}
        status={<NotificationsStatusBadge state={state} unreadCount={unreadCount} />}
        title={t('notifications.header.title')}
      />

      {actionError ? <p className="ms-inline-error">{actionError}</p> : null}
      {state.status === 'loading' ? <LoadingNotifications /> : null}
      {state.status === 'anonymous' ? <AnonymousNotifications /> : null}
      {state.status === 'error' ? <ErrorNotifications message={state.message} /> : null}
      {state.status === 'ready' ? (
        <>
          <NotificationPreferences
            isSaving={isSaving}
            onChange={(key, value) => void handlePreferenceChange(key, value)}
            onClearSuppression={() => void handleClearEmailSuppression()}
            preferences={state.preferences}
            routingPreview={state.routingPreview}
          />
          <NotificationDeliveries
            deliveries={state.deliveries}
            deliveryDiagnostics={state.deliveryDiagnostics}
            isSaving={isSaving}
            onProcess={() => void handleProcessDeliveries()}
            onProviderTest={(providerId) => void handleProviderTest(providerId)}
            onProviderUpdate={(providerId, input) => void handleProviderUpdate(providerId, input)}
            onRetryDelivery={(deliveryId) => void handleRetryDelivery(deliveryId)}
            providers={state.providers}
            readiness={state.readiness}
          />
          <NotificationList
            isSaving={isSaving}
            notifications={state.notifications}
            onMarkRead={(notificationId) => void handleMarkRead([notificationId])}
          />
        </>
      ) : null}
    </div>
  );
}

function NotificationPreferences({
  isSaving,
  onChange,
  onClearSuppression,
  preferences,
  routingPreview
}: {
  isSaving: boolean;
  onChange: (
    key: keyof Pick<
      NotificationPreferenceRecord,
      'criticalEmails' | 'successEmails' | 'failureEmails' | 'reviewEmails' | 'weeklyDigest'
    >,
    value: boolean
  ) => void;
  onClearSuppression: () => void;
  preferences: NotificationPreferenceRecord;
  routingPreview: NotificationRoutingPreviewRecord;
}) {
  return (
    <section className="ms-section" aria-labelledby="notifications-preferences-heading">
      <div className="ms-section__header">
        <div>
          <h2 id="notifications-preferences-heading">{t('notifications.preferences.title')}</h2>
          <p>{t('notifications.preferences.description')}</p>
        </div>
        <Badge tone={routingPreview.digest.enabled ? 'info' : 'neutral'}>
          {routingPreview.digest.enabled
            ? t('notifications.preferences.digestEnabled')
            : t('notifications.preferences.digestDisabled')}
        </Badge>
      </div>
      {preferences.emailSuppressedAt ? (
        <div className="ms-notification-routing">
          <div className="ms-notification-routing__row">
            <span>{t('notifications.preferences.emailSuppressed')}</span>
            <Badge tone="warning">{preferences.emailSuppressionSource ?? 'provider_event'}</Badge>
            <span>{preferences.emailSuppressionReason ?? preferences.emailSuppressedAt}</span>
            <Button disabled={isSaving} onClick={onClearSuppression} size="sm" variant="secondary">
              {t('notifications.preferences.clearSuppression')}
            </Button>
          </div>
        </div>
      ) : null}
      <div className="ms-notification-preferences">
        <PreferenceToggle
          checked={preferences.criticalEmails}
          disabled={isSaving}
          label={t('notifications.preferences.criticalEmails')}
          name="criticalEmails"
          onChange={onChange}
        />
        <PreferenceToggle
          checked={preferences.successEmails}
          disabled={isSaving}
          label={t('notifications.preferences.successEmails')}
          name="successEmails"
          onChange={onChange}
        />
        <PreferenceToggle
          checked={preferences.failureEmails}
          disabled={isSaving}
          label={t('notifications.preferences.failureEmails')}
          name="failureEmails"
          onChange={onChange}
        />
        <PreferenceToggle
          checked={preferences.reviewEmails}
          disabled={isSaving}
          label={t('notifications.preferences.reviewEmails')}
          name="reviewEmails"
          onChange={onChange}
        />
        <PreferenceToggle
          checked={preferences.weeklyDigest}
          disabled={isSaving}
          label={t('notifications.preferences.weeklyDigest')}
          name="weeklyDigest"
          onChange={onChange}
        />
      </div>
      <div className="ms-notification-routing">
        {routingPreview.routes.map((route) => (
          <div className="ms-notification-routing__row" key={route.eventType}>
            <span>{route.eventType}</span>
            <Badge tone="neutral">{route.category}</Badge>
            <Badge tone={route.email ? 'success' : 'neutral'}>
              {route.email ? t('notifications.route.emailOn') : t('notifications.route.emailOff')}
            </Badge>
            <Badge tone={route.digest ? 'info' : 'neutral'}>
              {route.digest ? t('notifications.route.digestOn') : t('notifications.route.digestOff')}
            </Badge>
          </div>
        ))}
      </div>
    </section>
  );
}

function PreferenceToggle({
  checked,
  disabled,
  label,
  name,
  onChange
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  name: keyof Pick<
    NotificationPreferenceRecord,
    'criticalEmails' | 'successEmails' | 'failureEmails' | 'reviewEmails' | 'weeklyDigest'
  >;
  onChange: (
    key: keyof Pick<
      NotificationPreferenceRecord,
      'criticalEmails' | 'successEmails' | 'failureEmails' | 'reviewEmails' | 'weeklyDigest'
    >,
    value: boolean
  ) => void;
}) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    onChange(name, event.currentTarget.checked);
  }

  return (
    <label className="ms-preference-toggle">
      <input checked={checked} disabled={disabled} onChange={handleChange} type="checkbox" />
      <span>{label}</span>
    </label>
  );
}

function ProviderToggle({
  checked,
  disabled,
  label,
  onChange
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="ms-preference-toggle">
      <input
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)}
        type="checkbox"
      />
      <span>{label}</span>
    </label>
  );
}

function NotificationDeliveries({
  deliveries,
  deliveryDiagnostics,
  isSaving,
  onProcess,
  onProviderTest,
  onProviderUpdate,
  onRetryDelivery,
  providers,
  readiness
}: {
  deliveries: NotificationDeliveryJobRecord[];
  deliveryDiagnostics: NotificationDeliveryDiagnosticsRecord | null;
  isSaving: boolean;
  onProcess: () => void;
  onProviderTest: (providerId: string) => void;
  onProviderUpdate: (
    providerId: string,
    input: Parameters<typeof updateNotificationDeliveryProvider>[2]
  ) => void;
  onRetryDelivery: (deliveryId: string) => void;
  providers: NotificationDeliveryProviderRecord[];
  readiness: NotificationDeliveryReadinessRecord;
}) {
  const smtpProvider = providers.find((provider) => provider.id === 'smtp');
  const [isSmtpDrawerOpen, setIsSmtpDrawerOpen] = useState(false);
  const [smtpForm, setSmtpForm] = useState({
    enabled: smtpProvider?.enabled ?? false,
    dryRun: smtpProvider?.dryRun ?? true,
    secretStatus: smtpProvider?.secretStatus ?? 'not_configured',
    secretLabel: smtpProvider?.secretLabel ?? '',
    fromEmail: smtpProvider?.fromEmail ?? '',
    replyToEmail: smtpProvider?.replyToEmail ?? ''
  });

  useEffect(() => {
    setSmtpForm({
      enabled: smtpProvider?.enabled ?? false,
      dryRun: smtpProvider?.dryRun ?? true,
      secretStatus: smtpProvider?.secretStatus ?? 'not_configured',
      secretLabel: smtpProvider?.secretLabel ?? '',
      fromEmail: smtpProvider?.fromEmail ?? '',
      replyToEmail: smtpProvider?.replyToEmail ?? ''
    });
  }, [
    smtpProvider?.dryRun,
    smtpProvider?.enabled,
    smtpProvider?.fromEmail,
    smtpProvider?.replyToEmail,
    smtpProvider?.secretLabel,
    smtpProvider?.secretStatus
  ]);

  return (
    <section className="ms-section" aria-labelledby="notifications-delivery-heading">
      <div className="ms-section__header">
        <div>
          <h2 id="notifications-delivery-heading">{t('notifications.delivery.title')}</h2>
          <p>{t('notifications.delivery.description')}</p>
        </div>
        <div className="ms-row-actions">
          {smtpProvider ? (
            <Button size="sm" variant="secondary" onClick={() => setIsSmtpDrawerOpen(true)}>
              {t('notifications.provider.smtp.title')}
            </Button>
          ) : null}
          <Button isLoading={isSaving} onClick={onProcess} size="sm" variant="secondary">
            {t('notifications.delivery.process')}
          </Button>
        </div>
      </div>
      {providers.length > 0 ? (
        <div className="ms-notification-routing">
          {providers.map((provider) => (
            <div className="ms-notification-routing__row ms-notification-routing__row--delivery" key={provider.id}>
              <span>{provider.name}</span>
              <Badge
                tone={
                  provider.status === 'ready'
                    ? 'success'
                    : provider.status === 'disabled'
                      ? 'neutral'
                      : 'warning'
                }
              >
                {notificationProviderStatusLabel(provider.status)}
              </Badge>
              <Badge tone={provider.externalDelivery ? 'info' : 'neutral'}>
                {provider.externalDelivery
                  ? t('notifications.provider.external.on')
                  : t('notifications.provider.external.off')}
              </Badge>
              <Badge tone={provider.digestWorker ? 'info' : 'neutral'}>
                {provider.digestWorker
                  ? t('notifications.provider.digest.on')
                  : t('notifications.provider.digest.off')}
              </Badge>
              <span>{provider.channels.map(deliveryChannelLabel).join(' / ')}</span>
            </div>
          ))}
        </div>
      ) : null}
      {smtpProvider ? (
        <Drawer
          description={t('notifications.provider.smtp.description')}
          isOpen={isSmtpDrawerOpen}
          onClose={() => setIsSmtpDrawerOpen(false)}
          title={t('notifications.provider.smtp.title')}
        >
          <form
            className="ms-layout-grid"
            onSubmit={(event) => {
              event.preventDefault();
              onProviderUpdate('smtp', {
                enabled: smtpForm.enabled,
                dryRun: smtpForm.dryRun,
                secretStatus: smtpForm.secretStatus,
                secretLabel:
                  smtpForm.secretStatus === 'not_configured'
                    ? null
                    : smtpForm.secretLabel.trim() || null,
                fromEmail: smtpForm.fromEmail.trim() || null,
                replyToEmail: smtpForm.replyToEmail.trim() || null
              });
            }}
          >
            <section className="ms-empty" aria-labelledby="smtp-provider-heading">
              <h3 id="smtp-provider-heading">{t('notifications.provider.smtp.title')}</h3>
              <p>{smtpProvider.lastTestMessage ?? t('notifications.provider.smtp.description')}</p>
              <div className="ms-toggle-grid">
                <ProviderToggle
                  checked={smtpForm.enabled}
                  disabled={isSaving}
                  label={t('notifications.provider.smtp.enabled')}
                  onChange={(checked) => setSmtpForm((current) => ({ ...current, enabled: checked }))}
                />
                <ProviderToggle
                  checked={smtpForm.dryRun}
                  disabled={isSaving}
                  label={t('notifications.provider.smtp.dryRun')}
                  onChange={(checked) => setSmtpForm((current) => ({ ...current, dryRun: checked }))}
                />
              </div>
              <label className="ms-field">
                <span className="ms-field__label">{t('notifications.provider.smtp.secretStatus')}</span>
                <select
                  className="ms-input"
                  disabled={isSaving}
                  value={smtpForm.secretStatus}
                  onChange={(event) =>
                    setSmtpForm((current) => ({
                      ...current,
                      secretStatus: event.target.value as NotificationDeliveryProviderRecord['secretStatus']
                    }))
                  }
                >
                  <option value="not_configured">{t('notifications.provider.secret.notConfigured')}</option>
                  <option value="configured">{t('notifications.provider.secret.configured')}</option>
                  <option value="rotation_required">{t('notifications.provider.secret.rotationRequired')}</option>
                </select>
              </label>
            </section>
            <section className="ms-empty">
              <Input
                disabled={isSaving || smtpForm.secretStatus === 'not_configured'}
                label={t('notifications.provider.smtp.secretLabel')}
                maxLength={120}
                name="smtpSecretLabel"
                onChange={(event) => setSmtpForm((current) => ({ ...current, secretLabel: event.target.value }))}
                value={smtpForm.secretLabel}
              />
              <Input
                disabled={isSaving}
                label={t('notifications.provider.smtp.fromEmail')}
                name="smtpFromEmail"
                onChange={(event) => setSmtpForm((current) => ({ ...current, fromEmail: event.target.value }))}
                type="email"
                value={smtpForm.fromEmail}
              />
              <Input
                disabled={isSaving}
                label={t('notifications.provider.smtp.replyToEmail')}
                name="smtpReplyToEmail"
                onChange={(event) => setSmtpForm((current) => ({ ...current, replyToEmail: event.target.value }))}
                type="email"
                value={smtpForm.replyToEmail}
              />
              <div className="ms-row-actions">
                <Button isLoading={isSaving} type="submit" variant="primary">
                  {t('notifications.provider.smtp.save')}
                </Button>
                <Button
                  disabled={isSaving}
                  onClick={() => onProviderTest('smtp')}
                  type="button"
                  variant="secondary"
                >
                  {t('notifications.provider.smtp.test')}
                </Button>
              </div>
            </section>
          </form>
        </Drawer>
      ) : null}
      <NotificationDeliveryReadiness readiness={readiness} />
      {deliveryDiagnostics ? (
        <NotificationDeliveryDiagnostics
          diagnostics={deliveryDiagnostics}
          isSaving={isSaving}
          onRetryDelivery={onRetryDelivery}
        />
      ) : null}
      {deliveries.length > 0 ? (
        <div className="ms-notification-routing">
          {deliveries.slice(0, 8).map((delivery) => (
            <div
              className="ms-notification-routing__row ms-notification-routing__row--delivery"
              key={delivery.id}
            >
              <span>{delivery.eventType}</span>
              <Badge tone={delivery.channel === 'weekly_digest' ? 'info' : 'neutral'}>
                {delivery.channel === 'weekly_digest'
                  ? t('notifications.delivery.channel.digest')
                  : t('notifications.delivery.channel.email')}
              </Badge>
              <Badge tone={deliveryStatusTone(delivery.status)}>{deliveryStatusLabel(delivery.status)}</Badge>
              <span>{delivery.user?.email ?? delivery.userId}</span>
              <span>{delivery.processedAt ? formatDate(delivery.processedAt) : formatDate(delivery.scheduledFor)}</span>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          title={t('notifications.delivery.emptyTitle')}
          description={t('notifications.delivery.emptyDescription')}
        />
      )}
    </section>
  );
}

function NotificationDeliveryReadiness({ readiness }: { readiness: NotificationDeliveryReadinessRecord }) {
  return (
    <section className="ms-empty" aria-labelledby="smtp-readiness-heading">
      <div className="ms-section__header">
        <div>
          <h3 id="smtp-readiness-heading">{t('notifications.readiness.title')}</h3>
          <p>{t('notifications.readiness.description')}</p>
        </div>
        <Badge tone={readinessTone(readiness.status)}>{readinessStatusLabel(readiness.status)}</Badge>
      </div>
      <div className="ms-notification-routing">
        <div className="ms-notification-routing__row ms-notification-routing__row--delivery">
          <span>{readiness.smtp.adapter}</span>
          <Badge tone={readiness.summary.rolloutGateEnabled ? 'success' : 'warning'}>
            {readiness.smtp.rolloutGateEnv}: {readiness.summary.rolloutGateEnabled ? 'on' : 'off'}
          </Badge>
          <Badge tone={readiness.summary.dryRun ? 'neutral' : 'info'}>
            {readiness.summary.dryRun ? t('notifications.readiness.dryRunOn') : t('notifications.readiness.dryRunOff')}
          </Badge>
          <span>
            {readiness.summary.blockerCount} {t('notifications.readiness.blockers')}
          </span>
        </div>
        <div className="ms-notification-routing__row ms-notification-routing__row--delivery">
          <span>{readiness.smtp.env.hostEnv}</span>
          <Badge tone={readiness.smtp.env.hostConfigured ? 'success' : 'warning'}>
            {readiness.smtp.env.hostConfigured ? t('notifications.readiness.configured') : t('notifications.readiness.missing')}
          </Badge>
          <span>{readiness.smtp.env.usernameEnv}</span>
          <Badge tone={readiness.smtp.env.usernameConfigured ? 'success' : 'warning'}>
            {readiness.smtp.env.usernameConfigured ? t('notifications.readiness.configured') : t('notifications.readiness.missing')}
          </Badge>
          <span>{readiness.smtp.env.passwordEnv}</span>
          <Badge tone={readiness.smtp.env.passwordConfigured ? 'success' : 'warning'}>
            {readiness.smtp.env.passwordConfigured ? t('notifications.readiness.configured') : t('notifications.readiness.missing')}
          </Badge>
        </div>
        <div className="ms-notification-routing__row ms-notification-routing__row--delivery">
          <span>{t('notifications.readiness.scheduler')}</span>
          <Badge tone={readiness.scheduler.recent ? 'success' : readiness.scheduler.lastRunAt ? 'warning' : 'neutral'}>
            {schedulerStatusLabel(readiness.scheduler.status)}
          </Badge>
          <span>
            {readiness.scheduler.queue.duePendingJobs} {t('notifications.readiness.pendingJobs')}
          </span>
          <span>
            {readiness.scheduler.queue.failedJobs} {t('notifications.readiness.failedJobs')}
          </span>
          <span>
            {readiness.scheduler.lastRunAt ?? t('notifications.readiness.noLastRun')}
          </span>
        </div>
      </div>
      <div className="ms-list">
        {readiness.smtp.blockers.slice(0, 3).map((blocker) => (
          <article className="ms-list__row" key={blocker}>
            <div>
              <h3>{t('notifications.readiness.blocker')}</h3>
              <p>{blocker}</p>
            </div>
            <Badge tone="warning">{t('dashboard.status.blocked')}</Badge>
          </article>
        ))}
        {readiness.smtp.blockers.length === 0 ? (
          <article className="ms-list__row">
            <div>
              <h3>{t('notifications.readiness.readyTitle')}</h3>
              <p>{readiness.smtp.runbook[0]}</p>
            </div>
            <Badge tone="success">{t('dashboard.status.ready')}</Badge>
          </article>
        ) : null}
      </div>
    </section>
  );
}

function NotificationDeliveryDiagnostics({
  diagnostics,
  isSaving,
  onRetryDelivery
}: {
  diagnostics: NotificationDeliveryDiagnosticsRecord;
  isSaving: boolean;
  onRetryDelivery: (deliveryId: string) => void;
}) {
  const failedChecks = diagnostics.checks.filter((check) => !check.passed);
  const canRetry = ['failed', 'skipped'].includes(diagnostics.delivery.status);

  return (
    <section className="ms-empty" aria-labelledby="delivery-diagnostics-heading">
      <div className="ms-section__header">
        <div>
          <h3 id="delivery-diagnostics-heading">{t('notifications.diagnostics.title')}</h3>
          <p>
            {diagnostics.delivery.eventType} · {diagnostics.providerState.name}
          </p>
        </div>
        <Badge tone={deliveryStatusTone(diagnostics.delivery.status)}>
          {deliveryStatusLabel(diagnostics.delivery.status)}
        </Badge>
      </div>
      {diagnostics.providerResponse ? (
        <div className="ms-notification-routing">
          <div className="ms-notification-routing__row ms-notification-routing__row--delivery">
            <span>
              {t('notifications.diagnostics.providerResponse')}: {diagnostics.providerResponse.category}
            </span>
            <Badge tone={diagnostics.providerResponse.retryable ? 'warning' : 'info'}>
              {diagnostics.providerResponse.retryable
                ? t('notifications.diagnostics.retryable')
                : t('notifications.diagnostics.notRetryable')}
            </Badge>
          </div>
        </div>
      ) : null}
      {diagnostics.providerEvents.length > 0 ? (
        <div className="ms-notification-routing">
          {diagnostics.providerEvents.slice(0, 3).map((event, index) => (
            <div
              className="ms-notification-routing__row ms-notification-routing__row--delivery"
              key={event.providerEventId ?? `${event.eventType}-${index}`}
            >
              <span>
                {t('notifications.diagnostics.providerEvent')}: {event.eventType ?? 'provider_event'}
              </span>
              <Badge tone={event.eventType === 'deferred' ? 'warning' : 'info'}>
                {event.occurredAt ?? event.receivedAt ?? t('notifications.readiness.noLastRun')}
              </Badge>
              {event.message ? <span>{event.message}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
      <div className="ms-notification-routing">
        {diagnostics.checks.slice(0, 4).map((check) => (
          <div className="ms-notification-routing__row ms-notification-routing__row--delivery" key={check.key}>
            <span>{check.label}</span>
            <Badge tone={check.passed ? 'success' : 'warning'}>
              {check.passed
                ? t('notifications.diagnostics.passed')
                : t('notifications.diagnostics.needsAction')}
            </Badge>
          </div>
        ))}
      </div>
      <div className="ms-list">
        {diagnostics.recommendedActions.slice(0, 3).map((action) => (
          <article className="ms-list__row" key={action}>
            <div>
              <h3>{t('notifications.diagnostics.action')}</h3>
              <p>{action}</p>
            </div>
            <Badge tone={failedChecks.length > 0 ? 'warning' : 'info'}>
              {failedChecks.length > 0
                ? `${failedChecks.length} ${t('notifications.diagnostics.failedChecks')}`
                : t('dashboard.status.ready')}
            </Badge>
          </article>
        ))}
      </div>
      {canRetry ? (
        <div className="ms-row-actions">
          <Button
            disabled={isSaving}
            onClick={() => onRetryDelivery(diagnostics.delivery.id)}
            size="sm"
            type="button"
            variant="secondary"
          >
            {t('notifications.diagnostics.retry')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function NotificationsStatusBadge({
  state,
  unreadCount
}: {
  state: NotificationsState;
  unreadCount: number;
}) {
  if (state.status === 'ready') {
    return (
      <Badge tone={unreadCount > 0 ? 'warning' : 'success'}>
        {unreadCount > 0
          ? `${unreadCount} ${t('notifications.status.unread')}`
          : t('notifications.status.clear')}
      </Badge>
    );
  }

  if (state.status === 'anonymous') {
    return <Badge tone="warning">{t('dashboard.status.signInRequired')}</Badge>;
  }

  if (state.status === 'error') {
    return <Badge tone="danger">{t('dashboard.status.apiIssue')}</Badge>;
  }

  return <Badge tone="neutral">{t('common.loading')}</Badge>;
}

function deliveryStatusTone(status: NotificationDeliveryJobRecord['status']) {
  if (status === 'delivered') {
    return 'success';
  }

  if (status === 'failed') {
    return 'danger';
  }

  if (status === 'skipped') {
    return 'neutral';
  }

  return 'warning';
}

function deliveryStatusLabel(status: NotificationDeliveryJobRecord['status']) {
  if (status === 'delivered') {
    return t('notifications.delivery.status.delivered');
  }

  if (status === 'failed') {
    return t('notifications.delivery.status.failed');
  }

  if (status === 'skipped') {
    return t('notifications.delivery.status.skipped');
  }

  return t('notifications.delivery.status.pending');
}

function notificationProviderStatusLabel(status: NotificationDeliveryProviderRecord['status']) {
  if (status === 'ready') {
    return t('notifications.provider.status.ready');
  }

  if (status === 'disabled') {
    return t('notifications.provider.status.disabled');
  }

  return t('notifications.provider.status.needsSetup');
}

function readinessTone(status: NotificationDeliveryReadinessRecord['status']) {
  if (status === 'ready') {
    return 'success';
  }

  if (status === 'blocked' || status === 'dry_run') {
    return 'warning';
  }

  return 'neutral';
}

function readinessStatusLabel(status: NotificationDeliveryReadinessRecord['status']) {
  if (status === 'ready') {
    return t('notifications.readiness.status.ready');
  }

  if (status === 'blocked') {
    return t('notifications.readiness.status.blocked');
  }

  if (status === 'dry_run') {
    return t('notifications.readiness.status.dryRun');
  }

  return t('notifications.readiness.status.disabled');
}

function schedulerStatusLabel(status: NotificationDeliveryReadinessRecord['scheduler']['status']) {
  if (status === 'recent') {
    return t('notifications.readiness.scheduler.recent');
  }

  if (status === 'stale') {
    return t('notifications.readiness.scheduler.stale');
  }

  return t('notifications.readiness.scheduler.notSeen');
}

function deliveryChannelLabel(channel: NotificationDeliveryProviderRecord['channels'][number]) {
  if (channel === 'weekly_digest') {
    return t('notifications.delivery.channel.digest');
  }

  return t('notifications.delivery.channel.email');
}

function LoadingNotifications() {
  return (
    <section className="ms-section">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </section>
  );
}

function AnonymousNotifications() {
  return (
    <EmptyState
      title={t('notifications.authRequired.title')}
      description={t('notifications.authRequired.description')}
      actions={
        <>
          <Button variant="primary" onClick={() => (window.location.href = '/login')}>
            {t('auth.login.submit')}
          </Button>
          <Button variant="secondary" onClick={() => (window.location.href = '/register')}>
            {t('auth.register.submit')}
          </Button>
        </>
      }
    />
  );
}

function ErrorNotifications({ message }: { message: string }) {
  return (
    <EmptyState title={t('notifications.error.title')} description={t('notifications.error.loadFailed')}>
      <p className="ms-inline-error">{message}</p>
    </EmptyState>
  );
}

function NotificationList({
  isSaving,
  notifications,
  onMarkRead
}: {
  isSaving: boolean;
  notifications: NotificationRecord[];
  onMarkRead: (notificationId: string) => void;
}) {
  if (notifications.length === 0) {
    return (
      <EmptyState
        title={t('notifications.empty.title')}
        description={t('notifications.empty.description')}
      />
    );
  }

  return (
    <section className="ms-section" aria-labelledby="notifications-list-heading">
      <div className="ms-section__header">
        <div>
          <h2 id="notifications-list-heading">{t('notifications.list.title')}</h2>
          <p>{t('notifications.list.description')}</p>
        </div>
      </div>
      <div className="ms-log-list ms-notification-list">
        {notifications.map((notification) => (
          <article
            className="ms-log-list__row ms-notification-row"
            data-status={notification.status}
            key={notification.id}
          >
            <div>
              <div className="ms-notification-row__title">
                <h3>{notification.title}</h3>
                <Badge tone={notification.status === 'unread' ? 'warning' : 'neutral'}>
                  {notification.status === 'unread'
                    ? t('notifications.status.badgeUnread')
                    : t('notifications.status.badgeRead')}
                </Badge>
              </div>
              <p>{notification.body}</p>
              <div className="ms-notification-row__meta">
                <span>{notification.type}</span>
                <span>{notification.entityType ?? t('notifications.value.noEntity')}</span>
                <span>{formatDate(notification.createdAt)}</span>
              </div>
            </div>
            <div className="ms-publishing-event-state">
              {notification.status === 'unread' ? (
                <Button
                  disabled={isSaving}
                  onClick={() => onMarkRead(notification.id)}
                  size="sm"
                  variant="secondary"
                >
                  {t('notifications.action.markRead')}
                </Button>
              ) : (
                <Badge tone="success">{t('notifications.status.clear')}</Badge>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
}
