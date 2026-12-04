"use client";

import { useEffect, useRef, useState } from "react";

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = { new (opts: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "code_93", "itf", "codabar", "qr_code"];

/**
 * Camera barcode scanning: the browser's BarcodeDetector where available (Android Chrome),
 * otherwise the zxing library (loaded only when the camera is opened, e.g. on iPhone Safari).
 */
export function CameraScanButton({ onCode }: { onCode: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    // Camera support is only known in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(!!navigator.mediaDevices?.getUserMedia);
  }, []);
  if (!supported) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Scan barcode with camera" title="Scan with camera" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-line bg-white text-navy-900 hover:bg-navy-100">
        <svg aria-hidden viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
          <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M7 8v8M10 8v8M13 8v8M16 8v8" />
        </svg>
      </button>
      {open && (
        <ScannerDialog
          onClose={() => setOpen(false)}
          onCode={(c) => {
            setOpen(false);
            onCode(c);
          }}
        />
      )}
    </>
  );
}

function ScannerDialog({ onCode, onClose }: { onCode: (c: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let zxingControls: { stop: () => void } | null = null;
    const done = (code: string) => {
      if (stopped) return;
      stopped = true;
      navigator.vibrate?.(80);
      onCode(code.trim());
    };
    (async () => {
      try {
        const Native = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
        const formats = Native ? ((await Native.getSupportedFormats?.()) ?? FORMATS).filter((f) => FORMATS.includes(f)) : [];
        if (Native && formats.length) {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
          if (!video.current) return;
          video.current.srcObject = stream;
          await video.current.play();
          const detector = new Native({ formats });
          const tick = async () => {
            if (stopped || !video.current) return;
            try {
              const found = await detector.detect(video.current);
              if (found[0]?.rawValue) return done(found[0].rawValue);
            } catch {
              /* frame not ready */
            }
            setTimeout(tick, 200);
          };
          void tick();
        } else {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          const reader = new BrowserMultiFormatReader();
          if (!video.current) return;
          zxingControls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" } } }, video.current, (result) => {
            if (result) done(result.getText());
          });
        }
      } catch (e) {
        const name = (e as { name?: string })?.name;
        setError(name === "NotAllowedError" ? "Camera permission was refused. Allow the camera for this site in the browser settings." : "The camera could not be started on this device.");
      }
    })();
    return () => {
      stopped = true;
      zxingControls?.stop();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Scan barcode" className="w-full max-w-md overflow-hidden rounded-2xl bg-white">
        <div className="relative aspect-[4/3] bg-black">
          <video ref={video} className="h-full w-full object-cover" muted playsInline />
          <div aria-hidden className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-gold/90" />
        </div>
        <div className="flex items-center justify-between gap-3 p-4">
          <p className="text-sm text-muted">{error || "Point the camera at the barcode."}</p>
          <button type="button" onClick={onClose} className="h-10 shrink-0 rounded-lg bg-navy-900 px-4 font-semibold text-white">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
