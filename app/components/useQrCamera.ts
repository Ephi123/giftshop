"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Reads QR codes with the phone's camera, or from a photo: the browser's own detector when it has one,
// jsQR otherwise. Used by the gift scanner and by Admin's parcel scanner.

type Detector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

async function decodeWithJsQr(source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement, thorough: boolean) {
  const { default: jsQR } = await import("jsqr");
  const scale = Math.min(1, (thorough ? 1280 : 720) / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(image.data, image.width, image.height, { inversionAttempts: thorough ? "attemptBoth" : "dontInvert" })?.data || null;
}

/**
 * onValue gets each QR the camera sees and returns true when it was the one wanted: the camera then
 * stops. A QR it refuses is not passed again until another one is seen.
 */
export function useQrCamera(onValue: (text: string) => boolean) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const doneRef = useRef(false);
  const onValueRef = useRef(onValue);
  onValueRef.current = onValue;
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [supported, setSupported] = useState(true);

  const stop = useCallback(() => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }, []);

  useEffect(() => {
    setSupported(Boolean(navigator.mediaDevices?.getUserMedia));
    return () => stop();
  }, [stop]);

  /** Starts the camera; false when it can't be used (no permission, no camera). */
  const start = useCallback(async (): Promise<boolean> => {
    setStarting(true);
    doneRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      setScanning(true);
      const video = videoRef.current;
      if (!video) throw new Error("no video");
      video.srcObject = stream;
      await video.play().catch(() => undefined);

      const NativeDetector = (window as unknown as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;
      let detector: Detector | null = null;
      if (NativeDetector) {
        try {
          detector = new NativeDetector({ formats: ["qr_code"] });
        } catch {
          detector = null;
        }
      }
      let lastRun = 0;
      let lastBadValue = "";
      const tick = async (time: number) => {
        if (doneRef.current || !streamRef.current) return;
        frameRef.current = requestAnimationFrame((next) => void tick(next));
        if (busyRef.current || time - lastRun < 160 || video.readyState < 2 || !canvasRef.current) return;
        busyRef.current = true;
        lastRun = time;
        try {
          let value: string | null = null;
          if (detector) {
            const codes = await detector.detect(video).catch(() => []);
            value = codes[0]?.rawValue || null;
          } else {
            value = await decodeWithJsQr(video, video.videoWidth, video.videoHeight, canvasRef.current, false);
          }
          if (value && value !== lastBadValue) {
            if (onValueRef.current(value)) {
              doneRef.current = true;
              if (navigator.vibrate) navigator.vibrate(80);
              stop();
            } else {
              lastBadValue = value;
            }
          }
        } finally {
          busyRef.current = false;
        }
      };
      frameRef.current = requestAnimationFrame((time) => void tick(time));
      return true;
    } catch {
      stop();
      return false;
    } finally {
      setStarting(false);
    }
  }, [stop]);

  /** The QR in a photo, or null when none could be found. Throws when the photo can't be read. */
  const readPhoto = useCallback(async (file: File): Promise<string | null> => {
    if (!canvasRef.current) return null;
    const bitmap = await createImageBitmap(file);
    try {
      return await decodeWithJsQr(bitmap, bitmap.width, bitmap.height, canvasRef.current, true);
    } finally {
      bitmap.close();
    }
  }, []);

  return { videoRef, canvasRef, scanning, starting, supported, start, stop, readPhoto };
}
