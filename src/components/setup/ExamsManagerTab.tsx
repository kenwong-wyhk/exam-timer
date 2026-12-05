import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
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

export function ExamsManagerTab({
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
  const isDark = theme === 'dark';
  const defaultType = scripts[0]?.examType ?? 'English Written (Calculator)';

  // Filter state
  const [formFilter, setFormFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Add / Edit Drawer form state
  const [showEditorForm, setShowEditorForm] = useState(false);
  const [editing, setEditing] = useState<ExamItem>(() => createBlankExam(defaultType));
  const [isCustomTypeMode, setIsCustomTypeMode] = useState(false);
  const [isEditingExisting, setIsEditingExisting] = useState(false);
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

  // Live CSV preview before teacher clicks Import (so uploaded files can be reviewed before replacing!)
  const csvPreview = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseExamsCsv(csvText, scriptTypes);
  }, [csvText, scriptTypes]);

  // Distinct Forms & Dates from current exams
  const availableForms = useMemo(() => {
    const set = new Set<string>();
    for (const e of exams) {
      if (e.form) set.add(e.form);
    }
    return Array.from(set).sort();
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
        const hay = `${e.subject} ${e.venue} ${e.examType} ${e.form} ${e.notes} ${e.materials}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [exams, formFilter, dateFilter, searchQuery]);

  const inputCls = `w-full rounded-xl border px-3 py-2 text-xs sm:text-sm transition focus:outline-none focus:ring-2 focus:ring-[#004898] ${
    isDark
      ? 'bg-[#001028] border-[#1D5396] text-white placeholder:text-[#7DA4D4]'
      : 'bg-white border-[#B8CDE6] text-black placeholder:text-slate-400'
  }`;

  const inlineSelectCls = `rounded-lg border px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-[#004898] ${
    isDark
      ? 'bg-[#001028] border-[#1D5396] text-white'
      : 'bg-white border-[#B8CDE6] text-black'
  }`;

  const cardCls = `rounded-2xl border p-4 ${
    isDark ? 'bg-[#001F47]/90 border-[#1A4E8C]' : 'bg-[#F5F8FC] border-[#C5D5E8]'
  }`;

  const scrollEditorIntoView = () => {
    window.requestAnimationFrame(() => {
      editorFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
    setIsEditingExisting(false);
    setShowEditorForm(false);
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

  // Load CSV file into preview textarea first so teacher can review & check "Replace" before applying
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

  return (
    <div className="space-y-4">
      {/* Term / School Header Metadata */}
      <div className={cardCls}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider mb-1 opacity-75">
              School Name
            </label>
            <input
              type="text"
              value={configMeta.schoolName}
              onChange={(e) =>
                onUpdateConfigMeta({ ...configMeta, schoolName: e.target.value })
              }
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider mb-1 opacity-75">
              Examination Term / Period Name
            </label>
            <input
              type="text"
              value={configMeta.termName}
              onChange={(e) =>
                onUpdateConfigMeta({ ...configMeta, termName: e.target.value })
              }
              placeholder="e.g., 2026-27 Final Examination (Jun 2027)"
              className={inputCls}
            />
          </div>
        </div>
      </div>

      {/* Top Action Bar: Filter by Form/Date/Search + Add Exam + CSV Import/Export */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Form Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFormFilter('ALL')}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer transition ${
              formFilter === 'ALL'
                ? 'bg-[#004898] text-white'
                : isDark
                  ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC]'
                  : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#C5D5E8]'
            }`}
          >
            All ({exams.length})
          </button>
          {availableForms.map((f) => {
            const count = exams.filter((e) => e.form === f).length;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFormFilter(f)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer transition ${
                  formFilter === f
                    ? 'bg-[#004898] text-white'
                    : isDark
                      ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC]'
                      : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                {f} ({count})
              </button>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditing(createBlankExam(defaultType, formFilter !== 'ALL' ? formFilter : 'F1'));
              setIsCustomTypeMode(false);
              setIsEditingExisting(false);
              setFormError('');
              setShowEditorForm((v) => !v);
              scrollEditorIntoView();
            }}
            data-testid="toggle-add-exam-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#004898] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0058B8] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Exam
          </button>

          <button
            type="button"
            onClick={() => setShowCsvPanel((v) => !v)}
            data-testid="toggle-csv-panel-btn"
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
              showCsvPanel
                ? 'bg-emerald-700 text-white'
                : isDark
                  ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC] border border-[#2868B5]'
                  : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#C5D5E8]'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel / CSV Import
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer ${
              isDark
                ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC] border border-[#2868B5]'
                : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#C5D5E8]'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            Export Excel CSV
          </button>
        </div>
      </div>

      {/* Date Filter + Search Bar + Showing X of Y badge */}
      <div className="space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className={inputCls}
          >
            <option value="ALL">All Dates ({availableDates.length} exam days)</option>
            {availableDates.map(([iso, label]) => (
              <option key={iso} value={iso}>
                {label}
              </option>
            ))}
          </select>

          <div className="sm:col-span-2 relative">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by subject, venue (e.g. Hall, IHC), or notes..."
              className={`${inputCls} pl-9 ${searchQuery ? 'pr-9' : ''}`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                title="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold tabular-nums ${
              isDark
                ? 'bg-[#00285C] text-[#B8D4F6]'
                : 'bg-[#EBF2FA] text-[#004898]'
            }`}
          >
            Showing {filteredExams.length} of {exams.length} exams
          </span>
          {(formFilter !== 'ALL' || dateFilter !== 'ALL' || searchQuery.trim()) && (
            <button
              type="button"
              onClick={() => {
                setFormFilter('ALL');
                setDateFilter('ALL');
                setSearchQuery('');
              }}
              className={`font-bold underline underline-offset-2 cursor-pointer ${
                isDark ? 'text-[#EFBD2D] hover:text-[#FCE28A]' : 'text-[#004898] hover:text-[#003570]'
              }`}
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Expandable Add / Edit Detailed Exam Form */}
      {showEditorForm && (
        <form ref={editorFormRef} onSubmit={handleSubmit} className={cardCls}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold uppercase tracking-wider">
              {isEditingExisting ? `Edit Exam: ${editing.subject}` : 'Add New Exam Entry'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowEditorForm(false);
                setIsEditingExisting(false);
                setIsCustomTypeMode(false);
                setFormError('');
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1 opacity-80">Form / Level</label>
              <input
                type="text"
                value={editing.form}
                onChange={(e) => setEditing({ ...editing, form: e.target.value })}
                placeholder="F1, F2, F3, F4, F5"
                className={inputCls}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1 opacity-80">Exam Date</label>
              <input
                type="date"
                value={editing.examDate}
                onChange={(e) => setEditing({ ...editing, examDate: e.target.value })}
                className={inputCls}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1 opacity-80">Exam Day Label</label>
              <input
                type="text"
                value={editing.examDay}
                onChange={(e) => setEditing({ ...editing, examDay: e.target.value })}
                placeholder="Day 1"
                className={inputCls}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold mb-1 opacity-80">Start</label>
                <input
                  type="time"
                  value={editing.scheduledStart}
                  onChange={(e) => handleStartEndChange('scheduledStart', e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 opacity-80">End</label>
                <input
                  type="time"
                  value={editing.scheduledEnd}
                  onChange={(e) => handleStartEndChange('scheduledEnd', e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1 opacity-80">Subject / Exam Paper *</label>
              <input
                type="text"
                value={editing.subject}
                onChange={(e) => setEditing({ ...editing, subject: e.target.value })}
                placeholder="e.g., F1 Maths. 1 (Conventional)"
                className={inputCls}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1 opacity-80">Exam Type (Script) *</label>
              {isCustomTypeMode ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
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
                    title="Choose from existing scripts"
                    className="rounded-lg px-2 py-2 text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <select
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
              <label className="block text-xs font-semibold mb-1 opacity-80">Language</label>
              <select
                value={editing.language}
                onChange={(e) =>
                  setEditing({ ...editing, language: e.target.value as ExamLanguage })
                }
                className={inputCls}
              >
                <option value="auto">Auto (Cantonese/English; Putonghua if PTH)</option>
                <option value="en">English</option>
                <option value="zh-HK">Cantonese (zh-HK)</option>
                <option value="zh-CN">Putonghua (zh-CN)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1 opacity-80">Duration (min) *</label>
              <input
                type="number"
                min={1}
                max={600}
                value={editing.duration}
                onChange={(e) => handleEditingDurationChange(Number(e.target.value))}
                className={inputCls}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1 opacity-80">Reading Time (min)</label>
              <input
                type="number"
                min={0}
                max={120}
                value={editing.readingTime}
                onChange={(e) => setEditing({ ...editing, readingTime: Number(e.target.value) })}
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1 opacity-80">Venue</label>
              <input
                type="text"
                value={editing.venue}
                onChange={(e) => setEditing({ ...editing, venue: e.target.value })}
                placeholder="e.g., Hall, IHC, Rm 3W - Rm 3K"
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1 opacity-80">
                Desk Materials (<code className="font-mono">{'{materials}'}</code> for E.6)
              </label>
              <input
                type="text"
                value={editing.materials}
                onChange={(e) => setEditing({ ...editing, materials: e.target.value })}
                placeholder="e.g., one Question-Answer Book and one Rough Work Sheet"
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1 opacity-80">
                Notes (<code className="font-mono">{'{notes}'}</code> — shown on invigilator console)
              </label>
              <input
                type="text"
                value={editing.notes}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                placeholder="e.g., Flag Raising Ceremony starts at 8:10"
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold mb-1 opacity-80">
                Optional Specific Voice Override
              </label>
              <select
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

          {formError && <p className="mt-2 text-xs font-semibold text-[#FF7A82]">{formError}</p>}

          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              data-testid="save-exam-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#004898] px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#0058B8] cursor-pointer"
            >
              {isEditingExisting ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {isEditingExisting ? 'Update Exam' : 'Add Exam'}
            </button>
          </div>
        </form>
      )}

      {/* Expandable Bulk Excel / CSV Import Panel */}
      {showCsvPanel && (
        <div className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-bold uppercase tracking-wider">
                Excel / Google Sheets Paste &amp; CSV Import
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCsvText(SAMPLE_CSV);
                  setCsvFeedback(null);
                }}
                className={`text-xs font-semibold hover:underline cursor-pointer ${
                  isDark ? 'text-[#7BB4F8]' : 'text-[#004898]'
                }`}
              >
                Load Sample CSV
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                onChange={(e) => void handleCsvFileUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC] border border-[#2868B5]'
                    : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                Load .csv File into Preview
              </button>
            </div>
          </div>

          <p className={`text-xs mb-2 ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
            Paste directly from <strong>Excel / Google Sheets</strong> (tab-separated) or standard CSV. Automatically normalizes Excel dates (<code className="font-mono">3/12/2026</code>, <code className="font-mono">3-Dec-26</code>) and times (<code className="font-mono">8:15:00 AM</code>).
          </p>

          <textarea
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
              className={`mt-2 rounded-xl border px-3 py-2 text-xs space-y-1 ${
                csvPreview.errors.length > 0
                  ? isDark
                    ? 'bg-rose-950/35 border-[#FF5A65]/50 text-rose-200'
                    : 'bg-rose-50 border-[#D7000F]/40 text-rose-900'
                  : csvPreview.warnings.length > 0
                    ? isDark
                      ? 'bg-amber-950/35 border-[#EFBD2D]/50 text-[#FCE28A]'
                      : 'bg-amber-50 border-amber-400 text-amber-950'
                    : isDark
                      ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-900'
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
                <p key={i} className="flex items-start gap-1 text-[11px]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </p>
              ))}
              {csvPreview.errors.slice(0, 3).map((err, i) => (
                <p key={i} className="text-[11px] font-semibold">
                  {err}
                </p>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={replaceOnImport}
                onChange={(e) => setReplaceOnImport(e.target.checked)}
                className="rounded"
              />
              Replace entire timetable instead of appending
            </label>

            <button
              type="button"
              disabled={!csvText.trim()}
              onClick={() => handleCsvProcess(csvText)}
              data-testid="import-csv-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-600 disabled:opacity-40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              {replaceOnImport ? 'Replace Timetable from CSV' : 'Import Rows'}
            </button>
          </div>

          {csvFeedback && (
            <div className="mt-3 space-y-1 text-xs">
              {csvFeedback.imported > 0 && (
                <p className="font-semibold text-emerald-400" data-testid="csv-import-success">
                  Imported {csvFeedback.imported} exam{csvFeedback.imported === 1 ? '' : 's'}.
                </p>
              )}
              {csvFeedback.warnings.map((w, i) => (
                <p key={`w-${i}`} className="text-amber-400">
                  {w}
                </p>
              ))}
              {csvFeedback.errors.map((err, i) => (
                <p key={`e-${i}`} className="text-[#FF7A82]">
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
          className={`flex flex-wrap items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            isDark
              ? 'bg-[#00285C]/70 border-[#2868B5] text-[#DCEBFF]'
              : 'bg-[#EBF2FA] border-[#004898]/40 text-[#00326E]'
          }`}
        >
          <span className="font-bold">{checkedIds.size} selected:</span>
          <select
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
            type="text"
            value={bulkMaterials}
            onChange={(e) => setBulkMaterials(e.target.value)}
            placeholder="Set Desk Materials..."
            className={`${inlineSelectCls} w-44`}
          />
          <button
            type="button"
            onClick={handleApplyBulkPatch}
            className="rounded-lg bg-[#004898] px-3 py-1 font-bold text-white hover:bg-[#0058B8] cursor-pointer"
          >
            Apply to Selected
          </button>
          <button
            type="button"
            onClick={handleRequestBulkDelete}
            className="ml-auto rounded-lg bg-[#D7000F] px-3 py-1 font-bold text-white hover:bg-[#B8000D] cursor-pointer"
          >
            Delete Selected
          </button>
        </div>
      )}

      {/* Spreadsheet-Style Timetable Table (Inline editable!) */}
      <div
        className={`overflow-x-auto rounded-2xl border ${
          isDark ? 'border-[#1A4E8C] bg-[#00122A]' : 'border-[#C5D5E8] bg-white'
        }`}
      >
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr
              className={`border-b text-[11px] uppercase tracking-wider ${
                isDark
                  ? 'bg-[#00285C] border-[#1A5CA8] text-[#B8D4F6]'
                  : 'bg-[#EBF2FA] border-[#C5D5E8] text-[#004898]'
              }`}
            >
              <th className="p-2.5 w-8">
                <input
                  type="checkbox"
                  checked={allFilteredChecked}
                  onChange={toggleCheckAllFiltered}
                  aria-label="Select all filtered exams"
                />
              </th>
              <th className="p-2.5">Form / Date</th>
              <th className="p-2.5">Time</th>
              <th className="p-2.5 min-w-[200px]">Exam Paper &amp; Venue</th>
              <th className="p-2.5 w-24">Duration</th>
              <th className="p-2.5 min-w-[180px]">Exam Type (Script)</th>
              <th className="p-2.5 min-w-[130px]">Language</th>
              <th className="p-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-current/10">
            {filteredExams.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-6 text-center">
                  <div className="space-y-2">
                    <p className="opacity-70">No exam papers match the current filter.</p>
                    {(formFilter !== 'ALL' || dateFilter !== 'ALL' || searchQuery.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormFilter('ALL');
                          setDateFilter('ALL');
                          setSearchQuery('');
                        }}
                        className={`inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                          isDark
                            ? 'bg-[#004898] hover:bg-[#0058B8] text-white'
                            : 'bg-[#004898] hover:bg-[#0058B8] text-white'
                        }`}
                      >
                        Clear Filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              filteredExams.map((exam) => {
                const script = scripts.find((s) => s.examType === exam.examType) ?? null;
                const resolvedLang = resolveExamLanguage(exam, script);
                const isSelected = exam.id === selectedExamId;

                return (
                  <tr
                    key={exam.id}
                    className={`transition ${
                      isSelected
                        ? isDark
                          ? 'bg-[#002B5E]/65'
                          : 'bg-[#EBF2FA]'
                        : isDark
                          ? 'hover:bg-[#001A3B]'
                          : 'hover:bg-[#F5F8FC]'
                    }`}
                  >
                    <td className="p-2.5 align-top">
                      <input
                        type="checkbox"
                        checked={checkedIds.has(exam.id)}
                        onChange={() => toggleCheck(exam.id)}
                        aria-label={`Select ${exam.subject}`}
                      />
                    </td>
                    <td className="p-2.5 align-top whitespace-nowrap">
                      <div className="font-bold">{exam.form || '—'}</div>
                      <div className="text-[11px] opacity-70 tabular-nums">
                        {exam.examDate ? formatWyhkDate(exam.examDate, true) : ''}
                        {exam.examDay ? ` • ${exam.examDay}` : ''}
                      </div>
                    </td>
                    <td className="p-2.5 align-top whitespace-nowrap tabular-nums">
                      {exam.scheduledStart ? (
                        <>
                          <div className="font-semibold">
                            {formatScheduleTime(exam.scheduledStart, clockFormat)}
                          </div>
                          <div className="text-[11px] opacity-65">
                            – {exam.scheduledEnd ? formatScheduleTime(exam.scheduledEnd, clockFormat) : ''}
                          </div>
                        </>
                      ) : (
                        <span className="opacity-50">—</span>
                      )}
                    </td>
                    <td className="p-2.5 align-top">
                      <div className="font-bold text-xs sm:text-[13px]">{exam.subject}</div>
                      {exam.venue && (
                        <div className="text-[11px] opacity-70 truncate max-w-[260px]" title={exam.venue}>
                          {exam.venue}
                        </div>
                      )}
                      {exam.notes && (
                        <div
                          className={`text-[10px] mt-0.5 truncate max-w-[260px] ${
                            isDark ? 'text-amber-300/90' : 'text-amber-800'
                          }`}
                          title={exam.notes}
                        >
                          {exam.notes}
                        </div>
                      )}
                    </td>
                    <td className="p-2.5 align-top">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={1}
                          max={600}
                          value={exam.duration}
                          onChange={(e) => {
                            const nextDur = Number(e.target.value);
                            if (Number.isFinite(nextDur) && nextDur > 0) {
                              const syncedEnd = exam.scheduledStart
                                ? addMinutesToScheduleTime(exam.scheduledStart, nextDur) ??
                                  exam.scheduledEnd
                                : exam.scheduledEnd;
                              onSaveExam({ ...exam, duration: nextDur, scheduledEnd: syncedEnd });
                            }
                          }}
                          aria-label={`Duration for ${exam.subject}`}
                          className={`${inlineSelectCls} w-16 tabular-nums font-semibold`}
                        />
                        <span className="opacity-65">m</span>
                      </div>
                      {exam.readingTime > 0 && (
                        <div
                          className={`text-[10px] mt-0.5 font-semibold ${
                            isDark ? 'text-[#7BB4F8]' : 'text-[#004898]'
                          }`}
                        >
                          +{exam.readingTime}m read
                        </div>
                      )}
                    </td>
                    <td className="p-2.5 align-top">
                      <select
                        value={exam.examType}
                        onChange={(e) => onSaveExam({ ...exam, examType: e.target.value })}
                        aria-label={`Exam type for ${exam.subject}`}
                        className={`${inlineSelectCls} w-full`}
                      >
                        {!scriptTypes.includes(exam.examType) && (
                          <option value={exam.examType}>{exam.examType}</option>
                        )}
                        {scriptTypes.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2.5 align-top">
                      <select
                        value={exam.language}
                        onChange={(e) =>
                          onSaveExam({ ...exam, language: e.target.value as ExamLanguage })
                        }
                        aria-label={`Language for ${exam.subject}`}
                        className={`${inlineSelectCls} w-full`}
                      >
                        <option value="auto">Auto ({getLanguageDisplayName(resolvedLang)})</option>
                        <option value="en">English</option>
                        <option value="zh-HK">Cantonese (zh-HK)</option>
                        <option value="zh-CN">Putonghua (zh-CN)</option>
                      </select>
                    </td>
                    <td className="p-2.5 align-top whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectExam(exam.id)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-700 text-white'
                              : isDark
                                ? 'bg-[#00285C] hover:bg-[#004898] text-white'
                                : 'bg-[#F0F5FB] hover:bg-[#004898] hover:text-white text-[#004898]'
                          }`}
                        >
                          {isSelected ? 'Loaded' : 'Load'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing({ ...exam });
                            setIsCustomTypeMode(!scriptTypes.includes(exam.examType));
                            setIsEditingExisting(true);
                            setShowEditorForm(true);
                            setFormError('');
                            scrollEditorIntoView();
                          }}
                          title="Edit all details"
                          className={`rounded-lg p-1.5 cursor-pointer ${
                            isDark ? 'hover:bg-[#00285C] text-[#CFE4FF]' : 'hover:bg-[#EBF2FA] text-[#004898]'
                          }`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(exam)}
                          title="Duplicate row"
                          className={`rounded-lg p-1.5 cursor-pointer ${
                            isDark ? 'hover:bg-[#00285C] text-[#CFE4FF]' : 'hover:bg-[#EBF2FA] text-[#004898]'
                          }`}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({ ids: [exam.id], label: `"${exam.subject}"` })
                          }
                          title="Delete exam"
                          className={`rounded-lg p-1.5 cursor-pointer ${
                            isDark ? 'hover:bg-[#D7000F]/20 text-[#FF7A82]' : 'hover:bg-[#FDF0F1] text-[#D7000F]'
                          }`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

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
}
