import { useRef, useState } from 'react';
import {
  AudioLines,
  Film,
  Loader2,
  Mic,
  Music,
  RotateCcw,
  Scissors,
  Search,
  Square,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { loadMediaBlob, saveMediaBlob } from '../../../db/database';
import {
  decodeAudioFromBlob,
  detectSilences,
  downsampleToMono16k,
} from '../../../engine/analysis/audioAnalyzer';
import {
  analyzeAudioSignalMetrics,
  resolveVoiceEnhanceIntensity,
  type AudioSignalMetrics,
} from '../../../engine/ai/voiceEnhancement';
import { measureWaveformPeakDb } from '../../../engine/audio/audioProcessor';
import { VoiceoverRecorder } from '../../../engine/capture/voiceoverRecorder';
import { probeVideoMetadata } from '../../../engine/capture/webmDurationFix';
import { useProjectStore } from '../../../store/useProjectStore';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_MUSIC_TRACK,
  type SilenceRegion,
  type SynthMusicPreset,
  type VoiceEnhanceIntensity,
} from '../../../types/project';
import { Button, IconButton, InspectorSection, Select, TextInput } from '../../ui';
import {
  AdvancedSection,
  SliderField,
  ToggleField,
} from '../InspectorControls';

export function AudioTab() {
  const project = useProjectStore((s) => s.project);
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const detectedSilences = useProjectStore((s) => s.detectedSilences);
  const waveformPeaks = useProjectStore((s) => s.waveformPeaks);
  const copiedProperties = useProjectStore((s) => s.copiedProperties);
  const bypassAudioProcessing = useProjectStore((s) => s.bypassAudioProcessing);
  const setBypassAudioProcessing = useProjectStore((s) => s.setBypassAudioProcessing);

  const updateAudioConfig = useProjectStore((s) => s.updateAudioConfig);
  const setClipVolume = useProjectStore((s) => s.setClipVolume);
  const copyProperties = useProjectStore((s) => s.copyProperties);
  const pasteProperties = useProjectStore((s) => s.pasteProperties);
  const setDetectedSilences = useProjectStore((s) => s.setDetectedSilences);
  const removeSilenceRegions = useProjectStore((s) => s.removeSilenceRegions);
  const updateMusicTrack = useProjectStore((s) => s.updateMusicTrack);
  const addVoiceoverClip = useProjectStore((s) => s.addVoiceoverClip);
  const deleteVoiceoverClip = useProjectStore((s) => s.deleteVoiceoverClip);
  const addTitleCard = useProjectStore((s) => s.addTitleCard);
  const updateTitleCard = useProjectStore((s) => s.updateTitleCard);
  const deleteTitleCard = useProjectStore((s) => s.deleteTitleCard);
  const appendClip = useProjectStore((s) => s.appendClip);
  const addToast = useProjectStore((s) => s.addToast);

  const [isRecordingVo, setIsRecordingVo] = useState(false);
  const [isScanningSilence, setIsScanningSilence] = useState(false);
  const [selectedSilenceIds, setSelectedSilenceIds] = useState<string[]>([]);
  const [signalMetrics, setSignalMetrics] = useState<AudioSignalMetrics | null>(null);
  const voRecorderRef = useRef<VoiceoverRecorder | null>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const clipInputRef = useRef<HTMLInputElement>(null);

  if (!project) return null;

  const { audioConfig } = project;
  const selectedClip = project.clips.find((c) => c.id === selectedClipId) ?? null;
  const music = project.musicTrack ?? DEFAULT_MUSIC_TRACK;
  const voiceovers = project.voiceoverClips ?? [];
  const titleCards = project.titleCards ?? [];
  const peakStats = measureWaveformPeakDb(
    waveformPeaks,
    audioConfig.muted || project.trackSettings?.audio?.muted ? 0 : audioConfig.volume
  );

  const handleScanSilences = async () => {
    if (!project.media.hasAudio) {
      addToast('This recording has no primary audio track to analyze.', 'info');
      return;
    }
    setIsScanningSilence(true);
    try {
      const rec = await loadMediaBlob(project.media.screenBlobId);
      if (!rec) {
        addToast('Source media blob not found for audio scan.', 'error');
        return;
      }
      const decoded = await decodeAudioFromBlob(rec.blob);
      if (!decoded) {
        addToast('No decodable audio stream found in source media.', 'info');
        return;
      }
      const summary = downsampleToMono16k(decoded);
      setSignalMetrics(analyzeAudioSignalMetrics(summary.samples, summary.sampleRate));
      const paddingMs = audioConfig.silencePaddingMs ?? 120;
      const regions: SilenceRegion[] = detectSilences(
        summary,
        project.clips,
        audioConfig.silenceThresholdDb,
        audioConfig.minSilenceMs,
        paddingMs
      );
      setDetectedSilences(regions);
      setSelectedSilenceIds(regions.map((r) => r.id));
      addToast(
        regions.length > 0
          ? `Found ${regions.length} silent pause${regions.length > 1 ? 's' : ''} ready for review.`
          : 'No silent pauses matched the current floor and duration.',
        'info'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to analyze audio silences.', 'error');
    } finally {
      setIsScanningSilence(false);
    }
  };

  const handleToggleVoiceover = async () => {
    if (!isRecordingVo) {
      try {
        const rec = new VoiceoverRecorder();
        await rec.start();
        voRecorderRef.current = rec;
        setIsRecordingVo(true);
      } catch {
        addToast('Microphone permission denied for voiceover.', 'error');
      }
    } else {
      const rec = voRecorderRef.current;
      if (!rec) return;
      const saved = await rec.stopAndSave();
      voRecorderRef.current = null;
      setIsRecordingVo(false);
      addVoiceoverClip({
        blobId: saved.blobId,
        startTimeMs: Math.round(useProjectStore.getState().currentTimeMs),
        durationMs: saved.durationMs,
        volume: 1.0,
      });
      addToast('Voiceover recorded and added at playhead.', 'success');
    }
  };

  const handleUploadMusic = async (file: File) => {
    const id = `music_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await saveMediaBlob(id, file, file.type);
    updateMusicTrack({
      enabled: true,
      sourceType: 'upload',
      blobId: id,
      title: file.name,
    });
    addToast(`Loaded music "${file.name}"`, 'success');
  };

  const handleAppendVideo = async (file: File) => {
    try {
      const meta = await probeVideoMetadata(file);
      const id = `clip_extra_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await saveMediaBlob(id, file, file.type || 'video/mp4');
      appendClip({
        sourceBlobId: id,
        sourceStartMs: 0,
        sourceEndMs: meta.durationMs,
        speed: 1,
        transition: 'crossfade',
      });
      addToast(`Appended "${file.name}" to timeline.`, 'success');
    } catch {
      addToast('Could not append video clip.', 'error');
    }
  };

  return (
    <div>
      {/* Broadcast Voice Mastering */}
      <InspectorSection
        title="Speech & Mix Controls"
        noBorder
        action={
          <IconButton
            variant="ghost"
            size="sm"
            data-testid="reset-audio-effects-btn"
            aria-label="Reset audio effects"
            title="Disable audio effects & restore 100% volume"
            onClick={() => {
              updateAudioConfig(DEFAULT_AUDIO_CONFIG);
              addToast('Reset audio effects to defaults', 'info');
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
          </IconButton>
        }
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[var(--text-secondary)]">Voice Enhancement</span>
            <button
              type="button"
              data-testid="audio-bypass-preview-btn"
              aria-pressed={bypassAudioProcessing}
              onClick={() => setBypassAudioProcessing(!bypassAudioProcessing)}
              className={`px-2 py-0.5 rounded-[var(--radius-xs)] border text-[10px] font-medium cursor-pointer transition-colors ${
                bypassAudioProcessing
                  ? 'bg-[var(--status-warning)]/15 border-[var(--status-warning)]/40 text-[var(--status-warning-text)]'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Toggle live preview bypass to compare original vs enhanced voice (exports always use configured settings)"
            >
              {bypassAudioProcessing ? 'Bypassing (Original)' : 'Compare Original'}
            </button>
          </div>
          <div
            className="grid grid-cols-4 gap-1"
            role="group"
            aria-label="Voice enhancement intensity"
          >
            {(
              [
                ['off', 'Off'],
                ['light', 'Light'],
                ['standard', 'Standard'],
                ['strong', 'Strong'],
              ] as [VoiceEnhanceIntensity, string][]
            ).map(([level, label]) => {
              const active = resolveVoiceEnhanceIntensity(audioConfig) === level;
              return (
                <button
                  key={level}
                  type="button"
                  data-testid={`voice-enhance-${level}`}
                  aria-pressed={active}
                  onClick={() =>
                    updateAudioConfig({
                      voiceEnhanceIntensity: level,
                      voiceEnhance: level !== 'off',
                    })
                  }
                  className={`h-7 rounded-[var(--radius-xs)] border text-[11px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[var(--text-muted)] leading-snug">
            Shapes midrange vocal EQ, soft de-ess, and dynamic leveling locally in Web Audio.
          </p>
        </div>
        <ToggleField
          label="Mute Main Audio"
          description="Silences clip audio and voiceovers in preview and export"
          checked={audioConfig.muted}
          onChange={(v) => updateAudioConfig({ muted: v })}
        />
        <SliderField
          label="Master Volume"
          value={Math.round(audioConfig.volume * 100)}
          min={0}
          max={150}
          unit="%"
          onChange={(v) => updateAudioConfig({ volume: v / 100 })}
        />
        {selectedClip && !selectedClip.isFreeze && (
          <SliderField
            label="Selected Clip Volume"
            value={Math.round((selectedClip.volume ?? 1) * 100)}
            min={0}
            max={150}
            unit="%"
            onChange={(v) => setClipVolume(selectedClip.id, v / 100)}
          />
        )}
        <div
          data-testid="audio-peak-readout"
          className={`px-2.5 py-1.5 rounded-[var(--radius-xs)] border text-[11px] flex items-center justify-between gap-2 ${
            peakStats.isClipping
              ? 'bg-[var(--status-danger)]/10 border-[var(--status-danger)]/35 text-[var(--status-danger-text)]'
              : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
          }`}
          title="Estimated from decoded source peaks × configured gain; final encoded bitstream may vary slightly."
        >
          <span>Estimated Peak Output</span>
          <span className="font-mono tabular-nums font-medium">
            {!project.media.hasAudio
              ? 'No source audio'
              : waveformPeaks.length === 0
              ? 'Analyzing...'
              : peakStats.peakLinear <= 0.0001
              ? 'Muted / -∞ dBFS'
              : `${peakStats.peakDb > 0 ? '+' : ''}${peakStats.peakDb.toFixed(1)} dBFS${
                  peakStats.isClipping ? ' (Clipping risk)' : ''
                }`}
          </span>
        </div>
        {signalMetrics && (
          <div
            data-testid="audio-signal-metrics"
            className="px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[10px] font-mono tabular-nums text-[var(--text-muted)] flex flex-wrap items-center justify-between gap-2"
          >
            <span>Noise floor {signalMetrics.noiseFloorDb.toFixed(0)} dBFS</span>
            <span>RMS {signalMetrics.rmsDb.toFixed(1)} dBFS</span>
            {(signalMetrics.hum60Ratio > 0.25 || signalMetrics.hum50Ratio > 0.25) && (
              <span className="text-[var(--status-warning-text)]">
                {signalMetrics.hum60Ratio >= signalMetrics.hum50Ratio ? '60 Hz hum detected' : '50 Hz hum detected'}
              </span>
            )}
          </div>
        )}
        <p className="text-[11px] text-[var(--text-muted)] leading-snug">
          Track Mute silences speech &amp; voiceovers; Track Solo (S) isolates speech by silencing music &amp; click SFX.
        </p>
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <Button
            variant="subtle"
            size="sm"
            onClick={() => copyProperties('audio')}
          >
            Copy Audio
          </Button>
          {copiedProperties?.audio && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => pasteProperties(['audio'])}
            >
              Paste Audio
            </Button>
          )}
        </div>
        <InspectorSection title="Fades & Advanced Mastering" collapsible defaultOpen={false}>
          <SliderField
            label="Fade In"
            value={audioConfig.fadeInMs ?? 0}
            min={0}
            max={3000}
            step={100}
            unit="ms"
            onChange={(v) => updateAudioConfig({ fadeInMs: v })}
          />
          <SliderField
            label="Fade Out"
            value={audioConfig.fadeOutMs ?? 0}
            min={0}
            max={3000}
            step={100}
            unit="ms"
            onChange={(v) => updateAudioConfig({ fadeOutMs: v })}
          />
          <ToggleField
            label="Background Rumble & Hum Trim"
            description="85 Hz high-pass filter + upper-mid EQ rolloff"
            checked={audioConfig.noiseReduction}
            onChange={(v) => updateAudioConfig({ noiseReduction: v })}
          />
          <ToggleField
            label="Automatic Gain Leveling"
            description="Dynamic compressor makeup leveling (not measured LUFS)"
            checked={audioConfig.autoLevel}
            onChange={(v) => updateAudioConfig({ autoLevel: v })}
          />
          <Select
            label="Electrical Hum Filter"
            aria-label="Electrical hum notch filter"
            value={String(audioConfig.humFilterHz ?? 0)}
            onChange={(e) =>
              updateAudioConfig({ humFilterHz: Number(e.target.value) as 0 | 50 | 60 })
            }
          >
            <option value="0">Off</option>
            <option value="60">60 Hz Notch (Americas)</option>
            <option value="50">50 Hz Notch (EU / Asia / UK)</option>
          </Select>
        </InspectorSection>
      </InspectorSection>

      {/* Silence Detection & Review */}
      <InspectorSection title="Pause & Silence Cleanup">
        <div className="grid grid-cols-3 gap-1" role="group" aria-label="Silence detection sensitivity">
          {[
            { label: 'Gentle', db: -48, ms: 950 },
            { label: 'Balanced', db: -40, ms: 650 },
            { label: 'Tight', db: -34, ms: 450 },
          ].map((preset) => {
            const active =
              audioConfig.silenceThresholdDb === preset.db &&
              audioConfig.minSilenceMs === preset.ms;
            return (
              <button
                key={preset.label}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  updateAudioConfig({ silenceThresholdDb: preset.db, minSilenceMs: preset.ms })
                }
                className={`h-7 rounded-[var(--radius-xs)] border text-[11px] font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          loading={isScanningSilence}
          disabled={!project.media.hasAudio}
          data-testid="detect-silences-btn"
          iconLeft={
            isScanningSilence ? (
              <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />
            )
          }
          onClick={() => void handleScanSilences()}
        >
          {!project.media.hasAudio
            ? 'No Audio Track'
            : isScanningSilence
            ? 'Scanning Audio...'
            : 'Find Pauses'}
        </Button>

        {detectedSilences.length > 0 && (
          <div className="space-y-2 pt-1" data-testid="silence-review-list">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
              <span>
                Save ~
                {(
                  detectedSilences
                    .filter((g) => selectedSilenceIds.includes(g.id))
                    .reduce((acc, g) => acc + Math.max(0, g.endTimeMs - g.startTimeMs), 0) / 1000
                ).toFixed(1)}
                s
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedSilenceIds(detectedSilences.map((g) => g.id))}
                  className="text-[var(--text-accent)] hover:underline cursor-pointer"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSilenceIds([])}
                  className="text-[var(--text-muted)] hover:underline cursor-pointer"
                >
                  None
                </button>
              </div>
            </div>
            <div className="space-y-1 max-h-36 overflow-y-auto">
              {detectedSilences.map((gap, idx) => {
                const checked = selectedSilenceIds.includes(gap.id);
                const durSec = ((gap.endTimeMs - gap.startTimeMs) / 1000).toFixed(1);
                return (
                  <div
                    key={gap.id}
                    data-testid={`silence-gap-row-${idx}`}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`Select pause ${idx + 1}`}
                      onChange={(e) => {
                        setSelectedSilenceIds((prev) =>
                          e.target.checked
                            ? [...prev, gap.id]
                            : prev.filter((id) => id !== gap.id)
                        );
                      }}
                      className="accent-[var(--action-primary)] w-3.5 h-3.5 cursor-pointer shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        useProjectStore.getState().setCurrentTimeMs(gap.startTimeMs)
                      }
                      title="Jump playhead to pause"
                      className="flex-1 text-left font-mono tabular-nums text-[var(--text-primary)] hover:text-[var(--text-accent)] truncate cursor-pointer"
                    >
                      {(gap.startTimeMs / 1000).toFixed(1)}s · {durSec}s quiet
                    </button>
                  </div>
                );
              })}
            </div>
            <Button
              variant="primary"
              size="sm"
              className="w-full"
              data-testid="cut-selected-silences-btn"
              disabled={selectedSilenceIds.length === 0}
              iconLeft={<Scissors className="w-3.5 h-3.5" strokeWidth={1.75} />}
              onClick={() => {
                const chosen = detectedSilences.filter((g) => selectedSilenceIds.includes(g.id));
                if (chosen.length > 0) {
                  removeSilenceRegions(chosen);
                  setSelectedSilenceIds([]);
                  addToast(`Cut ${chosen.length} silent pause${chosen.length > 1 ? 's' : ''} (Ctrl+Z to undo).`, 'success');
                }
              }}
            >
              Cut Selected ({selectedSilenceIds.length})
            </Button>
          </div>
        )}
      </InspectorSection>

      {/* Voiceover Recording */}
      <InspectorSection title="Voiceover Track">
        <Button
          variant={isRecordingVo ? 'danger' : 'secondary'}
          size="sm"
          className="w-full"
          iconLeft={
            isRecordingVo ? (
              <Square className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Mic className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />
            )
          }
          onClick={() => void handleToggleVoiceover()}
        >
          {isRecordingVo ? 'Stop & Insert Voiceover' : 'Record Voiceover at Playhead'}
        </Button>

        {voiceovers.length > 0 && (
          <div className="space-y-1.5 pt-1 max-h-28 overflow-y-auto">
            {voiceovers.map((vo, idx) => (
              <div
                key={vo.id}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
              >
                <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)] font-mono tabular-nums">
                  <AudioLines className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />
                  <span>
                    VO #{idx + 1} · {(vo.startTimeMs / 1000).toFixed(1)}s
                  </span>
                </span>
                <IconButton
                  variant="ghost"
                  size="sm"
                  aria-label="Delete voiceover"
                  title="Delete voiceover"
                  onClick={() => deleteVoiceoverClip(vo.id)}
                  className="hover:text-[var(--status-error-text)]"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </InspectorSection>

      {/* Background Music & Auto-Duck */}
      <InspectorSection title="Background Music">
        <ToggleField
          label="Enable Music Track"
          checked={music.enabled}
          onChange={(v) => updateMusicTrack({ enabled: v })}
        />

        {music.enabled && (
          <div className="space-y-3 pt-1">
            <Select
              label="Track Source"
              aria-label="Background music track preset"
              value={music.sourceType === 'upload' ? 'upload' : music.synthPreset}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'upload') {
                  musicInputRef.current?.click();
                } else {
                  updateMusicTrack({
                    sourceType: 'synth',
                    synthPreset: val as SynthMusicPreset,
                    title: val,
                  });
                }
              }}
            >
              <option value="lofi-chill">Synth Bed: Lo-Fi Chill</option>
              <option value="tech-pulse">Synth Bed: Tech Pulse</option>
              <option value="ambient-pad">Synth Bed: Ambient Pad</option>
              {music.blobId && <option value="upload">Uploaded: {music.title}</option>}
            </Select>

            <Button
              variant="subtle"
              size="sm"
              className="w-full"
              iconLeft={<Music className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />}
              onClick={() => musicInputRef.current?.click()}
            >
              Upload MP3 / WAV
            </Button>

            <input
              ref={musicInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadMusic(f);
                e.target.value = '';
              }}
            />

            <SliderField
              label="Music Volume"
              value={Math.round(music.volume * 100)}
              min={5}
              max={100}
              unit="%"
              onChange={(v) => updateMusicTrack({ volume: v / 100 })}
            />
            <ToggleField
              label="Auto-Duck Speech (-14dB)"
              checked={music.autoDuck}
              onChange={(v) => updateMusicTrack({ autoDuck: v })}
            />
          </div>
        )}
      </InspectorSection>

      {/* Multi-Clip Stitching & Title Cards */}
      <InspectorSection title="Scenes & Title Cards">
        <Button
          variant="subtle"
          size="sm"
          className="w-full"
          iconLeft={<Upload className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />}
          onClick={() => clipInputRef.current?.click()}
        >
          Append Video Clip
        </Button>

        <input
          ref={clipInputRef}
          type="file"
          accept="video/mp4,video/webm,video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleAppendVideo(f);
            e.target.value = '';
          }}
        />

        <div className="grid grid-cols-3 gap-1.5">
          {(['intro', 'chapter', 'outro'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                const nowMs = useProjectStore.getState().currentTimeMs;
                addTitleCard({
                  kind,
                  startTimeMs: Math.round(nowMs),
                  endTimeMs: Math.round(nowMs + 2200),
                  headline:
                    kind === 'intro'
                      ? project.title
                      : kind === 'outro'
                      ? 'Try It Free Today'
                      : 'Next Chapter',
                  subheadline:
                    kind === 'outro' ? 'Built with Framely' : 'Product Walkthrough',
                  accentColor: '#596FC9',
                });
              }}
              className="h-7 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] font-medium capitalize text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1 cursor-pointer transition-colors"
            >
              <Type className="w-3 h-3 text-[var(--text-accent)]" strokeWidth={1.75} />
              <span>{kind}</span>
            </button>
          ))}
        </div>

        {titleCards.map((card) => (
          <div
            key={card.id}
            className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 capitalize text-[var(--text-accent)] font-medium font-mono tabular-nums">
                <Film className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>
                  {card.kind} ({(card.startTimeMs / 1000).toFixed(1)}s)
                </span>
              </span>
              <IconButton
                variant="ghost"
                size="sm"
                aria-label="Delete title card"
                title="Delete title card"
                onClick={() => deleteTitleCard(card.id)}
                className="hover:text-[var(--status-error-text)]"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              </IconButton>
            </div>
            <TextInput
              value={card.headline}
              onChange={(e) => updateTitleCard(card.id, { headline: e.target.value })}
              aria-label="Title card headline"
            />
            <TextInput
              value={card.subheadline}
              onChange={(e) => updateTitleCard(card.id, { subheadline: e.target.value })}
              aria-label="Title card subheadline"
            />
          </div>
        ))}
      </InspectorSection>

      <AdvancedSection title="Advanced Silence Thresholds">
        <SliderField
          label="Silence Floor"
          value={audioConfig.silenceThresholdDb}
          min={-60}
          max={-20}
          unit=" dB"
          onChange={(v) => updateAudioConfig({ silenceThresholdDb: v })}
        />
        <SliderField
          label="Minimum Silence"
          value={audioConfig.minSilenceMs}
          min={400}
          max={2500}
          step={100}
          unit="ms"
          onChange={(v) => updateAudioConfig({ minSilenceMs: v })}
        />
        <SliderField
          label="Breath Padding"
          value={audioConfig.silencePaddingMs ?? 120}
          min={50}
          max={250}
          step={10}
          unit="ms"
          onChange={(v) => updateAudioConfig({ silencePaddingMs: v })}
        />
      </AdvancedSection>
    </div>
  );
}
