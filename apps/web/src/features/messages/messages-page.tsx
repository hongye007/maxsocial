'use client';

import { useEffect, useMemo, useState } from 'react';

import {
  ApiError,
  getCurrentUser,
  listNotifications,
  markNotificationsRead,
  type CurrentUserResponse,
  type NotificationRecord
} from '../../lib/api/client';
import { t } from '../../lib/i18n';
import { Badge, Button, EmptyState, Input, Select, Skeleton } from '../../ui/primitives';
import { PageHeader } from '../../ui/patterns';

type MessagesState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'ready'; messages: NotificationRecord[]; session: CurrentUserResponse; workspaceId: string }
  | { status: 'error'; message: string };

const messagesPageSize = 10;

export function MessagesPage() {
  const [state, setState] = useState<MessagesState>({ status: 'loading' });
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [page, setPage] = useState(1);

  useEffect(() => {
    void loadMessages();
  }, []);

  useEffect(() => {
    setPage(1);
  }, [query, statusFilter, typeFilter]);

  async function loadMessages() {
    try {
      setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
      const session = await getCurrentUser();
      const workspaceId = session.workspaces[0]?.id;

      if (!workspaceId) {
        setState({ status: 'error', message: t('messages.error.noWorkspace') });
        return;
      }

      const messages = await listNotifications(workspaceId);
      setState({ status: 'ready', messages, session, workspaceId });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setState({ status: 'anonymous' });
        return;
      }

      setState({
        status: 'error',
        message: caught instanceof Error ? caught.message : t('messages.error.loadFailed')
      });
    }
  }

  async function handleMarkRead(messageIds?: string[]) {
    if (state.status !== 'ready' || isSaving) {
      return;
    }

    setActionError(null);
    setIsSaving(true);
    try {
      await markNotificationsRead(state.workspaceId, messageIds);
      await loadMessages();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('messages.error.markReadFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  const workspace = state.status === 'ready' ? state.session.workspaces[0] : undefined;
  const unreadCount = useMemo(
    () => (state.status === 'ready' ? state.messages.filter((message) => message.status === 'unread').length : 0),
    [state]
  );

  return (
    <div className="ms-resource-page ms-notifications-page">
      <PageHeader
        actions={
          <>
            <Button variant="secondary" onClick={() => void loadMessages()}>
              {t('messages.header.refresh')}
            </Button>
            <Button
              disabled={state.status !== 'ready' || unreadCount === 0}
              isLoading={isSaving}
              onClick={() => void handleMarkRead()}
              variant="primary"
            >
              {t('messages.header.markAllRead')}
            </Button>
          </>
        }
        description={t('messages.header.description')}
        eyebrow={workspace?.name ?? t('app.workspace')}
        status={<MessagesStatusBadge state={state} unreadCount={unreadCount} />}
        title={t('messages.header.title')}
      />

      {actionError ? <p className="ms-inline-error">{actionError}</p> : null}
      {state.status === 'loading' ? <LoadingMessages /> : null}
      {state.status === 'anonymous' ? (
        <EmptyState title={t('messages.authRequired.title')} description={t('messages.authRequired.description')} />
      ) : null}
      {state.status === 'error' ? (
        <EmptyState title={t('messages.error.title')} description={t('messages.error.loadFailed')}>
          <p className="ms-inline-error">{state.message}</p>
        </EmptyState>
      ) : null}
      {state.status === 'ready' ? (
        <MessageList
          isSaving={isSaving}
          messages={state.messages}
          onMarkRead={(messageId) => void handleMarkRead([messageId])}
          onPageChange={setPage}
          onQueryChange={setQuery}
          onStatusFilterChange={setStatusFilter}
          onTypeFilterChange={setTypeFilter}
          page={page}
          query={query}
          statusFilter={statusFilter}
          typeFilter={typeFilter}
        />
      ) : null}
    </div>
  );
}

function MessagesStatusBadge({ state, unreadCount }: { state: MessagesState; unreadCount: number }) {
  if (state.status === 'ready') {
    return (
      <Badge tone={unreadCount > 0 ? 'warning' : 'success'}>
        {unreadCount > 0 ? `${unreadCount} ${t('messages.status.unread')}` : t('messages.status.clear')}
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

function LoadingMessages() {
  return (
    <section className="ms-section">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </section>
  );
}

function MessageList({
  isSaving,
  messages,
  onMarkRead,
  onPageChange,
  onQueryChange,
  onStatusFilterChange,
  onTypeFilterChange,
  page,
  query,
  statusFilter,
  typeFilter
}: {
  isSaving: boolean;
  messages: NotificationRecord[];
  onMarkRead: (messageId: string) => void;
  onPageChange: (page: number) => void;
  onQueryChange: (value: string) => void;
  onStatusFilterChange: (value: string) => void;
  onTypeFilterChange: (value: string) => void;
  page: number;
  query: string;
  statusFilter: string;
  typeFilter: string;
}) {
  const typeOptions = useMemo(() => buildUniqueOptions(messages.map((message) => message.type)), [messages]);
  const filteredMessages = useMemo(
    () =>
      messages.filter((message) => {
        if (statusFilter !== 'all' && message.status !== statusFilter) {
          return false;
        }

        if (typeFilter !== 'all' && message.type !== typeFilter) {
          return false;
        }

        return matchesQuery(
          [message.title, message.body, message.type, message.entityType, message.entityId, message.createdAt],
          query
        );
      }),
    [messages, query, statusFilter, typeFilter]
  );
  const pageCount = Math.max(1, Math.ceil(filteredMessages.length / messagesPageSize));
  const safePage = Math.min(page, pageCount);
  const visibleMessages = filteredMessages.slice((safePage - 1) * messagesPageSize, safePage * messagesPageSize);

  if (messages.length === 0) {
    return (
      <section className="ms-section" aria-labelledby="messages-empty-heading">
        <EmptyState
          title={t('messages.empty.title')}
          description={t('messages.empty.description')}
          titleId="messages-empty-heading"
        />
      </section>
    );
  }

  return (
    <section className="ms-section" aria-labelledby="messages-list-heading">
      <div className="ms-section__header">
        <div>
          <h2 id="messages-list-heading">{t('messages.list.title')}</h2>
          <p>{t('messages.list.description')}</p>
        </div>
        <span className="ms-resource-list__count">{formatResultSummary(filteredMessages.length, messages.length)}</span>
      </div>
      <div className="ms-resource-toolbar" role="search">
        <Input
          label={t('messages.filter.search')}
          name="messages-search"
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t('messages.filter.searchPlaceholder')}
          type="search"
          value={query}
        />
        <Select
          label={t('messages.filter.status')}
          name="messages-status-filter"
          onChange={(event) => onStatusFilterChange(event.target.value)}
          value={statusFilter}
        >
          <option value="all">{t('messages.filter.allStatuses')}</option>
          <option value="unread">{t('messages.status.badgeUnread')}</option>
          <option value="read">{t('messages.status.badgeRead')}</option>
        </Select>
        <Select
          label={t('messages.filter.type')}
          name="messages-type-filter"
          onChange={(event) => onTypeFilterChange(event.target.value)}
          value={typeFilter}
        >
          <option value="all">{t('messages.filter.allTypes')}</option>
          {typeOptions.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </Select>
      </div>
      {visibleMessages.length === 0 ? (
        <EmptyState title={t('messages.empty.filteredTitle')} description={t('messages.empty.filteredDescription')} />
      ) : null}
      <div className="ms-log-list ms-notification-list">
        {visibleMessages.map((message) => (
          <article className="ms-log-list__row ms-notification-row" data-status={message.status} key={message.id}>
            <div className="ms-resource-row__main">
              <div className="ms-notification-row__title">
                <h3>{message.title}</h3>
                <Badge tone={message.status === 'unread' ? 'warning' : 'neutral'}>
                  {message.status === 'unread'
                    ? t('messages.status.badgeUnread')
                    : t('messages.status.badgeRead')}
                </Badge>
              </div>
              <p className="ms-resource-row__description">{message.body}</p>
              <div className="ms-notification-row__meta">
                <span>{message.type}</span>
                <span>{message.entityType ?? t('messages.value.noEntity')}</span>
                <span>{formatDate(message.createdAt)}</span>
              </div>
            </div>
            <div className="ms-publishing-event-state">
              {message.status === 'unread' ? (
                <Button disabled={isSaving} onClick={() => onMarkRead(message.id)} size="sm" variant="secondary">
                  {t('messages.action.markRead')}
                </Button>
              ) : (
                <Badge tone="success">{t('messages.status.clear')}</Badge>
              )}
            </div>
          </article>
        ))}
      </div>
      <ResourcePagination
        count={filteredMessages.length}
        onPageChange={onPageChange}
        page={safePage}
        pageCount={pageCount}
        pageSize={messagesPageSize}
      />
    </section>
  );
}

function buildUniqueOptions(values: Array<string | null | undefined>) {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value)))).sort((a, b) =>
    a.localeCompare(b)
  );
}

function matchesQuery(values: Array<string | null | undefined>, query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return true;
  }

  return values.some((value) => value?.toLowerCase().includes(normalizedQuery));
}

function ResourcePagination({
  count,
  onPageChange,
  page,
  pageCount,
  pageSize
}: {
  count: number;
  onPageChange: (page: number) => void;
  page: number;
  pageCount: number;
  pageSize: number;
}) {
  if (count === 0) {
    return null;
  }

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, count);

  return (
    <div className="ms-resource-pagination">
      <span>{formatPaginationRange(start, end, count)}</span>
      <div>
        <Button disabled={page <= 1} onClick={() => onPageChange(page - 1)} size="sm" variant="secondary">
          {t('common.pagination.previous')}
        </Button>
        <Badge tone="neutral">
          {page} / {pageCount}
        </Badge>
        <Button disabled={page >= pageCount} onClick={() => onPageChange(page + 1)} size="sm" variant="secondary">
          {t('common.pagination.next')}
        </Button>
      </div>
    </div>
  );
}

function formatResultSummary(filtered: number, total: number) {
  return filtered === total ? `${total}` : `${filtered} / ${total}`;
}

function formatPaginationRange(start: number, end: number, count: number) {
  return `${start}-${end} / ${count}`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
}
