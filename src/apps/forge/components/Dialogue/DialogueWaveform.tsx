import React, { useEffect, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import { Pause, Play } from "lucide-react";
import { AudioLoader } from "@/audio/AudioLoader";
import type { ILIPKeyFrame } from "@/interface/resource/ILIPKeyFrame";
import { Button } from "@/apps/forge/ui/button";

export function DialogueWaveform({ audio, frames, selected, lipDuration, onSelect, onTime, onDuration }: {
  audio?: Uint8Array;
  frames: ILIPKeyFrame[];
  selected?: string;
  lipDuration: number;
  onSelect: (frame: ILIPKeyFrame) => void;
  onTime: (time: number) => void;
  onDuration: (duration: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<WaveSurfer | undefined>(undefined);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const total = duration || lipDuration;

  useEffect(() => {
    setDuration(0);
    setPlaying(false);
    setError("");
    setTime(0);
    onTime(0);
    onDuration(0);
    if (!audio || !container.current) return;
    let disposed = false;
    const waveform = WaveSurfer.create({
      container: container.current,
      height: 80,
      dragToSeek: true,
      normalize: true,
      waveColor: "#64748b",
      progressColor: "#38bdf8",
      cursorColor: "#f8fafc",
    });
    player.current = waveform;
    waveform.on("ready", seconds => { setDuration(seconds); onDuration(seconds); });
    waveform.on("timeupdate", seconds => { setTime(seconds); onTime(seconds); });
    waveform.on("play", () => setPlaying(true));
    waveform.on("pause", () => setPlaying(false));
    waveform.on("finish", () => setPlaying(false));
    void waveform.loadBlob(new Blob([AudioLoader.toArrayBuffer(audio)])).catch(reason => {
      if (!disposed) setError(String(reason));
    });
    return () => {
      disposed = true;
      player.current = undefined;
      waveform.destroy();
    };
  }, [audio, onTime, onDuration]);

  function seek(seconds: number) {
    const position = Math.min(total, Math.max(0, seconds));
    if (duration) player.current?.setTime(position);
    else { setTime(position); onTime(position); }
  }

  return <div className="grid min-w-0 gap-1">
    <div className="relative min-h-20 overflow-hidden rounded border border-border bg-muted/30">
      <div ref={container} aria-label="Voice waveform" />
      {!duration && <div className="absolute inset-0" onPointerDown={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        seek((event.clientX - bounds.left) / bounds.width * total);
      }} />}
      <div className="pointer-events-none absolute inset-0">
        {frames.map(frame => <button key={frame.uuid} type="button"
          aria-label={`Keyframe at ${frame.time.toFixed(3)} seconds`} aria-pressed={selected === frame.uuid}
          title={`${frame.time.toFixed(3)} s`}
          className="pointer-events-auto absolute inset-y-0 z-10 w-2 -translate-x-1/2 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
          style={{ left: `${total ? Math.min(100, frame.time / total * 100) : 0}%` }}
          onClick={() => { seek(frame.time); onSelect(frame); }}>
          <span className={`mx-auto block h-full w-0.5 ${selected === frame.uuid ? "bg-sky-400" : "bg-amber-400"}`} />
        </button>)}
      </div>
    </div>
    <div className="flex items-center gap-2">
      <Button type="button" size="icon" variant="outline" disabled={!duration}
        aria-label={playing ? "Pause voice-over" : "Play voice-over"}
        onClick={() => { void player.current?.playPause().catch(reason => setError(String(reason))); }}>
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </Button>
      <input className="min-w-0 flex-1" type="range" aria-label="Lip sync time" min={0} max={total} step={0.001}
        value={Math.min(time, total)} disabled={!total} onChange={event => seek(event.currentTarget.valueAsNumber)} />
      <span className="tabular-nums">{time.toFixed(2)} / {total.toFixed(2)} s</span>
    </div>
    {error && <p role="status" className="text-destructive">{error}</p>}
  </div>;
}
