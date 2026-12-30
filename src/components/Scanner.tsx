import React, { useState, useRef, useEffect } from 'react';
import { fileToCompactJpeg, toCompactJpeg } from '../services/photo';
import { Camera, X, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { useBackLayer } from '../useBackLayer';

/** Every failure used to say "check permissions", which was often wrong. */
const explainCameraError = (err: unknown): string => {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'This browser is not allowed to use the camera here.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'Another app may be using the camera.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No suitable camera was found.';
  return 'The camera could not be started in this browser.';
};

interface ScannerProps {
  onResult: (image: string) => void;
  onCancel: () => void;
}

export const Scanner: React.FC<ScannerProps> = ({ onResult, onCancel }) => {
  useBackLayer(onCancel);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [attempt, setAttempt] = useState(0); // bumped by "Try Again"
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        // Closed while the permission prompt was open: release the camera now,
        // since cleanup already ran without a stream to stop.
        if (cancelled) stream.getTracks().forEach((track) => track.stop());
        else if (videoRef.current) videoRef.current.srcObject = stream;
      } catch (err) {
        console.error('Camera error', err);
        if (!cancelled) setCameraError(explainCameraError(err));
      }
    })();

    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [attempt]);

  const retryCamera = () => {
    setCameraError(null);
    setAttempt((n) => n + 1);
  };

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      onResult(toCompactJpeg(video, video.videoWidth, video.videoHeight));
    } catch {
      setPhotoError('The camera is not ready yet. Try again in a moment.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // lets the same file be chosen again
    if (!file) return;
    setPhotoError('');
    try {
      onResult(await fileToCompactJpeg(file));
    } catch (err) {
      console.error('Photo could not be read', err);
      setPhotoError('That photo could not be read. Try a JPEG or PNG.');
    }
  };

  return (
    <div className="fixed inset-0 bg-black z-50 flex flex-col">
      {/* Header */}
      <div className="p-4 flex justify-between items-center bg-black/50 absolute top-0 w-full z-20 backdrop-blur-sm">
        <h2 className="text-white font-semibold flex items-center gap-2">
          <Camera className="w-5 h-5 text-accent" />
          Take Photo
        </h2>
        <button type="button" aria-label="Close camera" onClick={onCancel} className="text-white/80 hover:text-white p-2 rounded-full hover:bg-white/10 transition-colors">
          <X className="w-6 h-6" />
        </button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center relative bg-neutral-900 overflow-hidden">

        {/* Live Camera Feed */}
        {!cameraError ? (
          <video 
            ref={videoRef}
            autoPlay 
            playsInline 
            muted
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="text-center p-8 z-10 max-w-sm">
            <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
              <Camera className="w-8 h-8 text-red-500" />
            </div>
            <p className="text-white font-medium mb-2">Camera Unavailable</p>
            <p className="text-slate-400 text-sm mb-6">{cameraError} You can still take the photo with your phone's own camera.</p>
            {/* The system camera is separate from the in-page one, so it can work when that is blocked. */}
            <label className="mb-6 flex items-center justify-center gap-2 bg-accent text-white font-bold py-3 px-6 rounded-lg cursor-pointer focus-within:ring-2 focus-within:ring-white">
              <Camera className="w-5 h-5" /> Use Phone Camera
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => void handleFileChange(e)}
              />
            </label>
            <button 
              type="button"
              onClick={retryCamera}
              className="flex items-center justify-center gap-2 text-accent hover:text-white transition-colors mx-auto"
            >
              <RefreshCw className="w-4 h-4" /> Try Again
            </button>
          </div>
        )}

        {/* Overlay Guide */}
        {!cameraError && (
            <div className="absolute inset-0 pointer-events-none">
              <div className="w-full h-full flex items-center justify-center">
                 <div className="w-3/4 h-1/2 border-2 border-white/30 rounded-lg relative">
                    <div className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 border-accent -mt-1 -ml-1"></div>
                    <div className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 border-accent -mt-1 -mr-1"></div>
                    <div className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 border-accent -mb-1 -ml-1"></div>
                    <div className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 border-accent -mb-1 -mr-1"></div>
                 </div>
              </div>
              <p className="absolute bottom-6 left-0 w-full text-center text-white/80 text-sm font-medium px-4">
                Make sure text is clear and readable
              </p>
            </div>
        )}
      </div>

      {photoError && (
        <p role="alert" className="bg-black/80 px-4 pt-4 text-center text-sm text-white">{photoError}</p>
      )}

      {/* Controls */}
      <div className="p-8 bg-black/80 backdrop-blur-md z-20 flex items-center justify-between">
        
        {/* Upload Button */}
        <label className="flex flex-col items-center gap-1 text-white/60 hover:text-white cursor-pointer transition-colors">
          <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20">
            <ImageIcon className="w-6 h-6" />
          </div>
          <span className="text-xs">Upload</span>
          <input 
            type="file" 
            accept="image/*" 
            className="sr-only"
            onChange={(e) => void handleFileChange(e)}
          />
        </label>

        {/* Shutter Button */}
        <button 
          type="button"
          aria-label="Take photo"
          onClick={handleCapture}
          disabled={cameraError !== null}
          className={`w-20 h-20 rounded-full border-4 border-white/30 flex items-center justify-center transition-transform active:scale-95 ${cameraError ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
        >
          <div className="w-16 h-16 bg-white rounded-full shadow-lg shadow-white/20"></div>
        </button>

        {/* Spacer for alignment */}
        <div className="w-12 opacity-0"></div>
      </div>

      <div className="px-4 pb-4 bg-black/80 z-20">
        <p className="text-slate-400 text-xs text-center">
          Photos are encrypted and stored with your records.
        </p>
      </div>
    </div>
  );
};