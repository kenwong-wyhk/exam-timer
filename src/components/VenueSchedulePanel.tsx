import { memo, useId, useMemo } from 'react';
import { Calculator, Check, Layers, MapPin, X } from 'lucide-react';
import type { ExamItem } from '../types';
import {
  addMinutesToScheduleTime,
  formatExamBoardLabels,
  formatScheduleTime,
  formatWyhkDate,
  getCalculatorPolicy,
  getLanguageDisplayName,
  isCalculatorMismatch,
  resolveExamLanguage,
} from '../lib/languageUtils';
import {
  findActiveVenuesOnDate,
  findNextDateForVenue,
  getSessionTimeStatus,
  getVenueFloorLabel,
  getVenueMapColumn,
  getVenueRoomCode,
  type SessionTimeStatus,
  type VenueExamSession,
  type VenueGroup,
} from '../lib/venueUtils';
import { useModalDialog } from '../hooks/useModalDialog';

export interface VenueSchedulePanelProps {
  isOpen: boolean;
  mode: 'rooms' | 'slots';
  exams: ExamItem[];
  venueGroups: VenueGroup[];
  selectedVenue: string | null;
  selectedDate: string;
  sessions: VenueExamSession[];
  todayIso: string;
  nowMs: number;
  activeExamId: string | null;
  dualMode: boolean;
  secondaryExamId: string | null;
  theme: 'dark' | 'light';
  clockFormat: '24h' | '12h';
  onSelectVenue: (venue: string) => void;
  onSelectDate: (isoDate: string) => void;
  onSwitchMode: (mode: 'rooms' | 'slots') => void;
  onClose: () => void;
  onLoadSession: (
    session: VenueExamSession,
    loadMode?: 'auto' | 'primaryOnly' | 'secondaryOnly',
  ) => void;
}

function getExamEndHhmm(exam: ExamItem): string {
  return (
    exam.scheduledEnd?.trim() ||
    addMinutesToScheduleTime(exam.scheduledStart, exam.duration) ||
    ''
  );
}

function formatDayOfWeekShort(isoDate: string, exams: ExamItem[]): string {
  const fromTimetable = exams.find((e) => e.examDate === isoDate && e.examDay)?.examDay;
  if (fromTimetable) return fromTimetable;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const dt = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('en-US', { weekday: 'short' });
}

export const VenueSchedulePanel = memo(function VenueSchedulePanel({
  isOpen,
  mode,
  exams,
  venueGroups,
  selectedVenue,
  selectedDate,
  sessions,
  todayIso,
  nowMs,
  activeExamId,
  dualMode,
  secondaryExamId,
  theme,
  clockFormat,
  onSelectVenue,
  onSelectDate,
  onSwitchMode,
  onClose,
  onLoadSession,
}: VenueSchedulePanelProps) {
  const titleId = useId();
  const dialogRef = useModalDialog({
    isOpen,
    onClose,
    allowBackdropDismiss: true,
    allowEscape: true,
  });

  const activeVenuesOnSelectedDate = useMemo(
    () => findActiveVenuesOnDate(exams, selectedDate),
    [exams, selectedDate],
  );

  const activeVenueSet = useMemo(
    () => new Set(activeVenuesOnSelectedDate.map((v) => v.toLowerCase())),
    [activeVenuesOnSelectedDate],
  );

  const nextDateForSelectedVenue = useMemo(
    () =>
      selectedVenue
        ? findNextDateForVenue(exams, selectedVenue, selectedDate || todayIso)
        : null,
    [exams, selectedVenue, selectedDate, todayIso],
  );

  const fallbackAnyDateForSelectedVenue = useMemo(() => {
    if (!selectedVenue || nextDateForSelectedVenue) return null;
    return findNextDateForVenue(exams, selectedVenue, '');
  }, [exams, selectedVenue, nextDateForSelectedVenue]);

  const sessionStatuses = useMemo<SessionTimeStatus[]>(
    () => sessions.map((s) => getSessionTimeStatus(s, nowMs, todayIso)),
    [sessions, nowMs, todayIso],
  );

  const firstUpcomingIdx = sessionStatuses.indexOf('upcoming');
  const selectedDayShort = formatDayOfWeekShort(selectedDate, exams);
  const effectiveMode: 'rooms' | 'slots' = !selectedVenue ? 'rooms' : mode;

  const assignedVenue = selectedVenue ?? '';
  const selectedRoomCode = assignedVenue ? getVenueRoomCode(assignedVenue) : null;
  const selectedFloorLabel = assignedVenue ? getVenueFloorLabel(assignedVenue) : null;
  const selectedRoomMeta = [selectedRoomCode, selectedFloorLabel].filter(Boolean).join(' · ');

  return (
    <dialog
      ref={dialogRef}
      data-theme={theme}
      data-testid="venue-schedule-panel"
      aria-labelledby={titleId}
      className="wyhk-modal w-[calc(100vw-1.5rem)] max-w-5xl"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {isOpen && (
        <div className="instrument-frame flex max-h-[90dvh] w-full flex-col overflow-hidden border-edge-strong! text-ink">
          {effectiveMode === 'rooms' ? (
            <>
              {/* MODE A: ROOM / VENUE PICKER — Fixed Header + Scrollable Body */}
              <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-edge-subtle px-4 py-3.5 sm:px-5">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-control bg-gold-btn text-gold-btn-text"
                    >
                      <MapPin className="h-4 w-4" />
                    </span>
                    <h2 id={titleId} className="text-base font-extrabold tracking-tight text-ink">
                      Select This Room / Venue
                    </h2>
                  </div>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted max-w-prose">
                    <span>Saved on this laptop only.</span>
                    {selectedDate && activeVenuesOnSelectedDate.length > 0 && (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-ink-secondary">
                        <span
                          aria-hidden="true"
                          className="inline-block h-2 w-2 rounded-[2px] bg-gold-text"
                        />
                        Has exams on {formatWyhkDate(selectedDate, true)}
                      </span>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  data-testid="venue-popover-close-btn"
                  aria-label="Close room picker"
                  className="btn-instrument inline-flex min-h-9 items-center gap-1 border border-secondary-btn-border bg-secondary-btn px-3 py-1.5 text-xs font-bold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Close
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {venueGroups.map((group) => {
                  const isMappedFloorGroup =
                    group.label.endsWith('/F Classrooms') &&
                    group.venues.every((v) => getVenueMapColumn(v) !== null);
                  const colSlots: Array<string | null> = isMappedFloorGroup
                    ? Array.from(
                        { length: 8 },
                        (_, colIdx) =>
                          group.venues.find((v) => getVenueMapColumn(v) === colIdx) ?? null,
                      )
                    : [];

                  const renderVenueTile = (
                    venue: string,
                    stacked: boolean,
                    testIdPrefix: string,
                  ) => {
                    const isAssigned = selectedVenue?.toLowerCase() === venue.toLowerCase();
                    const hasExamOnDate = activeVenueSet.has(venue.toLowerCase());
                    const roomCode = getVenueRoomCode(venue);
                    return (
                      <button
                        key={venue}
                        type="button"
                        data-testid={`${testIdPrefix}-${venue}`}
                        aria-pressed={isAssigned}
                        onClick={() => onSelectVenue(venue)}
                        className={`btn-instrument ${
                          stacked
                            ? 'flex min-h-12 w-full flex-col items-center justify-center gap-0.5 border px-2 py-2.5 text-center'
                            : 'inline-flex min-h-11 items-center gap-1.5 border px-3.5 py-2'
                        } text-xs sm:text-sm font-bold cursor-pointer ${
                          isAssigned
                            ? 'border-status-paused-border bg-gold-btn text-gold-btn-text'
                            : hasExamOnDate
                              ? 'border-edge-strong bg-secondary-btn text-secondary-btn-text hover:bg-secondary-btn-hover'
                              : 'border-edge-subtle bg-surface-muted text-ink-muted hover:border-edge-strong hover:text-ink'
                        }`}
                      >
                        <span>{venue}</span>
                        <span className="inline-flex items-center gap-1">
                          {roomCode && (
                            <span
                              className={`text-[11px] font-semibold ${
                                isAssigned ? 'text-gold-btn-text' : 'text-ink-muted'
                              }`}
                            >
                              {roomCode}
                            </span>
                          )}
                          {hasExamOnDate && !isAssigned && (
                            <span
                              aria-hidden="true"
                              title={`Has exams on ${formatWyhkDate(selectedDate, true)}`}
                              className="h-1.5 w-1.5 rounded-[2px] bg-gold-text"
                            />
                          )}
                        </span>
                      </button>
                    );
                  };

                  return (
                    <div key={group.label}>
                      <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-gold-text">
                        {group.label}
                      </h3>

                      {isMappedFloorGroup ? (
                        <>
                          <div className="hidden lg:grid lg:grid-cols-[repeat(6,minmax(0,1fr))_auto_repeat(2,minmax(0,1fr))] lg:items-stretch gap-2">
                            {colSlots.slice(0, 6).map((venue, colIdx) =>
                              venue ? (
                                renderVenueTile(venue, true, 'venue-pill')
                              ) : (
                                <div key={`${group.label}-empty-${colIdx}`} aria-hidden="true" />
                              ),
                            )}

                            <div
                              aria-hidden="true"
                              className="flex items-center justify-center rounded-control border border-dashed border-edge-subtle bg-surface-muted px-2 text-[11px] font-bold uppercase tracking-wider text-ink-muted select-none"
                            >
                              Stairs A
                            </div>

                            {colSlots.slice(6, 8).map((venue, idx) =>
                              venue ? (
                                renderVenueTile(venue, true, 'venue-pill')
                              ) : (
                                <div
                                  key={`${group.label}-empty-${6 + idx}`}
                                  aria-hidden="true"
                                />
                              ),
                            )}
                          </div>

                          <div className="flex flex-wrap gap-2 lg:hidden">
                            {group.venues.map((venue) =>
                              renderVenueTile(venue, false, 'venue-pill-compact'),
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {group.venues.map((venue) =>
                            renderVenueTile(venue, false, 'venue-pill'),
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              {/* MODE B: EXAM SLOTS PICKER — Fixed Header + Scrollable Body */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-edge-subtle px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id={titleId}
                    className="inline-flex items-center gap-1.5 rounded-control bg-gold-btn px-3 py-1.5 text-xs sm:text-sm font-extrabold text-gold-btn-text"
                  >
                    <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span data-testid="assigned-venue-label">{assignedVenue}</span>
                    {selectedRoomMeta && (
                      <span className="text-[11px] font-semibold">({selectedRoomMeta})</span>
                    )}
                  </h2>

                  <span className="text-xs font-bold text-ink-secondary">
                    · {formatWyhkDate(selectedDate, false)}
                    {selectedDayShort ? ` (${selectedDayShort})` : ''}
                  </span>

                  <button
                    type="button"
                    onClick={() => onSwitchMode('rooms')}
                    data-testid="change-venue-btn"
                    className="btn-instrument inline-flex min-h-9 items-center border border-secondary-btn-border bg-secondary-btn px-2.5 py-1.5 text-xs font-bold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
                  >
                    Change Room
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-ink-muted">
                    {sessions.length === 0
                      ? 'No exams'
                      : `${sessions.length} ${sessions.length === 1 ? 'slot' : 'slots'}`}
                  </span>
                  <button
                    type="button"
                    onClick={onClose}
                    data-testid="venue-popover-close-btn"
                    aria-label="Close exam slots dialog"
                    className="btn-instrument inline-flex min-h-9 items-center gap-1 border border-secondary-btn-border bg-secondary-btn px-3 py-1.5 text-xs font-bold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Close
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              {/* Empty-Day Helpful Recovery */}
              {sessions.length === 0 && (
                <div
                  data-testid="venue-empty-state"
                  className="rounded-frame border border-dashed border-edge-strong bg-surface-muted p-4 text-ink-secondary"
                >
                  <p className="text-xs sm:text-sm font-bold text-ink">
                    No examinations scheduled in <span className="underline">{assignedVenue}</span>{' '}
                    on {formatWyhkDate(selectedDate, false)}
                    {selectedDayShort ? ` (${selectedDayShort})` : ''}.
                  </p>

                  {(nextDateForSelectedVenue || fallbackAnyDateForSelectedVenue) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="venue-jump-next-date-btn"
                        onClick={() => {
                          const target =
                            nextDateForSelectedVenue ?? fallbackAnyDateForSelectedVenue;
                          if (target) onSelectDate(target);
                        }}
                        className="btn-instrument inline-flex min-h-9 items-center bg-gold-btn px-3.5 py-1.5 text-xs font-bold text-gold-btn-text hover:bg-gold-btn-hover cursor-pointer"
                      >
                        {nextDateForSelectedVenue
                          ? `Next ${assignedVenue} exam: ${formatWyhkDate(nextDateForSelectedVenue, true)}`
                          : `Jump to ${assignedVenue} on ${formatWyhkDate(fallbackAnyDateForSelectedVenue!, true)}`}
                      </button>
                    </div>
                  )}

                  {activeVenuesOnSelectedDate.length > 0 && (
                    <div className="mt-3.5 space-y-2 border-t border-edge-subtle pt-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                        Active venues on {formatWyhkDate(selectedDate, true)} (
                        {activeVenuesOnSelectedDate.length})
                      </div>
                      <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pr-1">
                        {activeVenuesOnSelectedDate.map((v) => (
                          <button
                            key={v}
                            type="button"
                            data-testid={`active-venue-jump-${v}`}
                            onClick={() => onSelectVenue(v)}
                            className="btn-instrument inline-flex min-h-9 items-center border border-secondary-btn-border bg-secondary-btn px-2.5 py-1 text-xs font-bold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Session Cards — Semantic <article> with stretched primary <button> and sibling solo buttons (ZERO nested interactives) */}
              {sessions.length > 0 && (
                <div
                  className={`grid gap-3 ${
                    sessions.length > 1 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  {sessions.map((s, idx) => {
                    const status = sessionStatuses[idx];
                    const isUpNext = status === 'upcoming' && idx === firstUpcomingIdx;

                    const primary = s.primaryExam;
                    const secondary = s.secondaryExam;
                    const primaryLabels = formatExamBoardLabels(primary);
                    const secondaryLabels = secondary ? formatExamBoardLabels(secondary) : null;

                    const isLoadedFull =
                      s.isDual && secondary
                        ? activeExamId === primary.id &&
                          dualMode &&
                          secondaryExamId === secondary.id
                        : activeExamId === primary.id && !dualMode;

                    const isPrimarySoloLoaded =
                      s.isDual && !dualMode && activeExamId === primary.id;
                    const isSecondarySoloLoaded =
                      s.isDual && secondary !== null && !dualMode && activeExamId === secondary.id;

                    const pEnd = getExamEndHhmm(primary);
                    const sEnd = secondary ? getExamEndHhmm(secondary) : '';
                    const startFormatted = s.scheduledStart
                      ? formatScheduleTime(s.scheduledStart, clockFormat)
                      : 'Unscheduled';
                    const pEndFormatted = pEnd ? formatScheduleTime(pEnd, clockFormat) : '';
                    const sEndFormatted = sEnd ? formatScheduleTime(sEnd, clockFormat) : '';
                    const sameEnd = !secondary || pEnd === sEnd;

                    const lang1 = resolveExamLanguage(primary, null);
                    const lang2 = secondary ? resolveExamLanguage(secondary, null) : lang1;
                    const calcMismatch = secondary ? isCalculatorMismatch(primary, secondary) : false;
                    const calcPolicy = getCalculatorPolicy(primary);

                    let statusLabel = 'Scheduled';
                    let statusClasses =
                      'bg-status-info-bg text-status-info-text border-status-info-border';
                    if (status === 'now') {
                      statusLabel = 'Now';
                      statusClasses = 'bg-danger text-danger-on border-danger';
                    } else if (isUpNext) {
                      statusLabel = 'Up Next';
                      statusClasses =
                        'bg-status-warn-bg text-status-warn-text border-status-warn-border';
                    } else if (status === 'finished') {
                      statusLabel = 'Earlier';
                      statusClasses =
                        'bg-status-neutral-bg text-status-neutral-text border-status-neutral-border';
                    }

                    const primaryTitle = [primaryLabels.formLabel, primaryLabels.subjectLabel]
                      .filter(Boolean)
                      .join(' ');
                    const secondaryTitle =
                      secondaryLabels && secondary
                        ? [secondaryLabels.formLabel, secondaryLabels.subjectLabel]
                            .filter(Boolean)
                            .join(' ')
                        : '';

                    return (
                      <article
                        key={s.id}
                        className={`card-interactive group relative flex flex-col justify-between border p-3.5 text-left ${
                          isLoadedFull
                            ? 'border-gold-text bg-surface-active ring-1 ring-gold-text/50'
                            : status === 'finished'
                              ? 'border-edge-subtle bg-surface-muted hover:border-edge-strong hover:bg-surface-hover'
                              : 'border-edge bg-surface-elevated hover:border-edge-strong hover:bg-surface-hover'
                        }`}
                      >
                        {/* Primary stretched button covering the card (no nested interactive descendants!) */}
                        <button
                          type="button"
                          data-testid={`venue-session-card-${s.id}`}
                          onClick={() => onLoadSession(s, 'auto')}
                          aria-label={
                            s.isDual && secondary
                              ? `Load Dual Boards: ${primaryTitle} and ${secondaryTitle} (${startFormatted})`
                              : `Load ${primaryTitle} (${startFormatted})`
                          }
                          className="w-full text-left cursor-pointer after:absolute after:inset-0 after:rounded-frame after:content-['']"
                        >
                          {/* Top Tag Row */}
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-tag border px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide ${statusClasses}`}
                              >
                                {statusLabel}
                              </span>

                              <span className="text-xs sm:text-sm font-extrabold tabular-nums text-ink">
                                {startFormatted}
                                {sameEnd && pEndFormatted
                                  ? ` – ${pEndFormatted}`
                                  : !sameEnd && pEndFormatted && sEndFormatted
                                    ? ` – ${pEndFormatted} / ${sEndFormatted}`
                                    : ''}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {s.streamLabel && (
                                <span
                                  className={`rounded-tag border px-2 py-0.5 text-[11px] font-extrabold uppercase ${
                                    s.streamLabel === 'NCS'
                                      ? 'border-badge-ncs-border bg-badge-ncs-bg text-badge-ncs-text'
                                      : 'border-badge-reg-border bg-badge-reg-bg text-badge-reg-text'
                                  }`}
                                >
                                  {s.streamLabel}
                                </span>
                              )}

                              {isLoadedFull ? (
                                <span className="inline-flex items-center gap-1 rounded-tag bg-success px-2 py-0.5 text-[11px] font-extrabold uppercase text-success-on">
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                  Loaded
                                </span>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1 rounded-tag border px-2 py-0.5 text-[11px] font-extrabold uppercase ${
                                    s.isDual
                                      ? 'border-status-warn-border bg-status-warn-bg text-status-warn-text'
                                      : 'border-status-neutral-border bg-status-neutral-bg text-status-neutral-text'
                                  }`}
                                >
                                  {s.isDual && <Layers className="h-3 w-3" aria-hidden="true" />}
                                  {s.isDual ? 'Dual' : 'Solo'}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Subject Body */}
                          <div className="mt-2.5 space-y-1.5">
                            {!s.isDual || !secondaryLabels || !secondary ? (
                              <div className="flex items-start gap-2">
                                {primaryLabels.formLabel && (
                                  <span className="mt-0.5 shrink-0 rounded-tag bg-brand px-1.5 py-0.5 text-xs font-extrabold text-brand-on">
                                    {primaryLabels.formLabel}
                                  </span>
                                )}
                                <div className="min-w-0 leading-snug">
                                  <span className="text-sm sm:text-base font-extrabold text-ink">
                                    {primaryLabels.subjectLabel}
                                  </span>{' '}
                                  <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-ink-muted">
                                    ({primary.duration}m
                                    {primary.readingTime > 0
                                      ? ` +${primary.readingTime}m rdg`
                                      : ''}
                                    )
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="flex items-start gap-1.5 text-xs sm:text-sm leading-snug">
                                  <span className="mt-0.5 shrink-0 rounded-tag bg-brand px-1.5 py-0.5 text-[11px] font-extrabold text-brand-on">
                                    B1
                                  </span>
                                  <div className="min-w-0">
                                    <span className="font-extrabold text-ink">{primaryTitle}</span>{' '}
                                    <span className="whitespace-nowrap text-xs tabular-nums text-ink-muted">
                                      ({primary.duration}m
                                      {primary.readingTime > 0 ? `+${primary.readingTime}m` : ''}
                                      {!sameEnd && pEndFormatted ? ` · ends ${pEndFormatted}` : ''})
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-start gap-1.5 text-xs sm:text-sm leading-snug">
                                  <span className="mt-0.5 shrink-0 rounded-tag border border-status-warn-border bg-status-warn-bg px-1.5 py-0.5 text-[11px] font-extrabold text-status-warn-text">
                                    B2
                                  </span>
                                  <div className="min-w-0">
                                    <span className="font-extrabold text-ink">
                                      {secondaryTitle}
                                    </span>{' '}
                                    <span className="whitespace-nowrap text-xs tabular-nums text-ink-muted">
                                      ({secondary.duration}m
                                      {secondary.readingTime > 0
                                        ? `+${secondary.readingTime}m`
                                        : ''}
                                      {!sameEnd && sEndFormatted ? ` · ends ${sEndFormatted}` : ''})
                                    </span>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        </button>

                        {/* Metadata & Sibling Solo-Load Actions Footer (elevated above stretched button via z-10) */}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-edge-subtle pt-2.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded-tag border border-edge-subtle bg-surface px-2 py-0.5 font-semibold text-ink-secondary">
                              {lang1 === lang2
                                ? getLanguageDisplayName(lang1)
                                : `${getLanguageDisplayName(lang1)} / ${getLanguageDisplayName(lang2)}`}
                            </span>

                            {calcMismatch ? (
                              <span className="inline-flex items-center gap-1 rounded-tag border border-status-warn-border bg-status-warn-bg px-2 py-0.5 font-bold text-status-warn-text">
                                <Calculator className="h-3 w-3" aria-hidden="true" />
                                Split Calc
                              </span>
                            ) : calcPolicy !== 'neutral' ? (
                              <span
                                className={`inline-flex items-center gap-1 rounded-tag border px-2 py-0.5 font-bold ${
                                  calcPolicy === 'allowed'
                                    ? 'border-status-success-border bg-status-success-bg text-status-success-text'
                                    : 'border-status-crit-border bg-status-crit-bg text-status-crit-text'
                                }`}
                              >
                                <Calculator className="h-3 w-3" aria-hidden="true" />
                                {calcPolicy === 'allowed' ? 'Calc OK' : 'No Calc'}
                              </span>
                            ) : null}
                          </div>

                          {s.isDual && secondary ? (
                            <div className="relative z-10 flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-ink-muted">Solo:</span>
                              <button
                                type="button"
                                data-testid={`venue-only-primary-${s.id}`}
                                title={`Load ${primary.subject} solo`}
                                onClick={() => onLoadSession(s, 'primaryOnly')}
                                className={`btn-instrument inline-flex min-h-8 max-w-[165px] items-center border px-2 py-1 text-xs font-semibold cursor-pointer ${
                                  isPrimarySoloLoaded
                                    ? 'border-success bg-success text-success-on'
                                    : 'border-edge bg-surface/80 text-ink-secondary hover:border-edge-strong hover:bg-secondary-btn hover:text-secondary-btn-text'
                                }`}
                              >
                                <span className="truncate">
                                  {isPrimarySoloLoaded ? '✓ ' : ''}
                                  {primary.subject}
                                </span>
                              </button>
                              <button
                                type="button"
                                data-testid={`venue-only-secondary-${s.id}`}
                                title={`Load ${secondary.subject} solo`}
                                onClick={() => onLoadSession(s, 'secondaryOnly')}
                                className={`btn-instrument inline-flex min-h-8 max-w-[165px] items-center border px-2 py-1 text-xs font-semibold cursor-pointer ${
                                  isSecondarySoloLoaded
                                    ? 'border-success bg-success text-success-on'
                                    : 'border-edge bg-surface/80 text-ink-secondary hover:border-edge-strong hover:bg-secondary-btn hover:text-secondary-btn-text'
                                }`}
                              >
                                <span className="truncate">
                                  {isSecondarySoloLoaded ? '✓ ' : ''}
                                  {secondary.subject}
                                </span>
                              </button>
                            </div>
                          ) : (
                            <span
                              aria-hidden="true"
                              className={`text-xs font-extrabold ${
                                isLoadedFull
                                  ? 'text-gold-text'
                                  : 'text-brand-text group-hover:text-gold-text'
                              }`}
                            >
                              {isLoadedFull ? 'Loaded on Timer' : 'Click to Load →'}
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
              </div>
            </>
          )}
        </div>
      )}
    </dialog>
  );
});
