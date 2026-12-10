import { useRef, useState } from 'react';
import {
  Mic,
  Square,
  Music,
  Upload,
  Sparkles,
  Trash2,
  Type,
  Film,
} from 'lucide-react';
import { saveMediaBlob } from '../../../db/database';
import { VoiceoverRecorder } from '../../../engine/capture/voiceoverRecorder';
import { probeVideoMetadata } from '../../../engine/capture/webmDurationFix';
import { useProjectStore } from '../../../store/useProjectStore';
import {
  DEFAULT_MUSIC_TRACK,
  type SynthMusicPreset,
} from '../../../types/project';
import { AdvancedSection, SliderField, ToggleField } from '../InspectorControls';

export function AudioTab() {
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);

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
        startTimeMs: Math.round(currentTimeMs),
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
    <div className="space-y-4">
      {/* Studio Voice Enhance */}
      <div className="p-3 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-2.5">
        <div className="flex items-center gap-1.5 font-medium text-zinc-200">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
          <span>Studio Voice Enhance</span>
        </div>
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
      </div>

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

      {/* Voiceover Recording */}
      <div className="pt-2 border-t border-zinc-800 space-y-2.5">
        <button
          onClick={() => void handleToggleVoiceover()}
          className={`w-full py-2 rounded-xl font-medium flex items-center justify-center gap-2 cursor-pointer transition-colors ${
            isRecordingVo
              ? 'bg-rose-600 hover:bg-rose-500 text-white animate-pulse'
              : 'bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-200'
          }`}
        >
          {isRecordingVo ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
          {isRecordingVo ? 'Stop & Insert Voiceover' : 'Record Voiceover at Playhead'}
        </button>

        {voiceovers.length > 0 && (
          <div className="space-y-1">
            {voiceovers.map((vo, idx) => (
              <div
                key={vo.id}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800"
              >
                <span className="text-zinc-300">
                  VO #{idx + 1} @ {(vo.startTimeMs / 1000).toFixed(1)}s
                </span>
                <button
                  onClick={() => deleteVoiceoverClip(vo.id)}
                  className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Background Music & Auto-Duck */}
      <div className="pt-2 border-t border-zinc-800 space-y-2.5">
        <div className="flex items-center gap-1.5 font-medium text-zinc-200">
          <Music className="w-3.5 h-3.5 text-indigo-400" />
          <span>Background Music</span>
        </div>

        <ToggleField
          label="Enable Music Track"
          checked={music.enabled}
          onChange={(v) => updateMusicTrack({ enabled: v })}
        />

        {music.enabled && (
          <>
            <select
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
              className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200"
            >
              <option value="lofi-chill">Synth Bed: Lo-Fi Chill</option>
              <option value="tech-pulse">Synth Bed: Tech Pulse</option>
              <option value="ambient-pad">Synth Bed: Ambient Pad</option>
              {music.blobId && <option value="upload">Uploaded: {music.title}</option>}
            </select>

            <button
              onClick={() => musicInputRef.current?.click()}
              className="w-full py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              Upload MP3 / WAV
            </button>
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
          </>
        )}
      </div>

      {/* Multi-Clip Stitching & Title Cards */}
      <div className="pt-2 border-t border-zinc-800 space-y-2.5">
        <div className="flex items-center gap-1.5 font-medium text-zinc-200">
          <Film className="w-3.5 h-3.5 text-indigo-400" />
          <span>Scenes &amp; Title Cards</span>
        </div>

        <button
          onClick={() => clipInputRef.current?.click()}
          className="w-full py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Upload className="w-3 h-3" />
          Append Video Clip
        </button>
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
              onClick={() =>
                addTitleCard({
                  kind,
                  startTimeMs: Math.round(currentTimeMs),
                  endTimeMs: Math.round(currentTimeMs + 2200),
                  headline:
                    kind === 'intro'
                      ? project.title
                      : kind === 'outro'
                      ? 'Try It Free Today'
                      : 'Next Chapter',
                  subheadline:
                    kind === 'outro' ? 'Built with Framely' : 'Product Walkthrough',
                  accentColor: '#6366f1',
                })
              }
              className="py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] capitalize text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
            >
              <Type className="w-3 h-3 text-indigo-400" />
              {kind}
            </button>
          ))}
        </div>

        {titleCards.map((card) => (
          <div
            key={card.id}
            className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="capitalize text-indigo-300 font-medium">
                {card.kind} ({(card.startTimeMs / 1000).toFixed(1)}s)
              </span>
              <button
                onClick={() => deleteTitleCard(card.id)}
                className="text-zinc-500 hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              value={card.headline}
              onChange={(e) => updateTitleCard(card.id, { headline: e.target.value })}
              className="w-full px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
            />
            <input
              type="text"
              value={card.subheadline}
              onChange={(e) => updateTitleCard(card.id, { subheadline: e.target.value })}
              className="w-full px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-300"
            />
          </div>
        ))}
      </div>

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
