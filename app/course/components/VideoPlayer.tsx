"use client";

import { useEffect, useRef, useState } from "react";
import type Hls from "hls.js";
import type Plyr from "plyr";
import "plyr/dist/plyr.css";
import type { Subtitle } from "../types";

interface Props {
  src: string;
  poster?: string;
  subtitles?: Subtitle[];
}

export default function VideoPlayer({ src, poster, subtitles = [] }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failedSrc, setFailedSrc] = useState<string>();

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let player: Plyr | undefined;
    let hls: Hls | undefined;
    const onError = () => setFailedSrc(src);
    video.addEventListener("error", onError);

    // the player code is only downloaded on lessons that have a video
    (async () => {
      const { default: PlyrPlayer } = await import("plyr");
      if (cancelled) return;

      const isHlsSource = src.endsWith(".m3u8");
      if (isHlsSource && !video.canPlayType("application/vnd.apple.mpegurl")) {
        const { default: HlsPlayer } = await import("hls.js");
        if (cancelled) return;
        if (!HlsPlayer.isSupported()) return onError();
        hls = new HlsPlayer();
        hls.on(HlsPlayer.Events.ERROR, (_event, data) => {
          if (data.fatal) onError();
        });
        hls.loadSource(src);
        hls.attachMedia(video);
      } else {
        video.src = src;
      }

      player = new PlyrPlayer(video, {
        captions: { active: true, update: true, language: "auto" },
        quality: {
          default: 576,
          options: [4320, 2880, 2160, 1440, 1080, 720, 576, 480, 360, 240],
        },
      });
    })().catch(onError);

    return () => {
      cancelled = true;
      video.removeEventListener("error", onError);
      player?.destroy();
      hls?.destroy();
    };
  }, [src]);

  // Plyr moves the <video> element, so React must never remove it on its own:
  // the outer <div> stays, and is only hidden when the video fails.
  const failed = failedSrc === src;
  return (
    <>
      {failed && (
        <p className="crs-empty">The video for this lesson isn&apos;t available. You can follow the text below.</p>
      )}
      <div key={src} hidden={failed}>
        <video
          ref={videoRef}
          poster={poster || undefined}
          playsInline
          controls
          crossOrigin="anonymous"
          style={{
            width: "100%",
            aspectRatio: "16/9",
            backgroundColor: "black",
          }}
        >
          {subtitles.map((track) => (
            <track
              key={track.language}
              src={track.src}
              kind="subtitles"
              srcLang={track.language}
              label={track.label}
              default={track.default}
            />
          ))}
        </video>
      </div>
    </>
  );
}
