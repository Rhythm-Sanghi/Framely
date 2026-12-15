import { useRef, useState } from 'react';
import {
  AudioLines,
  Film,
  Mic,
  Music,
  RotateCcw,
  Square,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { saveMediaBlob } from '../../../db/database';
import { VoiceoverRecorder } from '../../../engine/capture/voiceoverRecorder';
import { probeVideoMetadata } from '../../../engine/capture/webmDurationFix';
import { useProjectStore } from '../../../store/useProjectStore';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_MUSIC_TRACK,
  type SynthMusicPreset,
} from '../../../types/project';
import { Button, IconButton, InspectorSection, Select, TextInput } from '../../ui';
import {
  AdvancedSection,
  SliderField,
  ToggleField,
} from '../InspectorControls';

export function AudioTab() {
  const project = useProjectStore((s) => s.project);

  const updateAudioConfig = useProjectStore((s) => s.updateAudioConfig);
  const updateMusicTrack = useProjectStore((s) => s.updateMusicTrack);
  const addVoiceoverClip = useProjectStore((s) => s.addVoiceoverClip);
  const deleteVoiceoverClip = useProjectStore((s) => s.deleteVoiceoverClip);
  const addTitleCard = useProjectStore((s) => s.addTitleCard);
  const updateTitleCard = useProjectStore((s) => s.updateTitleCard);
  const deleteTitleCard = useProjectStore((s) => s.deleteTitleCard);
  const appendClip = useProjectStore((s) => s.appendClip);
  const addToast = useProjectStore((s) => s.addToast);

  const [isRecordingVo, setIsRecordingVo] = useState(false);
  const voRecorderRef = useRef<VoiceoverRecorder | null>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const clipInputRef = useRef<HTMLInputElement>(null);

  if (!project) return null;

  const { audioConfig } = project;
  const music = project.musicTrack ?? DEFAULT_MUSIC_TRACK;
  const voiceovers = project.voiceoverClips ?? [];
  const titleCards = project.titleCards ?? [];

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
        title="Broadcast Voice Mastering"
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
        <ToggleField
          label="Broadcast Voice EQ + Comp"
          checked={audioConfig.voiceEnhance}
          onChange={(v) => updateAudioConfig({ voiceEnhance: v })}
        />
        <ToggleField
          label="85Hz HPF + Noise Reduction"
          checked={audioConfig.noiseReduction}
          onChange={(v) => updateAudioConfig({ noiseReduction: v })}
        />
        <ToggleField
          label="Auto-Level (-14 LUFS)"
          checked={audioConfig.autoLevel}
          onChange={(v) => updateAudioConfig({ autoLevel: v })}
        />
        <ToggleField
          label="Mute Main Audio"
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
      </AdvancedSection>
    </div>
  );
}
