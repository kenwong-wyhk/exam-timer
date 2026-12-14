import { memo, useId, useMemo } from 'react';
import {
  AlertTriangle,
  Bell,
  Info,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ChimeStyle, ResolvedLanguage, VoiceSettings } from '../../types';
import { groupVoicesByLanguage, hasVoiceForLanguage } from '../../lib/speechEngine';

interface VoiceAudioTabProps {
  voiceSettings: VoiceSettings;
  voices: SpeechSynthesisVoice[];
  isSpeechSupported: boolean;
  theme: 'dark' | 'light';
  onUpdateVoiceSettings: (next: VoiceSettings) => void;
  onTestLanguageVoice: (lang: ResolvedLanguage) => void;
  onTestActiveExamVoice: () => void;
}

export const VoiceAudioTab = memo(function VoiceAudioTab({
  voiceSettings,
  voices,
  isSpeechSupported,
  onUpdateVoiceSettings,
  onTestLanguageVoice,
  onTestActiveExamVoice,
}: VoiceAudioTabProps) {
  const idPrefix = useId();
  const voiceGroups = useMemo(() => groupVoicesByLanguage(voices), [voices]);
  const offlineCount = useMemo(() => voices.filter((v) => v.localService).length, [voices]);
  const onlineCount = voices.length - offlineCount;

  const hasNonDefaultDelivery =
    Math.abs(voiceSettings.rate - 1.0) > 0.001 ||
    Math.abs(voiceSettings.pitch - 1.0) > 0.001 ||
    Math.abs(voiceSettings.volume - 1.0) > 0.001 ||
    Math.abs(voiceSettings.chimeVolume - 0.7) > 0.001;

  const selectCls =
    'w-full min-h-9 rounded-control border border-input-border bg-input px-3 py-2 text-sm text-ink transition';

  const cardCls = 'rounded-frame border border-edge bg-surface-elevated p-4 space-y-4';

  const renderVoiceDropdown = (
    fieldId: string,
    label: string,
    value: string,
    onChange: (uri: string) => void,
    testLang?: ResolvedLanguage,
  ) => {
    const availability = testLang ? hasVoiceForLanguage(voices, testLang) : null;
    return (
      <div className="space-y-1.5">
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <label htmlFor={fieldId} className="text-xs font-semibold text-ink-secondary">
              {label}
            </label>
            {availability && !availability.hasAny && (
              <span className="inline-flex items-center gap-1 rounded-tag border border-status-warn-border bg-status-warn-bg px-2 py-0.5 text-[11px] font-bold text-status-warn-text">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                Voice Pack Missing
              </span>
            )}
            {availability && availability.hasAny && !availability.hasLocal && (
              <span className="inline-flex items-center gap-1 rounded-tag border border-status-info-border bg-status-info-bg px-2 py-0.5 text-[11px] font-bold text-status-info-text">
                Online Only
              </span>
            )}
          </div>
          {testLang && (
            <button
              type="button"
              onClick={() => onTestLanguageVoice(testLang)}
              aria-label={`Test ${label}`}
              className="btn-instrument inline-flex min-h-8 items-center gap-1 border border-secondary-btn-border bg-secondary-btn px-2.5 py-1 text-xs font-bold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              Test
            </button>
          )}
        </div>
        <select
          id={fieldId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={selectCls}
        >
          <option value="">Auto-detect best available browser/OS voice</option>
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
    );
  };

  return (
    <div className="space-y-5">
      {/* Speech Support & Offline Voice Inventory Status */}
      <div
        className={`flex items-start gap-3 rounded-frame border p-3.5 text-xs ${
          isSpeechSupported
            ? 'border-status-info-border bg-status-info-bg text-status-info-text'
            : 'border-status-crit-border bg-status-crit-bg text-status-crit-text'
        }`}
      >
        <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 max-w-prose">
          <p className="font-bold">
            {isSpeechSupported
              ? `${voices.length} speech voice${voices.length === 1 ? '' : 's'} detected (${offlineCount} offline local OS, ${onlineCount} online).`
              : 'Web Speech API is not supported in this browser.'}
          </p>
          <p className="leading-relaxed">
            Cantonese (zh-HK) is used for Chinese exams by default; Putonghua (zh-CN) is only used
            for Putonghua exams/tests. If a Cantonese or Putonghua voice pack is marked missing,
            install Chinese (Hong Kong / PRC) speech packs in Windows Settings → Time &amp; Language
            → Speech.
          </p>
        </div>
      </div>

      {/* Offline Safety & Quick Silent Toggle */}
      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label
            htmlFor={`${idPrefix}-prefer-offline`}
            className="inline-flex items-start gap-2.5 text-xs sm:text-sm cursor-pointer max-w-prose"
          >
            <input
              id={`${idPrefix}-prefer-offline`}
              type="checkbox"
              checked={voiceSettings.preferOfflineVoices !== false}
              onChange={(e) =>
                onUpdateVoiceSettings({
                  ...voiceSettings,
                  preferOfflineVoices: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 shrink-0"
            />
            <span>
              <strong className="inline-flex items-center gap-1.5 text-ink">
                <ShieldCheck className="h-4 w-4 text-success-text shrink-0" aria-hidden="true" />
                Prefer Offline Local OS Voices (Recommended for Exam Halls)
              </strong>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                Prioritizes locally installed Windows/macOS voices over cloud voices that can fail
                or hang on flaky hall Wi-Fi. Cloud voices also automatically fall back to local OS
                voices if an error occurs.
              </span>
            </span>
          </label>

          <button
            type="button"
            aria-pressed={voiceSettings.muted}
            onClick={() =>
              onUpdateVoiceSettings({ ...voiceSettings, muted: !voiceSettings.muted })
            }
            className={`btn-instrument inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-bold cursor-pointer ${
              voiceSettings.muted
                ? 'bg-danger text-danger-on hover:bg-danger-hover'
                : 'border border-secondary-btn-border bg-secondary-btn text-secondary-btn-text hover:bg-secondary-btn-hover'
            }`}
          >
            {voiceSettings.muted ? (
              <>
                <VolumeX className="h-4 w-4" aria-hidden="true" />
                Silent Mode: ON (Audio Muted)
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                Audio Active
              </>
            )}
          </button>
        </div>
      </div>

      {/* Per-Language Voice Selectors */}
      <div className={cardCls}>
        <h2 className="text-sm font-bold uppercase tracking-wider text-ink">
          Voice Selection by Language
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {renderVoiceDropdown(
            `${idPrefix}-voice-en`,
            'English Voice (en)',
            voiceSettings.voiceByLanguage.en,
            (uri) =>
              onUpdateVoiceSettings({
                ...voiceSettings,
                voiceByLanguage: { ...voiceSettings.voiceByLanguage, en: uri },
              }),
            'en',
          )}

          {renderVoiceDropdown(
            `${idPrefix}-voice-zh-hk`,
            'Cantonese Voice (zh-HK — Default Chinese)',
            voiceSettings.voiceByLanguage['zh-HK'],
            (uri) =>
              onUpdateVoiceSettings({
                ...voiceSettings,
                voiceByLanguage: { ...voiceSettings.voiceByLanguage, 'zh-HK': uri },
              }),
            'zh-HK',
          )}

          {renderVoiceDropdown(
            `${idPrefix}-voice-zh-cn`,
            'Putonghua Voice (zh-CN — Putonghua Exams Only)',
            voiceSettings.voiceByLanguage['zh-CN'],
            (uri) =>
              onUpdateVoiceSettings({
                ...voiceSettings,
                voiceByLanguage: { ...voiceSettings.voiceByLanguage, 'zh-CN': uri },
              }),
            'zh-CN',
          )}

          {renderVoiceDropdown(
            `${idPrefix}-voice-fallback`,
            'Global Fallback Voice',
            voiceSettings.defaultVoiceURI,
            (uri) =>
              onUpdateVoiceSettings({
                ...voiceSettings,
                defaultVoiceURI: uri,
              }),
          )}
        </div>
      </div>

      {/* Speech Rate, Pitch, Volume */}
      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-ink">
            Speech Delivery &amp; Chime
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {hasNonDefaultDelivery && (
              <button
                type="button"
                data-testid="reset-voice-defaults-btn"
                onClick={() =>
                  onUpdateVoiceSettings({
                    ...voiceSettings,
                    rate: 1.0,
                    pitch: 1.0,
                    volume: 1.0,
                    chimeVolume: 0.7,
                  })
                }
                className="btn-instrument inline-flex min-h-9 items-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-3 py-2 text-xs font-bold text-gold-text hover:bg-secondary-btn-hover cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset Defaults
              </button>
            )}
            <button
              type="button"
              onClick={onTestActiveExamVoice}
              data-testid="test-audio-btn"
              className="btn-instrument inline-flex min-h-9 items-center gap-1.5 bg-brand px-4 py-2 text-xs font-bold text-brand-on hover:bg-brand-hover cursor-pointer"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Test Audio (Active Exam)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <div className="flex justify-between text-xs font-semibold mb-1.5">
              <label htmlFor={`${idPrefix}-rate`} className="text-ink-secondary">
                Speech Rate
              </label>
              <span className="tabular-nums text-ink">{voiceSettings.rate.toFixed(2)}x</span>
            </div>
            <input
              id={`${idPrefix}-rate`}
              type="range"
              min={0.7}
              max={1.3}
              step={0.05}
              value={voiceSettings.rate}
              aria-valuetext={`${voiceSettings.rate.toFixed(2)}x`}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, rate: Number(e.target.value) })
              }
              className="w-full min-h-6 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-ink-muted">
              <span>0.7x Slower</span>
              <span>1.0x (Default)</span>
              <span>1.3x Faster</span>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold mb-1.5">
              <label htmlFor={`${idPrefix}-pitch`} className="text-ink-secondary">
                Pitch
              </label>
              <span className="tabular-nums text-ink">{voiceSettings.pitch.toFixed(2)}</span>
            </div>
            <input
              id={`${idPrefix}-pitch`}
              type="range"
              min={0.5}
              max={1.5}
              step={0.05}
              value={voiceSettings.pitch}
              aria-valuetext={voiceSettings.pitch.toFixed(2)}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, pitch: Number(e.target.value) })
              }
              className="w-full min-h-6 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold mb-1.5">
              <label htmlFor={`${idPrefix}-volume`} className="text-ink-secondary">
                Voice Volume
              </label>
              <span className="tabular-nums text-ink">
                {Math.round(voiceSettings.volume * 100)}%
              </span>
            </div>
            <input
              id={`${idPrefix}-volume`}
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={voiceSettings.volume}
              aria-valuetext={`${Math.round(voiceSettings.volume * 100)} percent`}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, volume: Number(e.target.value) })
              }
              className="w-full min-h-6 cursor-pointer"
            />
          </div>
        </div>

        {/* Web Audio Chime Controls */}
        <div className="border-t border-edge-subtle pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
          <label
            htmlFor={`${idPrefix}-chime-enabled`}
            className="inline-flex min-h-9 items-center gap-2.5 text-sm font-semibold text-ink cursor-pointer"
          >
            <input
              id={`${idPrefix}-chime-enabled`}
              type="checkbox"
              checked={voiceSettings.chimeEnabled}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, chimeEnabled: e.target.checked })
              }
              className="h-4 w-4"
            />
            <Bell className="h-4 w-4 text-brand-text" aria-hidden="true" />
            Pre-Announcement Chime
          </label>

          <div>
            <label
              htmlFor={`${idPrefix}-chime-style`}
              className="block text-xs font-semibold mb-1 text-ink-secondary"
            >
              Chime Tone
            </label>
            <select
              id={`${idPrefix}-chime-style`}
              disabled={!voiceSettings.chimeEnabled}
              value={voiceSettings.chimeStyle}
              onChange={(e) =>
                onUpdateVoiceSettings({
                  ...voiceSettings,
                  chimeStyle: e.target.value as ChimeStyle,
                })
              }
              className={`${selectCls} disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              <option value="two-tone">Two-Tone Exam Hall Chime</option>
              <option value="gentle-bell">Gentle Single Bell</option>
              <option value="soft-chime">Soft Ascending Chime</option>
            </select>
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold mb-1.5">
              <label htmlFor={`${idPrefix}-chime-volume`} className="text-ink-secondary">
                Chime Volume
              </label>
              <span className="tabular-nums text-ink">
                {Math.round(voiceSettings.chimeVolume * 100)}%
              </span>
            </div>
            <input
              id={`${idPrefix}-chime-volume`}
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              disabled={!voiceSettings.chimeEnabled}
              value={voiceSettings.chimeVolume}
              aria-valuetext={`${Math.round(voiceSettings.chimeVolume * 100)} percent`}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, chimeVolume: Number(e.target.value) })
              }
              className="w-full min-h-6 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            />
          </div>
        </div>
      </div>
    </div>
  );
});
