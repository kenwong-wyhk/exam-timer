import { useMemo } from 'react';
import {
  Calculator,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  MapPin,
  X,
} from 'lucide-react';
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
  getVenueRoomCode,
  type SessionTimeStatus,
  type VenueExamSession,
  type VenueGroup,
} from '../lib/venueUtils';

export interface VenueSchedulePanelProps {
  exams: ExamItem[];
  venueGroups: VenueGroup[];
  selectedVenue: string | null;
  selectedDate: string;
  availableDates: Array<[string, string]>;
  sessions: VenueExamSession[];
  todayIso: string;
  nowMs: number;
  isPickerOpen: boolean;
  isCollapsed: boolean;
  activeExam: ExamItem | null;
  secondaryExam: ExamItem | null;
  activeExamId: string | null;
  dualMode: boolean;
  secondaryExamId: string | null;
  theme: 'dark' | 'light';
  clockFormat: '24h' | '12h';
  onSelectVenue: (venue: string) => void;
  onSelectDate: (isoDate: string) => void;
  onTogglePicker: (open: boolean) => void;
  onToggleCollapse: () => void;
  onLoadSession: (
    session: VenueExamSession,
    loadMode?: 'auto' | 'primaryOnly' | 'secondaryOnly',
  ) => void;
  onSwitchToByForm: () => void;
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

export function VenueSchedulePanel({
  exams,
  venueGroups,
  selectedVenue,
  selectedDate,
  availableDates,
  sessions,
  todayIso,
  nowMs,
  isPickerOpen,
  isCollapsed,
  activeExam,
  secondaryExam,
  activeExamId,
  dualMode,
  secondaryExamId,
  theme,
  clockFormat,
  onSelectVenue,
  onSelectDate,
  onTogglePicker,
  onToggleCollapse,
  onLoadSession,
  onSwitchToByForm,
}: VenueSchedulePanelProps) {
  const isDark = theme === 'dark';

  const loadedSplitCalc = Boolean(
    dualMode && activeExam && secondaryExam && isCalculatorMismatch(activeExam, secondaryExam),
  );
  const loadedCalcPolicy = activeExam ? getCalculatorPolicy(activeExam) : 'neutral';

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

  const { prevDate, nextDate } = useMemo(() => {
    const idx = availableDates.findIndex(([iso]) => iso === selectedDate);
    if (idx !== -1) {
      return {
        prevDate: idx > 0 ? availableDates[idx - 1][0] : null,
        nextDate: idx < availableDates.length - 1 ? availableDates[idx + 1][0] : null,
      };
    }
    let prev: string | null = null;
    let next: string | null = null;
    for (const [iso] of availableDates) {
      if (iso < selectedDate) prev = iso;
      else if (iso > selectedDate && !next) next = iso;
    }
    return { prevDate: prev, nextDate: next };
  }, [availableDates, selectedDate]);

  const sessionStatuses = useMemo<SessionTimeStatus[]>(
    () => sessions.map((s) => getSessionTimeStatus(s, nowMs, todayIso)),
    [sessions, nowMs, todayIso],
  );

  const firstUpcomingIdx = sessionStatuses.indexOf('upcoming');
  const hasTodayInTimetable = availableDates.some(([iso]) => iso === todayIso);
  const selectedDayShort = formatDayOfWeekShort(selectedDate, exams);

  const cardSurface = isDark
    ? 'border-[#1A4E8C] bg-[#001836]/95 text-white'
    : 'border-[#D0DCEB] bg-white text-black shadow-sm';

  // --- STATE A: VENUE PICKER GRID ---
  if (!selectedVenue || isPickerOpen) {
    return (
      <section
        data-testid="venue-schedule-panel"
        aria-label="Room and Venue Selector"
        className={`rounded-2xl border p-4 sm:p-5 transition ${cardSurface}`}
      >
        <div
          className={`flex flex-wrap items-start justify-between gap-3 border-b pb-3.5 ${
            isDark ? 'border-[#1A4E8C]' : 'border-[#E2EAF4]'
          }`}
        >
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${
                  isDark
                    ? 'bg-[#EFBD2D] text-[#001836]'
                    : 'bg-[#004898] text-white'
                }`}
              >
                <MapPin className="h-4 w-4" />
              </span>
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                Select This Room / Venue
              </h2>
            </div>
            <p className={`mt-1 text-xs ${isDark ? 'text-[#B8D2F2]' : 'text-slate-600'}`}>
              Saved on this laptop only — invigilators only need the room and date, even without knowing the form or subject.
              {selectedDate && activeVenuesOnSelectedDate.length > 0 && (
                <span className="ml-1.5 font-semibold">
                  Highlighted venues host exams on {formatWyhkDate(selectedDate, true)}.
                </span>
              )}
            </p>
          </div>

          {selectedVenue && (
            <button
              type="button"
              onClick={() => onTogglePicker(false)}
              data-testid="venue-picker-cancel-btn"
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                isDark
                  ? 'border-white/25 bg-[#002B5E] text-white hover:bg-[#00397A]'
                  : 'border-[#B8CDE6] bg-[#F5F8FC] text-[#004898] hover:bg-[#E1ECF8]'
              }`}
            >
              <X className="h-3.5 w-3.5" />
              Back to {selectedVenue}
            </button>
          )}
        </div>

        <div className="mt-4 space-y-4">
          {venueGroups.map((group) => (
            <div key={group.label}>
              <div
                className={`mb-2 text-[11px] font-extrabold uppercase tracking-wider ${
                  isDark ? 'text-[#EFBD2D]' : 'text-[#004898]'
                }`}
              >
                {group.label}
              </div>
              <div className="flex flex-wrap gap-2">
                {group.venues.map((venue) => {
                  const isAssigned =
                    selectedVenue?.toLowerCase() === venue.toLowerCase();
                  const hasExamOnDate = activeVenueSet.has(venue.toLowerCase());
                  const roomCode = getVenueRoomCode(venue);
                  return (
                    <button
                      key={venue}
                      type="button"
                      data-testid={`venue-pill-${venue}`}
                      onClick={() => onSelectVenue(venue)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                        isAssigned
                          ? isDark
                            ? 'border-[#FCE28A] bg-[#EFBD2D] text-[#001836] shadow-sm'
                            : 'border-[#004898] bg-[#004898] text-white shadow-sm'
                          : hasExamOnDate
                            ? isDark
                              ? 'border-[#3870B8] bg-[#002B5E] text-white hover:border-[#EFBD2D] hover:bg-[#00397A]'
                              : 'border-[#7CA4D4] bg-[#EFF5FC] text-[#00336E] hover:border-[#004898] hover:bg-[#DFEBF8]'
                            : isDark
                              ? 'border-[#1A4E8C]/70 bg-[#00142D] text-[#8EB0D9] hover:border-white/40 hover:text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-[#004898]/50 hover:text-[#004898]'
                      }`}
                    >
                      <span>{venue}</span>
                      {roomCode && (
                        <span className="text-[11px] font-semibold opacity-65">
                          {roomCode}
                        </span>
                      )}
                      {hasExamOnDate && !isAssigned && (
                        <span
                          title={`Has exams on ${formatWyhkDate(selectedDate, true)}`}
                          className={`h-1.5 w-1.5 rounded-full ${
                            isDark ? 'bg-[#EFBD2D]' : 'bg-[#004898]'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  const selectedRoomCode = getVenueRoomCode(selectedVenue);
  const selectedFloorLabel = getVenueFloorLabel(selectedVenue);
  const selectedRoomMeta = [selectedRoomCode, selectedFloorLabel].filter(Boolean).join(' · ');

  // --- STATE B: VENUE SCHEDULE VIEW ---
  return (
    <section
      data-testid="venue-schedule-panel"
      aria-label="Room Schedule"
      className={`rounded-2xl border p-3.5 sm:p-4 transition ${cardSurface}`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={() => onTogglePicker(true)}
            data-testid="change-venue-btn"
            title={`${selectedVenue}${selectedRoomMeta ? ` (${selectedRoomMeta})` : ''} — Click to change room / venue`}
            aria-label={`Venue: ${selectedVenue}${selectedRoomMeta ? ` (${selectedRoomMeta})` : ''}. Click to change room or venue`}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-extrabold transition cursor-pointer ${
              isDark
                ? 'bg-[#EFBD2D] hover:bg-[#F6D365] text-[#001836]'
                : 'bg-[#004898] hover:bg-[#003878] text-white'
            }`}
          >
            <MapPin className="h-4 w-4 shrink-0" />
            <span data-testid="assigned-venue-label">{selectedVenue}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-80" />
          </button>

          {/* Date Stepper */}
          <div
            className={`inline-flex items-center rounded-xl border p-0.5 ${
              isDark
                ? 'border-[#1A4E8C] bg-[#00122A]'
                : 'border-[#D0DCEB] bg-[#F5F8FC]'
            }`}
          >
            <button
              type="button"
              disabled={!prevDate}
              onClick={() => prevDate && onSelectDate(prevDate)}
              data-testid="venue-prev-date-btn"
              aria-label="Previous exam day"
              className={`rounded-lg p-1.5 transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                isDark ? 'hover:bg-[#002B5E] text-white' : 'hover:bg-white text-[#004898]'
              }`}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <span
              data-testid="venue-selected-date-label"
              className="inline-flex items-center gap-1.5 px-2.5 text-xs font-bold whitespace-nowrap"
            >
              <Calendar
                className={`h-3.5 w-3.5 shrink-0 ${
                  isDark ? 'text-[#EFBD2D]' : 'text-[#004898]'
                }`}
              />
              <span>
                {formatWyhkDate(selectedDate, false)}
                {selectedDayShort ? ` (${selectedDayShort})` : ''}
              </span>
              {selectedDate === todayIso && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                    isDark
                      ? 'bg-[#EFBD2D]/20 text-[#FCE28A]'
                      : 'bg-[#FEF4D6] text-[#8A5600] border border-[#C59436]/60'
                  }`}
                >
                  Today
                </span>
              )}
            </span>

            <button
              type="button"
              disabled={!nextDate}
              onClick={() => nextDate && onSelectDate(nextDate)}
              data-testid="venue-next-date-btn"
              aria-label="Next exam day"
              className={`rounded-lg p-1.5 transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                isDark ? 'hover:bg-[#002B5E] text-white' : 'hover:bg-white text-[#004898]'
              }`}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {hasTodayInTimetable && selectedDate !== todayIso && (
            <button
              type="button"
              onClick={() => onSelectDate(todayIso)}
              data-testid="venue-panel-today-btn"
              className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                isDark
                  ? 'bg-[#EFBD2D] hover:bg-[#F6D365] text-[#001836] border-[#FCE28A]'
                  : 'bg-[#FEF4D6] hover:bg-[#FDE9B0] text-[#8A5600] border-[#C59436]'
              }`}
            >
              Today
            </button>
          )}

          {loadedSplitCalc ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                isDark
                  ? 'bg-[#C59436]/20 border-[#EFBD2D]/60 text-[#FCE28A]'
                  : 'bg-[#FEF4D6] border-[#C59436] text-[#8A5600]'
              }`}
            >
              <Calculator className="h-3 w-3 shrink-0" />
              Split Calculator Rule
            </span>
          ) : loadedCalcPolicy !== 'neutral' ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                loadedCalcPolicy === 'allowed'
                  ? isDark
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-500 text-emerald-800'
                  : isDark
                    ? 'bg-[#D7000F]/25 border-[#FF5A65]/50 text-[#FFD6D9]'
                    : 'bg-[#FDF0F1] border-[#D7000F]/50 text-[#D7000F]'
              }`}
            >
              <Calculator className="h-3 w-3 shrink-0" />
              {loadedCalcPolicy === 'allowed' ? 'Calculator Permitted' : 'No Calculators'}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`text-xs font-semibold ${
              isDark ? 'text-[#B8D2F2]' : 'text-slate-600'
            }`}
          >
            {sessions.length === 0
              ? 'No sessions scheduled'
              : `${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'}`}
          </span>
          {sessions.length > 0 && (
            <button
              type="button"
              onClick={onToggleCollapse}
              data-testid="venue-schedule-collapse-btn"
              aria-expanded={!isCollapsed}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                isDark
                  ? 'border-white/20 bg-[#00234E] text-[#CFE4FF] hover:bg-[#00316A]'
                  : 'border-[#D0DCEB] bg-[#F5F8FC] text-[#004898] hover:bg-[#E4EDF7]'
              }`}
            >
              {isCollapsed ? (
                <>
                  <span>Show Schedule</span>
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  <span>Hide</span>
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Empty-Day Helpful Recovery */}
      {sessions.length === 0 && (
        <div
          data-testid="venue-empty-state"
          className={`mt-3 rounded-xl border border-dashed p-3.5 sm:p-4 ${
            isDark
              ? 'border-[#2B5D9E] bg-[#00122A]/80 text-[#D9E9FF]'
              : 'border-[#B8CDE6] bg-[#F8FAFD] text-slate-700'
          }`}
        >
          <p className="text-xs sm:text-sm font-bold">
            No examinations scheduled in <span className="underline">{selectedVenue}</span> on{' '}
            {formatWyhkDate(selectedDate, false)}
            {selectedDayShort ? ` (${selectedDayShort})` : ''}.
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {(nextDateForSelectedVenue || fallbackAnyDateForSelectedVenue) && (
              <button
                type="button"
                data-testid="venue-jump-next-date-btn"
                onClick={() => {
                  const target =
                    nextDateForSelectedVenue ?? fallbackAnyDateForSelectedVenue;
                  if (target) onSelectDate(target);
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  isDark
                    ? 'bg-[#EFBD2D] hover:bg-[#F6D365] text-[#001836]'
                    : 'bg-[#004898] hover:bg-[#003878] text-white'
                }`}
              >
                {nextDateForSelectedVenue
                  ? `Next ${selectedVenue} exam: ${formatWyhkDate(nextDateForSelectedVenue, true)}`
                  : `Jump to ${selectedVenue} on ${formatWyhkDate(fallbackAnyDateForSelectedVenue!, true)}`}
              </button>
            )}

            <button
              type="button"
              onClick={onSwitchToByForm}
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                isDark
                  ? 'border-white/25 bg-[#002B5E] text-white hover:bg-[#00397A]'
                  : 'border-[#B8CDE6] bg-white text-[#004898] hover:bg-[#EFF5FC]'
              }`}
            >
              Browse All Exams (By Form)
            </button>
          </div>

          {activeVenuesOnSelectedDate.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span
                className={`text-[11px] font-bold uppercase tracking-wider ${
                  isDark ? 'text-[#9BBBE6]' : 'text-slate-500'
                }`}
              >
                Active venues on {formatWyhkDate(selectedDate, true)}:
              </span>
              {activeVenuesOnSelectedDate.map((v) => (
                <button
                  key={v}
                  type="button"
                  data-testid={`active-venue-jump-${v}`}
                  onClick={() => onSelectVenue(v)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                    isDark
                      ? 'border-[#3870B8] bg-[#002B5E] text-white hover:border-[#EFBD2D]'
                      : 'border-[#B8CDE6] bg-white text-[#004898] hover:border-[#004898] hover:bg-[#EFF5FC]'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Session Cards */}
      {!isCollapsed && sessions.length > 0 && (
        <div
          className={`mt-3 grid gap-2.5 ${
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

            const isLoadedFull = s.isDual && secondary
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
            let statusClasses = isDark
              ? 'bg-[#002B5E] text-[#CFE4FF] border-[#3870B8]'
              : 'bg-[#EFF5FC] text-[#004898] border-[#B8CDE6]';
            if (status === 'now') {
              statusLabel = 'Now';
              statusClasses = isDark
                ? 'bg-[#D7000F] text-white border-[#FF8A92]'
                : 'bg-[#D7000F] text-white border-[#D7000F]';
            } else if (isUpNext) {
              statusLabel = 'Up Next';
              statusClasses = isDark
                ? 'bg-[#EFBD2D] text-[#001836] border-[#FCE28A]'
                : 'bg-[#FEF4D6] text-[#8A5600] border-[#C59436]';
            } else if (status === 'finished') {
              statusLabel = 'Earlier';
              statusClasses = isDark
                ? 'bg-[#00122A] text-[#7D9BC0] border-[#1A4E8C]/70'
                : 'bg-slate-100 text-slate-500 border-slate-300';
            }

            return (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                data-testid={`venue-session-card-${s.id}`}
                onClick={() => onLoadSession(s, 'auto')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onLoadSession(s, 'auto');
                  }
                }}
                className={`group flex flex-col justify-between rounded-xl border p-3.5 text-left transition cursor-pointer ${
                  isLoadedFull
                    ? isDark
                      ? 'border-[#EFBD2D] bg-[#00295B] ring-1 ring-[#EFBD2D]/60'
                      : 'border-[#004898] bg-[#EEF5FD] ring-1 ring-[#004898]/40'
                    : status === 'finished'
                      ? isDark
                        ? 'border-[#1A4E8C]/60 bg-[#00132C]/80 hover:border-[#3870B8]'
                        : 'border-slate-200 bg-slate-50/80 hover:border-[#7CA4D4] hover:bg-white'
                      : isDark
                        ? 'border-[#255A9B] bg-[#002047] hover:border-[#EFBD2D]/80 hover:bg-[#00295B]'
                        : 'border-[#C5D8EE] bg-[#F8FBFF] hover:border-[#004898] hover:bg-[#EFF6FE]'
                }`}
              >
                <div>
                  {/* Top Pill Row */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${statusClasses}`}
                      >
                        {statusLabel}
                      </span>

                      <span className="text-xs sm:text-sm font-extrabold tabular-nums">
                        {startFormatted}
                        {sameEnd && pEndFormatted
                          ? ` – ${pEndFormatted}`
                          : !sameEnd && pEndFormatted && sEndFormatted
                            ? ` – ${pEndFormatted} / ${sEndFormatted}`
                            : ''}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {s.streamLabel && (
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                            s.streamLabel === 'NCS'
                              ? isDark
                                ? 'border-purple-400/60 bg-purple-500/20 text-purple-200'
                                : 'border-purple-400 bg-purple-50 text-purple-800'
                              : isDark
                                ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                                : 'border-sky-400 bg-sky-50 text-sky-900'
                          }`}
                        >
                          {s.streamLabel}
                        </span>
                      )}

                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          s.isDual
                            ? isDark
                              ? 'border-[#EFBD2D]/60 bg-[#C59436]/20 text-[#FCE28A]'
                              : 'border-[#C59436] bg-[#FEF4D6] text-[#8A5600]'
                            : isDark
                              ? 'border-white/20 bg-[#001531] text-[#B8D2F2]'
                              : 'border-slate-300 bg-white text-slate-600'
                        }`}
                      >
                        {s.isDual && <Layers className="h-3 w-3" />}
                        {s.isDual ? 'Dual Boards' : 'Solo'}
                      </span>

                      {isLoadedFull && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                            isDark
                              ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/60'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                          Loaded
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Subject Body */}
                  <div className="mt-2 space-y-1">
                    {!s.isDual || !secondaryLabels || !secondary ? (
                      <div className="flex flex-wrap items-baseline gap-2">
                        {primaryLabels.formLabel && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-xs font-extrabold ${
                              isDark
                                ? 'bg-[#004898] text-white'
                                : 'bg-[#004898]/10 text-[#004898]'
                            }`}
                          >
                            {primaryLabels.formLabel}
                          </span>
                        )}
                        <span className="text-sm sm:text-base font-extrabold leading-snug">
                          {primaryLabels.subjectLabel}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            isDark ? 'text-[#B8D2F2]' : 'text-slate-600'
                          }`}
                        >
                          ({primary.duration}m
                          {primary.readingTime > 0 ? ` +${primary.readingTime}m rdg` : ''})
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-baseline gap-1.5 text-xs sm:text-sm">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                              isDark
                                ? 'bg-[#004898] text-[#EFBD2D]'
                                : 'bg-[#004898] text-white'
                            }`}
                          >
                            B1
                          </span>
                          <span className="font-extrabold">
                            {[primaryLabels.formLabel, primaryLabels.subjectLabel]
                              .filter(Boolean)
                              .join(' ')}
                          </span>
                          <span
                            className={`text-xs ${
                              isDark ? 'text-[#B8D2F2]' : 'text-slate-600'
                            }`}
                          >
                            ({primary.duration}m
                            {primary.readingTime > 0 ? `+${primary.readingTime}m` : ''}
                            {!sameEnd && pEndFormatted ? ` · ends ${pEndFormatted}` : ''})
                          </span>
                        </div>

                        <div className="flex flex-wrap items-baseline gap-1.5 text-xs sm:text-sm">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                              isDark
                                ? 'bg-[#003470] text-[#FCE28A]'
                                : 'bg-[#D7000F]/10 text-[#D7000F]'
                            }`}
                          >
                            B2
                          </span>
                          <span className="font-extrabold">
                            {[secondaryLabels.formLabel, secondaryLabels.subjectLabel]
                              .filter(Boolean)
                              .join(' ')}
                          </span>
                          <span
                            className={`text-xs ${
                              isDark ? 'text-[#B8D2F2]' : 'text-slate-600'
                            }`}
                          >
                            ({secondary.duration}m
                            {secondary.readingTime > 0
                              ? `+${secondary.readingTime}m`
                              : ''}
                            {!sameEnd && sEndFormatted ? ` · ends ${sEndFormatted}` : ''})
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Metadata & Actions Footer */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-current/10">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span
                      className={`rounded-full px-2 py-0.5 font-semibold ${
                        isDark
                          ? 'bg-[#00122A] text-[#CFE4FF]'
                          : 'bg-white text-slate-700 border border-slate-200'
                      }`}
                    >
                      {lang1 === lang2
                        ? getLanguageDisplayName(lang1)
                        : `${getLanguageDisplayName(lang1)} / ${getLanguageDisplayName(lang2)}`}
                    </span>

                    {calcMismatch ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${
                          isDark
                            ? 'bg-[#C59436]/20 text-[#FCE28A]'
                            : 'bg-[#FEF4D6] text-[#8A5600]'
                        }`}
                      >
                        <Calculator className="h-3 w-3" />
                        Split Calc
                      </span>
                    ) : calcPolicy !== 'neutral' ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${
                          calcPolicy === 'allowed'
                            ? isDark
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : 'bg-emerald-50 text-emerald-800'
                            : isDark
                              ? 'bg-[#D7000F]/25 text-[#FFD6D9]'
                              : 'bg-[#FDF0F1] text-[#D7000F]'
                        }`}
                      >
                        <Calculator className="h-3 w-3" />
                        {calcPolicy === 'allowed' ? 'Calc OK' : 'No Calc'}
                      </span>
                    ) : null}
                  </div>

                  {/* Quick Load Actions */}
                  {s.isDual && secondary ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`venue-only-primary-${s.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onLoadSession(s, 'primaryOnly');
                        }}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                          isPrimarySoloLoaded
                            ? 'border-emerald-500 bg-emerald-600 text-white'
                            : isDark
                              ? 'border-white/20 bg-[#00122A] text-[#CFE4FF] hover:border-white/50'
                              : 'border-slate-300 bg-white text-slate-700 hover:border-[#004898] hover:text-[#004898]'
                        }`}
                      >
                        {isPrimarySoloLoaded ? '✓ ' : ''}Only {primary.subject}
                      </button>
                      <button
                        type="button"
                        data-testid={`venue-only-secondary-${s.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onLoadSession(s, 'secondaryOnly');
                        }}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                          isSecondarySoloLoaded
                            ? 'border-emerald-500 bg-emerald-600 text-white'
                            : isDark
                              ? 'border-white/20 bg-[#00122A] text-[#CFE4FF] hover:border-white/50'
                              : 'border-slate-300 bg-white text-slate-700 hover:border-[#004898] hover:text-[#004898]'
                        }`}
                      >
                        {isSecondarySoloLoaded ? '✓ ' : ''}Only {secondary.subject}
                      </button>
                    </div>
                  ) : (
                    <span
                      className={`text-[11px] font-extrabold ${
                        isLoadedFull
                          ? isDark
                            ? 'text-[#EFBD2D]'
                            : 'text-[#004898]'
                          : isDark
                            ? 'text-[#8EC0FF] group-hover:text-[#EFBD2D]'
                            : 'text-[#004898]'
                      }`}
                    >
                      {isLoadedFull ? 'Loaded on Timer' : 'Click to Load →'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
