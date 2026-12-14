import { Fragment, memo, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ConfigMetadata, ExamItem, ExamLanguage, ScriptConfig } from '../../types';
import { computeMinutesBetween, exportExamsToCsv, parseExamsCsv } from '../../lib/csvParser';
import {
  addMinutesToScheduleTime,
  formatScheduleTime,
  formatWyhkDate,
  getLanguageDisplayName,
  resolveExamLanguage,
} from '../../lib/languageUtils';
import { groupVoicesByLanguage } from '../../lib/speechEngine';
import { ConfirmModal } from '../ConfirmModal';

interface ExamsManagerTabProps {
  configMeta: ConfigMetadata;
  exams: ExamItem[];
  scripts: ScriptConfig[];
  selectedExamId: string | null;
  voices: SpeechSynthesisVoice[];
  theme: 'dark' | 'light';
  clockFormat: '24h' | '12h';
  onUpdateConfigMeta: (next: ConfigMetadata) => void;
  onSaveExam: (exam: ExamItem) => void;
  onBulkUpdateExams: (examIds: string[], patch: Partial<ExamItem>) => void;
  onDeleteExam: (examId: string) => void;
  onDeleteExams: (examIds: string[]) => void;
  onSelectExam: (examId: string) => void;
  onBulkImportExams: (exams: ExamItem[], replaceExisting: boolean) => void;
}

const SAMPLE_CSV = `form,date,exam_day,start_time,end_time,subject,duration,reading_time,venue,exam_type,language,materials,notes
F1,2026-12-17,Day 13,08:15,09:15,F1 Computer Literacy,60,0,Rm 1W - Rm 1Y,English Written (No Calculator),en,one Question-Answer Book,Sample CSV row
F2,2026-12-17,Day 13,10:00,10:45,F2 Putonghua Quiz,45,0,Rm 2W - Rm 2K,Chinese Written,zh-CN,試卷一份及答題紙一張,Putonghua voice auto-selected`;

function createBlankExam(defaultExamType: string, defaultForm = 'F1'): ExamItem {
  return {
    id: `exam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    subject: '',
    examType: defaultExamType,
    duration: 60,
    readingTime: 0,
    materials: '',
    notes: '',
    language: 'auto',
    voiceURI: '',
    form: defaultForm,
    examDate: '',
    examDay: '',
    scheduledStart: '08:15',
    scheduledEnd: '09:15',
    venue: '',
  };
}

export const ExamsManagerTab = memo(function ExamsManagerTab({
  configMeta,
  exams,
  scripts,
  selectedExamId,
  voices,
  theme,
  clockFormat,
  onUpdateConfigMeta,
  onSaveExam,
  onBulkUpdateExams,
  onDeleteExam,
  onDeleteExams,
  onSelectExam,
  onBulkImportExams,
}: ExamsManagerTabProps) {
  const idPrefix = useId();
  const defaultType = scripts[0]?.examType ?? 'English Written (Calculator)';

  // Filter & pagination state (default 25 rows/page to avoid mounting ~637 inputs at once)
  const [formFilter, setFormFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [pageSize, setPageSize] = useState<25 | 50 | 'all'>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Add (top drawer) / Inline Row Edit (expanded under clicked row) & Collapsible School/Term Metadata
  const [showSchoolMeta, setShowSchoolMeta] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ExamItem>(() => createBlankExam(defaultType));
  const [isCustomTypeMode, setIsCustomTypeMode] = useState(false);
  const [formError, setFormError] = useState('');
  const editorFormRef = useRef<HTMLFormElement | null>(null);

  // Multi-select bulk edit state
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [bulkExamType, setBulkExamType] = useState<string>('');
  const [bulkLanguage, setBulkLanguage] = useState<string>('');
  const [bulkMaterials, setBulkMaterials] = useState<string>('');

  // Delete confirmation modal state
  const [pendingDelete, setPendingDelete] = useState<{
    ids: string[];
    label: string;
  } | null>(null);

  // CSV Import state
  const [showCsvPanel, setShowCsvPanel] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [replaceOnImport, setReplaceOnImport] = useState(false);
  const [csvFeedback, setCsvFeedback] = useState<{
    imported: number;
    errors: string[];
    warnings: string[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const voiceGroups = useMemo(() => groupVoicesByLanguage(voices), [voices]);
  const scriptTypes = useMemo(() => scripts.map((s) => s.examType), [scripts]);
  const scriptByType = useMemo(() => {
    const map = new Map<string, ScriptConfig>();
    for (const s of scripts) map.set(s.examType, s);
    return map;
  }, [scripts]);

  // Live CSV preview before teacher clicks Import
  const csvPreview = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseExamsCsv(csvText, scriptTypes);
  }, [csvText, scriptTypes]);

  // Precomputed form list & counts in O(N)
  const { availableForms, formCounts } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of exams) {
      if (e.form) {
        counts.set(e.form, (counts.get(e.form) ?? 0) + 1);
      }
    }
    return {
      availableForms: Array.from(counts.keys()).sort(),
      formCounts: counts,
    };
  }, [exams]);

  const availableDates = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of exams) {
      if (e.examDate && !map.has(e.examDate)) {
        const pretty = formatWyhkDate(e.examDate, false);
        map.set(e.examDate, e.examDay ? `${pretty} (${e.examDay})` : pretty);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [exams]);

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exams.filter((e) => {
      if (formFilter !== 'ALL' && e.form !== formFilter) return false;
      if (dateFilter !== 'ALL' && e.examDate !== dateFilter) return false;
      if (q) {
        const hay =
          `${e.subject} ${e.venue} ${e.examType} ${e.form} ${e.notes} ${e.materials}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [exams, formFilter, dateFilter, searchQuery]);

  const totalPages =
    pageSize === 'all' ? 1 : Math.max(1, Math.ceil(filteredExams.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIdx = pageSize === 'all' ? 0 : (safePage - 1) * pageSize;
  const visibleExams = useMemo(
    () =>
      pageSize === 'all'
        ? filteredExams
        : filteredExams.slice(pageStartIdx, pageStartIdx + pageSize),
    [filteredExams, pageSize, pageStartIdx],
  );
  const pageRangeEnd = Math.min(filteredExams.length, pageStartIdx + visibleExams.length);

  const inputCls =
    'w-full min-h-9 rounded-control border border-input-border bg-input px-3 py-2 text-xs sm:text-sm text-ink placeholder:text-ink-muted transition';

  const inlineSelectCls =
    'min-h-8 rounded-control border border-input-border bg-input px-2 py-1 text-xs text-ink';

  const cardCls = 'rounded-frame border border-edge bg-surface-elevated p-4';

  const scrollEditorIntoView = () => {
    window.requestAnimationFrame(() => {
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      editorFormRef.current?.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'nearest',
      });
    });
  };

  const handleStartEndChange = (field: 'scheduledStart' | 'scheduledEnd', value: string) => {
    const next = { ...editing, [field]: value };
    const computed = computeMinutesBetween(next.scheduledStart, next.scheduledEnd);
    if (computed !== null) {
      next.duration = computed;
    }
    setEditing(next);
  };

  const handleEditingDurationChange = (nextDur: number) => {
    const next = { ...editing, duration: nextDur };
    if (Number.isFinite(nextDur) && nextDur > 0 && editing.scheduledStart) {
      const syncedEnd = addMinutesToScheduleTime(editing.scheduledStart, nextDur);
      if (syncedEnd) next.scheduledEnd = syncedEnd;
    }
    setEditing(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const subject = editing.subject.trim();
    const examType = editing.examType.trim() || defaultType;
    const duration = Number(editing.duration);
    const readingTime = Math.max(0, Number(editing.readingTime) || 0);

    if (!subject) {
      setFormError('Please enter a Subject / Paper Name.');
      return;
    }
    if (!Number.isFinite(duration) || duration <= 0) {
      setFormError('Duration must be a positive number of minutes.');
      return;
    }

    onSaveExam({
      ...editing,
      subject,
      examType,
      duration,
      readingTime,
      form: editing.form.trim(),
      examDate: editing.examDate.trim(),
      examDay: editing.examDay.trim(),
      scheduledStart: editing.scheduledStart.trim(),
      scheduledEnd: editing.scheduledEnd.trim(),
      venue: editing.venue.trim(),
      materials: editing.materials.trim(),
      notes: editing.notes.trim(),
    });
    setEditing(createBlankExam(defaultType, formFilter !== 'ALL' ? formFilter : 'F1'));
    setIsCustomTypeMode(false);
    setShowAddForm(false);
    setInlineEditId(null);
  };

  const closeEditor = () => {
    setShowAddForm(false);
    setInlineEditId(null);
    setIsCustomTypeMode(false);
    setFormError('');
  };

  const handleDuplicate = (exam: ExamItem) => {
    const copy: ExamItem = {
      ...exam,
      id: `exam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject: `${exam.subject} (Copy)`,
    };
    onSaveExam(copy);
  };

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allFilteredChecked =
    filteredExams.length > 0 && filteredExams.every((e) => checkedIds.has(e.id));

  const toggleCheckAllFiltered = () => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredChecked) {
        for (const e of filteredExams) next.delete(e.id);
      } else {
        for (const e of filteredExams) next.add(e.id);
      }
      return next;
    });
  };

  const handleApplyBulkPatch = () => {
    const ids = Array.from(checkedIds);
    if (ids.length === 0) return;
    const patch: Partial<ExamItem> = {};
    if (bulkExamType) patch.examType = bulkExamType;
    if (bulkLanguage) patch.language = bulkLanguage as ExamLanguage;
    if (bulkMaterials.trim()) patch.materials = bulkMaterials.trim();
    if (Object.keys(patch).length === 0) return;

    onBulkUpdateExams(ids, patch);
    setBulkExamType('');
    setBulkLanguage('');
    setBulkMaterials('');
    setCheckedIds(new Set());
  };

  const handleRequestBulkDelete = () => {
    const ids = Array.from(checkedIds);
    if (ids.length === 0) return;
    setPendingDelete({
      ids,
      label: `${ids.length} selected exam paper${ids.length === 1 ? '' : 's'}`,
    });
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    if (pendingDelete.ids.length === 1) {
      onDeleteExam(pendingDelete.ids[0]);
    } else {
      onDeleteExams(pendingDelete.ids);
    }
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const id of pendingDelete.ids) next.delete(id);
      return next;
    });
    if (inlineEditId && pendingDelete.ids.includes(inlineEditId)) {
      setInlineEditId(null);
    }
    setPendingDelete(null);
  };

  const handleCsvProcess = (raw: string) => {
    const result = parseExamsCsv(raw, scriptTypes);
    setCsvFeedback({
      imported: result.exams.length,
      errors: result.errors,
      warnings: result.warnings,
    });
    if (result.exams.length > 0) {
      onBulkImportExams(result.exams, replaceOnImport);
    }
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setCsvFeedback(null);
    e.target.value = '';
  };

  const handleExportCsv = () => {
    const csv = exportExamsToCsv(exams, true);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `exam-timetable-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formErrorId = `${idPrefix}-form-error`;

  const renderExamEditorForm = (isExisting: boolean) => (
    <form
      ref={editorFormRef}
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          closeEditor();
        }
      }}
      className={isExisting ? 'space-y-3 p-4' : cardCls}
      noValidate
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-ink">
          {isExisting ? `Edit Exam: ${editing.subject}` : 'Add New Exam Entry'}
        </h2>
        <button
          type="button"
          onClick={closeEditor}
          className="btn-instrument inline-flex min-h-8 items-center gap-1 px-2 py-1 text-xs font-semibold text-ink-muted hover:bg-surface-hover hover:text-ink cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Close
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label
            htmlFor={`${idPrefix}-edit-form`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Form / Level
          </label>
          <input
            id={`${idPrefix}-edit-form`}
            type="text"
            value={editing.form}
            onChange={(e) => setEditing({ ...editing, form: e.target.value })}
            placeholder="F1, F2, F3, F4, F5"
            className={inputCls}
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-edit-date`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Exam Date
          </label>
          <input
            id={`${idPrefix}-edit-date`}
            type="date"
            value={editing.examDate}
            onChange={(e) => setEditing({ ...editing, examDate: e.target.value })}
            className={inputCls}
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-edit-day`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Exam Day Label
          </label>
          <input
            id={`${idPrefix}-edit-day`}
            type="text"
            value={editing.examDay}
            onChange={(e) => setEditing({ ...editing, examDay: e.target.value })}
            placeholder="Day 1"
            className={inputCls}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor={`${idPrefix}-edit-start`}
              className="block text-xs font-semibold mb-1 text-ink-secondary"
            >
              Start
            </label>
            <input
              id={`${idPrefix}-edit-start`}
              type="time"
              value={editing.scheduledStart}
              onChange={(e) => handleStartEndChange('scheduledStart', e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-edit-end`}
              className="block text-xs font-semibold mb-1 text-ink-secondary"
            >
              End
            </label>
            <input
              id={`${idPrefix}-edit-end`}
              type="time"
              value={editing.scheduledEnd}
              onChange={(e) => handleStartEndChange('scheduledEnd', e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor={`${idPrefix}-edit-subject`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Subject / Exam Paper *
          </label>
          <input
            id={`${idPrefix}-edit-subject`}
            type="text"
            required
            aria-invalid={Boolean(formError && !editing.subject.trim())}
            aria-describedby={formError ? formErrorId : undefined}
            value={editing.subject}
            onChange={(e) => setEditing({ ...editing, subject: e.target.value })}
            placeholder="e.g., F1 Maths. 1 (Conventional)"
            className={inputCls}
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-edit-type`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Exam Type (Script) *
          </label>
          {isCustomTypeMode ? (
            <div className="flex items-center gap-1.5">
              <input
                id={`${idPrefix}-edit-type`}
                type="text"
                required
                value={editing.examType}
                onChange={(e) => setEditing({ ...editing, examType: e.target.value })}
                placeholder="New script name..."
                className={inputCls}
              />
              <button
                type="button"
                onClick={() => {
                  setIsCustomTypeMode(false);
                  setEditing({ ...editing, examType: defaultType });
                }}
                aria-label="Choose from existing scripts"
                title="Choose from existing scripts"
                className="btn-instrument inline-flex h-9 w-9 shrink-0 items-center justify-center text-ink-muted hover:bg-surface-hover hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <select
              id={`${idPrefix}-edit-type`}
              value={scriptTypes.includes(editing.examType) ? editing.examType : '__custom__'}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setIsCustomTypeMode(true);
                  setEditing({ ...editing, examType: '' });
                } else {
                  setEditing({ ...editing, examType: e.target.value });
                }
              }}
              className={inputCls}
            >
              {scriptTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
              <option value="__custom__">+ Create Custom Exam Type...</option>
            </select>
          )}
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-edit-language`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Language
          </label>
          <select
            id={`${idPrefix}-edit-language`}
            value={editing.language}
            onChange={(e) => setEditing({ ...editing, language: e.target.value as ExamLanguage })}
            className={inputCls}
          >
            <option value="auto">Auto (Cantonese/English; Putonghua if PTH)</option>
            <option value="en">English</option>
            <option value="zh-HK">Cantonese (zh-HK)</option>
            <option value="zh-CN">Putonghua (zh-CN)</option>
          </select>
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-edit-duration`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Duration (min) *
          </label>
          <input
            id={`${idPrefix}-edit-duration`}
            type="number"
            required
            min={1}
            max={600}
            value={editing.duration}
            onChange={(e) => handleEditingDurationChange(Number(e.target.value))}
            className={inputCls}
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-edit-reading`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Reading Time (min)
          </label>
          <input
            id={`${idPrefix}-edit-reading`}
            type="number"
            min={0}
            max={120}
            value={editing.readingTime}
            onChange={(e) => setEditing({ ...editing, readingTime: Number(e.target.value) })}
            className={inputCls}
          />
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor={`${idPrefix}-edit-venue`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Venue
          </label>
          <input
            id={`${idPrefix}-edit-venue`}
            type="text"
            value={editing.venue}
            onChange={(e) => setEditing({ ...editing, venue: e.target.value })}
            placeholder="e.g., Hall, IHC, Rm 3W - Rm 3K"
            className={inputCls}
          />
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor={`${idPrefix}-edit-materials`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Desk Materials (<code className="font-mono">{'{materials}'}</code>; auto-adapts{' '}
            <code className="font-mono">{'{paper}'}</code> wording)
          </label>
          <input
            id={`${idPrefix}-edit-materials`}
            type="text"
            value={editing.materials}
            onChange={(e) => setEditing({ ...editing, materials: e.target.value })}
            placeholder="e.g., one Question-Answer Book and one Rough Work Sheet"
            className={inputCls}
          />
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor={`${idPrefix}-edit-notes`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Notes (<code className="font-mono">{'{notes}'}</code> — shown on invigilator console)
          </label>
          <input
            id={`${idPrefix}-edit-notes`}
            type="text"
            value={editing.notes}
            onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
            placeholder="e.g., Flag Raising Ceremony starts at 8:10"
            className={inputCls}
          />
        </div>

        <div className="sm:col-span-2 lg:col-span-4">
          <label
            htmlFor={`${idPrefix}-edit-voice`}
            className="block text-xs font-semibold mb-1 text-ink-secondary"
          >
            Optional Specific Voice Override
          </label>
          <select
            id={`${idPrefix}-edit-voice`}
            value={editing.voiceURI}
            onChange={(e) => setEditing({ ...editing, voiceURI: e.target.value })}
            className={inputCls}
          >
            <option value="">Use Exam Language / Script Voice</option>
            {voiceGroups.map((group) => (
              <optgroup key={group.groupLabel} label={group.groupLabel}>
                {group.voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    [{v.localService ? 'Offline' : 'Online'}] {v.name} ({v.lang})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>

      {formError && (
        <p id={formErrorId} role="alert" className="mt-2 text-xs font-semibold text-danger-text">
          {formError}
        </p>
      )}

      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={closeEditor}
          className="btn-instrument inline-flex min-h-9 items-center gap-1 border border-secondary-btn-border bg-secondary-btn px-3.5 py-2 text-xs font-semibold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          data-testid="save-exam-btn"
          className="btn-instrument inline-flex min-h-9 items-center gap-1.5 bg-brand px-4 py-2 text-xs sm:text-sm font-bold text-brand-on hover:bg-brand-hover cursor-pointer"
        >
          {isExisting ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Plus className="h-4 w-4" aria-hidden="true" />
          )}
          {isExisting ? 'Update Exam' : 'Add Exam'}
        </button>
      </div>
    </form>
  );

  return (
    <div className="space-y-3.5">
      {/* Compact Collapsible School & Term Metadata Bar (keeps Row 1 high above fold on 720p) */}
      <div className="rounded-frame border border-edge bg-surface-elevated px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 text-xs text-ink-secondary">
            <span className="font-bold text-ink">{configMeta.schoolName}</span>
            {configMeta.termName && (
              <>
                <span aria-hidden="true" className="mx-1.5 text-ink-muted">
                  ·
                </span>
                <span>{configMeta.termName}</span>
              </>
            )}
          </div>
          <button
            type="button"
            aria-expanded={showSchoolMeta}
            onClick={() => setShowSchoolMeta((v) => !v)}
            className="btn-instrument inline-flex min-h-8 items-center gap-1 border border-secondary-btn-border bg-secondary-btn px-2.5 py-1 text-xs font-semibold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
          >
            <Edit3 className="h-3 w-3" aria-hidden="true" />
            {showSchoolMeta ? 'Hide Term Info' : 'Edit School / Term'}
          </button>
        </div>

        {showSchoolMeta && (
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-edge-subtle pt-3">
            <div>
              <label
                htmlFor={`${idPrefix}-school-name`}
                className="block text-xs font-bold uppercase tracking-wider mb-1 text-ink-secondary"
              >
                School Name
              </label>
              <input
                id={`${idPrefix}-school-name`}
                type="text"
                value={configMeta.schoolName}
                onChange={(e) => onUpdateConfigMeta({ ...configMeta, schoolName: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-term-name`}
                className="block text-xs font-bold uppercase tracking-wider mb-1 text-ink-secondary"
              >
                Examination Term / Period Name
              </label>
              <input
                id={`${idPrefix}-term-name`}
                type="text"
                value={configMeta.termName}
                onChange={(e) => onUpdateConfigMeta({ ...configMeta, termName: e.target.value })}
                placeholder="e.g., 2026-27 Final Examination (Jun 2027)"
                className={inputCls}
              />
            </div>
          </div>
        )}
      </div>

      {/* Cohesive Filter & Action Toolbar (Form + Date + Search grouped together, Actions aligned right) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by form">
            <button
              type="button"
              aria-pressed={formFilter === 'ALL'}
              onClick={() => {
                setFormFilter('ALL');
                setCurrentPage(1);
              }}
              className={`btn-instrument inline-flex min-h-9 items-center px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                formFilter === 'ALL'
                  ? 'bg-brand text-brand-on'
                  : 'border border-secondary-btn-border bg-secondary-btn text-secondary-btn-text hover:bg-secondary-btn-hover'
              }`}
            >
              All ({exams.length})
            </button>
            {availableForms.map((f) => {
              const count = formCounts.get(f) ?? 0;
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={formFilter === f}
                  onClick={() => {
                    setFormFilter(f);
                    setCurrentPage(1);
                  }}
                  className={`btn-instrument inline-flex min-h-9 items-center px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                    formFilter === f
                      ? 'bg-brand text-brand-on'
                      : 'border border-secondary-btn-border bg-secondary-btn text-secondary-btn-text hover:bg-secondary-btn-hover'
                  }`}
                >
                  {f} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={showAddForm}
              onClick={() => {
                setInlineEditId(null);
                setEditing(createBlankExam(defaultType, formFilter !== 'ALL' ? formFilter : 'F1'));
                setIsCustomTypeMode(false);
                setFormError('');
                setShowAddForm((v) => !v);
                scrollEditorIntoView();
              }}
              data-testid="toggle-add-exam-btn"
              className="btn-instrument inline-flex min-h-9 items-center gap-1.5 bg-brand px-3.5 py-2 text-xs font-bold text-brand-on hover:bg-brand-hover cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Exam
            </button>

            <button
              type="button"
              aria-expanded={showCsvPanel}
              onClick={() => setShowCsvPanel((v) => !v)}
              data-testid="toggle-csv-panel-btn"
              className={`btn-instrument inline-flex min-h-9 items-center gap-1.5 px-3 py-2 text-xs font-bold cursor-pointer ${
                showCsvPanel
                  ? 'bg-success text-success-on'
                  : 'border border-secondary-btn-border bg-secondary-btn text-secondary-btn-text hover:bg-secondary-btn-hover'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              Excel / CSV Import
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-instrument inline-flex min-h-9 items-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-3 py-2 text-xs font-semibold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export Excel CSV
            </button>
          </div>
        </div>

        {/* Date Filter + Search Bar + Showing X of Y badge */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label htmlFor={`${idPrefix}-date-filter`} className="sr-only">
              Filter by examination date
            </label>
            <select
              id={`${idPrefix}-date-filter`}
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setCurrentPage(1);
              }}
              className={inputCls}
            >
              <option value="ALL">All Dates ({availableDates.length} exam days)</option>
              {availableDates.map(([iso, label]) => (
                <option key={iso} value={iso}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2 relative">
            <label htmlFor={`${idPrefix}-search-input`} className="sr-only">
              Search exams by subject, venue, or notes
            </label>
            <Search
              aria-hidden="true"
              className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
            />
            <input
              id={`${idPrefix}-search-input`}
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Filter by subject, venue (e.g. Hall, IHC), or notes..."
              className={`${inputCls} pl-9 ${searchQuery ? 'pr-10' : ''}`}
            />
            {searchQuery && (
              <button
                type="button"
                data-inline-link=""
                onClick={() => {
                  setSearchQuery('');
                  setCurrentPage(1);
                }}
                aria-label="Clear search"
                title="Clear search"
                className="btn-instrument absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center rounded-tag border border-edge-subtle bg-surface-muted px-2.5 py-0.5 font-semibold tabular-nums text-ink-secondary"
          >
            {filteredExams.length === 0
              ? `Showing 0 of ${exams.length} exams`
              : visibleExams.length < filteredExams.length
                ? `Showing ${pageStartIdx + 1}–${pageRangeEnd} of ${filteredExams.length} matching (${exams.length} total)`
                : `Showing ${filteredExams.length} of ${exams.length} exams`}
          </span>
          {(formFilter !== 'ALL' || dateFilter !== 'ALL' || searchQuery.trim()) && (
            <button
              type="button"
              data-inline-link=""
              onClick={() => {
                setFormFilter('ALL');
                setDateFilter('ALL');
                setSearchQuery('');
                setCurrentPage(1);
              }}
              className="font-bold underline underline-offset-2 text-gold-text hover:opacity-85 cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Expandable Add New Exam Entry Form (existing rows edit inline right in the table) */}
      {showAddForm && renderExamEditorForm(false)}

      {/* Expandable Bulk Excel / CSV Import Panel */}
      {showCsvPanel && (
        <div className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-success-text" aria-hidden="true" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-ink">
                Excel / Google Sheets Paste &amp; CSV Import
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-inline-link=""
                onClick={() => {
                  setCsvText(SAMPLE_CSV);
                  setCsvFeedback(null);
                }}
                className="text-xs font-semibold text-brand-text hover:underline cursor-pointer"
              >
                Load Sample CSV
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                onChange={(e) => void handleCsvFileUpload(e)}
                className="hidden"
                aria-label="Upload CSV file"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-instrument inline-flex min-h-9 items-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-3 py-1.5 text-xs font-semibold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Load .csv File into Preview
              </button>
            </div>
          </div>

          <p className="text-xs mb-2 text-ink-muted max-w-prose leading-relaxed">
            Paste directly from <strong>Excel / Google Sheets</strong> (tab-separated) or standard
            CSV. Automatically normalizes Excel dates (
            <code className="font-mono">3/12/2026</code>,{' '}
            <code className="font-mono">3-Dec-26</code>) and times (
            <code className="font-mono">8:15:00 AM</code>).
          </p>

          <label htmlFor={`${idPrefix}-csv-textarea`} className="sr-only">
            CSV or spreadsheet rows to import
          </label>
          <textarea
            id={`${idPrefix}-csv-textarea`}
            rows={4}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setCsvFeedback(null);
            }}
            data-testid="csv-import-textarea"
            placeholder="Paste rows copied directly from Excel/Google Sheets or CSV..."
            className={`${inputCls} font-mono text-xs`}
          />

          {/* Live Preview before Import */}
          {csvPreview && !csvFeedback && (
            <div
              role="status"
              aria-live="polite"
              className={`mt-2 rounded-control border px-3 py-2 text-xs space-y-1 ${
                csvPreview.errors.length > 0
                  ? 'border-status-crit-border bg-status-crit-bg text-status-crit-text'
                  : csvPreview.warnings.length > 0
                    ? 'border-status-warn-border bg-status-warn-bg text-status-warn-text'
                    : 'border-status-success-border bg-status-success-bg text-status-success-text'
              }`}
            >
              <div className="font-bold">
                Preview: {csvPreview.exams.length} valid exam row
                {csvPreview.exams.length === 1 ? '' : 's'} ready to{' '}
                {replaceOnImport ? 'replace entire timetable' : 'append'}.
                {csvPreview.errors.length > 0 ? ` (${csvPreview.errors.length} error(s))` : ''}
                {csvPreview.warnings.length > 0 ? ` (${csvPreview.warnings.length} warning(s))` : ''}
              </div>
              {csvPreview.warnings.slice(0, 3).map((w, i) => (
                <p key={i} className="flex items-start gap-1 text-xs">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{w}</span>
                </p>
              ))}
              {csvPreview.errors.slice(0, 3).map((err, i) => (
                <p key={i} className="text-xs font-semibold">
                  {err}
                </p>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <label
              htmlFor={`${idPrefix}-replace-toggle`}
              className="inline-flex min-h-8 items-center gap-2 text-xs text-ink-secondary cursor-pointer"
            >
              <input
                id={`${idPrefix}-replace-toggle`}
                type="checkbox"
                checked={replaceOnImport}
                onChange={(e) => setReplaceOnImport(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              Replace entire timetable instead of appending
            </label>

            <button
              type="button"
              disabled={!csvText.trim()}
              onClick={() => handleCsvProcess(csvText)}
              data-testid="import-csv-btn"
              className="btn-instrument inline-flex min-h-9 items-center gap-1.5 bg-success px-4 py-2 text-xs font-bold text-success-on hover:bg-success-hover disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {replaceOnImport ? 'Replace Timetable from CSV' : 'Import Rows'}
            </button>
          </div>

          {csvFeedback && (
            <div className="mt-3 space-y-1 text-xs" role="status" aria-live="polite">
              {csvFeedback.imported > 0 && (
                <p className="font-semibold text-success-text" data-testid="csv-import-success">
                  Imported {csvFeedback.imported} exam{csvFeedback.imported === 1 ? '' : 's'}.
                </p>
              )}
              {csvFeedback.warnings.map((w, i) => (
                <p key={`w-${i}`} className="font-semibold text-warning-text">
                  {w}
                </p>
              ))}
              {csvFeedback.errors.map((err, i) => (
                <p key={`e-${i}`} role="alert" className="font-semibold text-danger-text">
                  {err}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bulk Edit Toolbar (appears when rows are checked) */}
      {checkedIds.size > 0 && (
        <div
          role="region"
          aria-label="Bulk edit selected exams"
          className="flex flex-wrap items-center gap-2 rounded-control border border-status-info-border bg-status-info-bg px-3.5 py-2.5 text-xs text-status-info-text"
        >
          <span className="font-bold">{checkedIds.size} selected:</span>
          <select
            aria-label="Bulk set exam type"
            value={bulkExamType}
            onChange={(e) => setBulkExamType(e.target.value)}
            className={inlineSelectCls}
          >
            <option value="">Set Exam Type...</option>
            {scriptTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            aria-label="Bulk set language"
            value={bulkLanguage}
            onChange={(e) => setBulkLanguage(e.target.value)}
            className={inlineSelectCls}
          >
            <option value="">Set Language...</option>
            <option value="auto">Auto</option>
            <option value="en">English</option>
            <option value="zh-HK">Cantonese (zh-HK)</option>
            <option value="zh-CN">Putonghua (zh-CN)</option>
          </select>
          <input
            aria-label="Bulk set desk materials"
            type="text"
            value={bulkMaterials}
            onChange={(e) => setBulkMaterials(e.target.value)}
            placeholder="Set Desk Materials..."
            className={`${inlineSelectCls} w-44`}
          />
          <button
            type="button"
            onClick={handleApplyBulkPatch}
            className="btn-instrument inline-flex min-h-8 items-center bg-brand px-3 py-1 font-bold text-brand-on hover:bg-brand-hover cursor-pointer"
          >
            Apply to Selected
          </button>
          <button
            type="button"
            onClick={handleRequestBulkDelete}
            className="btn-instrument ml-auto inline-flex min-h-8 items-center bg-danger px-3 py-1 font-bold text-danger-on hover:bg-danger-hover cursor-pointer"
          >
            Delete Selected
          </button>
        </div>
      )}

      {/* Paginated Read-First Timetable Table (Click Edit on any row to expand editor inline) */}
      <div
        role="region"
        aria-label="Examination timetable table"
        tabIndex={0}
        className="overflow-x-auto rounded-frame border border-edge bg-surface"
      >
        <table className="w-full text-left border-collapse text-xs">
          <caption className="sr-only">Examination timetable entries</caption>
          <thead>
            <tr className="border-b border-edge bg-surface-muted text-xs uppercase tracking-wider text-brand-text">
              <th scope="col" className="p-2.5 w-10">
                <label className="inline-flex min-h-6 min-w-6 items-center justify-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allFilteredChecked}
                    onChange={toggleCheckAllFiltered}
                    aria-label="Select all filtered exams"
                    className="h-4 w-4"
                  />
                </label>
              </th>
              <th scope="col" className="p-2.5">
                Form / Date
              </th>
              <th scope="col" className="p-2.5">
                Time
              </th>
              <th scope="col" className="p-2 min-w-[160px]">
                Exam Paper &amp; Venue
              </th>
              <th scope="col" className="p-2 w-24">
                Duration
              </th>
              <th scope="col" className="p-2 min-w-[148px]">
                Exam Type (Script)
              </th>
              <th scope="col" className="p-2 min-w-[116px]">
                Language
              </th>
              <th scope="col" className="p-2 pr-3 text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-edge-subtle">
            {filteredExams.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-6 text-center">
                  <div className="space-y-2">
                    <p className="text-ink-muted">No exam papers match the current filter.</p>
                    {(formFilter !== 'ALL' || dateFilter !== 'ALL' || searchQuery.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormFilter('ALL');
                          setDateFilter('ALL');
                          setSearchQuery('');
                          setCurrentPage(1);
                        }}
                        className="btn-instrument inline-flex min-h-9 items-center bg-brand px-3 py-1.5 text-xs font-bold text-brand-on hover:bg-brand-hover cursor-pointer"
                      >
                        Clear Filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              visibleExams.map((exam, rowIdx) => {
                const script = scriptByType.get(exam.examType) ?? null;
                const resolvedLang = resolveExamLanguage(exam, script);
                const isSelected = exam.id === selectedExamId;
                const isRowEditing = inlineEditId === exam.id;
                const deferRowPaint = pageSize === 'all' && rowIdx >= 15 && !isRowEditing;

                return (
                  <Fragment key={exam.id}>
                    <tr
                      className={`transition ${
                        isRowEditing || isSelected
                          ? 'bg-surface-active'
                          : 'hover:bg-surface-hover'
                      } ${deferRowPaint ? 'table-row-deferred' : ''}`}
                    >
                      <td className="p-2.5 align-top">
                        <label className="inline-flex min-h-6 min-w-6 items-center justify-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checkedIds.has(exam.id)}
                            onChange={() => toggleCheck(exam.id)}
                            aria-label={`Select ${exam.subject}`}
                            className="h-4 w-4"
                          />
                        </label>
                      </td>
                      <td className="p-2.5 align-top whitespace-nowrap">
                        <div className="font-bold text-ink">{exam.form || '—'}</div>
                        <div className="text-xs text-ink-muted tabular-nums">
                          {exam.examDate ? formatWyhkDate(exam.examDate, true) : ''}
                          {exam.examDay ? ` · ${exam.examDay}` : ''}
                        </div>
                      </td>
                      <td className="p-2.5 align-top whitespace-nowrap tabular-nums">
                        {exam.scheduledStart ? (
                          <>
                            <div className="font-semibold text-ink">
                              {formatScheduleTime(exam.scheduledStart, clockFormat)}
                            </div>
                            <div className="text-xs text-ink-muted">
                              –{' '}
                              {exam.scheduledEnd
                                ? formatScheduleTime(exam.scheduledEnd, clockFormat)
                                : ''}
                            </div>
                          </>
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                      <td className="p-2.5 align-top">
                        <div className="font-bold text-xs sm:text-[13px] text-ink">
                          {exam.subject}
                        </div>
                        {exam.venue && (
                          <div
                            className="text-xs text-ink-muted truncate max-w-[200px]"
                            title={exam.venue}
                          >
                            {exam.venue}
                          </div>
                        )}
                        {exam.notes && (
                          <div
                            className="text-xs mt-0.5 truncate max-w-[200px] text-warning-text"
                            title={exam.notes}
                          >
                            {exam.notes}
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 align-top whitespace-nowrap">
                        <div className="font-semibold tabular-nums text-ink">
                          {exam.duration} min
                        </div>
                        {exam.readingTime > 0 && (
                          <div className="text-xs mt-0.5 font-semibold tabular-nums text-brand-text">
                            +{exam.readingTime}m read
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 align-top">
                        <span className="text-ink-secondary">{exam.examType}</span>
                      </td>
                      <td className="p-2.5 align-top whitespace-nowrap">
                        <span className="text-ink-secondary">
                          {exam.language === 'auto'
                            ? `Auto (${getLanguageDisplayName(resolvedLang)})`
                            : getLanguageDisplayName(resolvedLang)}
                        </span>
                      </td>
                      <td className="p-2.5 align-top whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectExam(exam.id)}
                            aria-label={`${isSelected ? 'Loaded' : 'Load'} ${exam.subject}`}
                            className={`btn-instrument inline-flex min-h-8 items-center px-2.5 py-1 text-xs font-bold cursor-pointer ${
                              isSelected
                                ? 'bg-success text-success-on'
                                : 'border border-secondary-btn-border bg-secondary-btn text-secondary-btn-text hover:bg-brand hover:text-brand-on'
                            }`}
                          >
                            {isSelected ? 'Loaded' : 'Load'}
                          </button>
                          <button
                            type="button"
                            aria-expanded={isRowEditing}
                            onClick={() => {
                              if (isRowEditing) {
                                closeEditor();
                              } else {
                                setShowAddForm(false);
                                setEditing({ ...exam });
                                setIsCustomTypeMode(!scriptTypes.includes(exam.examType));
                                setInlineEditId(exam.id);
                                setFormError('');
                                scrollEditorIntoView();
                              }
                            }}
                            aria-label={`Edit details for ${exam.subject}`}
                            title={isRowEditing ? 'Close inline editor' : 'Edit all details inline'}
                            className={`btn-instrument inline-flex h-9 w-9 items-center justify-center cursor-pointer ${
                              isRowEditing
                                ? 'bg-brand text-brand-on'
                                : 'text-brand-text hover:bg-secondary-btn hover:text-secondary-btn-text'
                            }`}
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicate(exam)}
                            aria-label={`Duplicate ${exam.subject}`}
                            title="Duplicate row"
                            className="btn-instrument inline-flex h-9 w-9 items-center justify-center text-brand-text hover:bg-secondary-btn hover:text-secondary-btn-text cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({ ids: [exam.id], label: `"${exam.subject}"` })
                            }
                            aria-label={`Delete ${exam.subject}`}
                            title="Delete exam"
                            className="btn-instrument inline-flex h-9 w-9 items-center justify-center text-danger-text hover:bg-status-crit-bg cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isRowEditing && (
                      <tr className="bg-surface-elevated">
                        <td colSpan={8} className="p-0">
                          <div className="sticky left-0 max-w-[calc(100vw-3rem)]">
                            {renderExamEditorForm(true)}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination & Page-Size Bar (keeps initial DOM crisp on 90+ exam timetables) */}
      {(filteredExams.length > 25 || pageSize !== 25) && (
        <nav
          aria-label="Timetable pagination"
          className="flex flex-wrap items-center justify-between gap-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Rows per page">
            <span className="font-semibold text-ink-muted mr-1">Rows per page:</span>
            {([25, 50, 'all'] as const).map((size) => (
              <button
                key={String(size)}
                type="button"
                aria-pressed={pageSize === size}
                onClick={() => {
                  setPageSize(size);
                  setCurrentPage(1);
                }}
                data-testid={`exams-page-size-${size}`}
                className={`btn-instrument inline-flex min-h-8 items-center px-2.5 py-1 font-bold cursor-pointer ${
                  pageSize === size
                    ? 'bg-brand text-brand-on'
                    : 'border border-secondary-btn-border bg-secondary-btn text-secondary-btn-text hover:bg-secondary-btn-hover'
                }`}
              >
                {size === 'all' ? `All (${filteredExams.length})` : size}
              </button>
            ))}
          </div>

          {pageSize !== 'all' && totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="btn-instrument inline-flex min-h-8 items-center gap-1 border border-secondary-btn-border bg-secondary-btn px-2.5 py-1 font-bold text-secondary-btn-text hover:bg-secondary-btn-hover disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </button>
              <span className="font-semibold tabular-nums text-ink-secondary">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="btn-instrument inline-flex min-h-8 items-center gap-1 border border-secondary-btn-border bg-secondary-btn px-2.5 py-1 font-bold text-secondary-btn-text hover:bg-secondary-btn-hover disabled:opacity-40 cursor-pointer"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </nav>
      )}

      <ConfirmModal
        isOpen={pendingDelete !== null}
        title="Delete Exam Entry?"
        message={`Are you sure you want to delete ${pendingDelete?.label ?? 'this exam'} from the timetable? This cannot be undone unless you re-import a backup.`}
        confirmLabel="Delete"
        theme={theme}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
});
