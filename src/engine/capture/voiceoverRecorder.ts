import { saveMediaBlob } from '../../db/database';
import { pickSupportedMimeType } from '../capture/captureEngine';

export class VoiceoverRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startMs = 0;
  private mimeType = 'audio/webm';

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    const audioCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    this.mimeType =
      audioCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ??
      pickSupportedMimeType(true);

    this.chunks = [];
    this.recorder = new MediaRecorder(this.stream, { mimeType: this.mimeType });
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.startMs = performance.now();
    this.recorder.start(250);
  }

  getElapsedMs(): number {
    return this.startMs > 0 ? performance.now() - this.startMs : 0;
  }

  async stopAndSave(): Promise<{ blobId: string; durationMs: number }> {
    const durationMs = Math.max(300, Math.round(this.getElapsedMs()));
    if (this.recorder && this.recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        this.recorder!.onstop = () => resolve();
        this.recorder!.stop();
      });
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;

    const blob = new Blob(this.chunks, { type: this.mimeType });
    const blobId = `vo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await saveMediaBlob(blobId, blob, this.mimeType);
    return { blobId, durationMs };
  }
}
