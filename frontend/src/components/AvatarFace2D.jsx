import { useEffect, useRef, useState } from "react";

/*
 * AvatarFace2D — SVG companion face, mouth driven by the same viseme
 * mouthRef contract as Avatar3D. Used as the automatic fallback when the
 * Ready Player Me GLB can't be fetched (offline demo), so the check-in
 * always works (SYSTEM_DESIGN.md §8 "no external network dependency").
 */
export default function AvatarFace2D({ mouthRef, size = 280 }) {
  const [blink, setBlink] = useState(false);
  const mouthElRef = useRef(null);
  const rafRef = useRef(null);

  // blink loop
  useEffect(() => {
    let timeout;
    const scheduleBlink = () => {
      timeout = setTimeout(() => {
        setBlink(true);
        setTimeout(() => { setBlink(false); scheduleBlink(); }, 140);
      }, 2500 + Math.random() * 2500);
    };
    scheduleBlink();
    return () => clearTimeout(timeout);
  }, []);

  // mouth loop — reads the shared ref directly, no React re-renders
  useEffect(() => {
    const animate = () => {
      rafRef.current = requestAnimationFrame(animate);
      const open = Math.min(Math.max(mouthRef?.current ?? 0, 0), 1);
      if (mouthElRef.current) {
        mouthElRef.current.setAttribute("ry", String(2 + open * 14));
      }
    };
    animate();
    return () => cancelAnimationFrame(rafRef.current);
  }, [mouthRef]);

  return (
    <svg width={size} height={size} viewBox="0 0 220 220" role="img" aria-label="Avatar companion">
      <defs>
        <radialGradient id="headGrad" cx="50%" cy="40%">
          <stop offset="0%" stopColor="#5c7cfa" />
          <stop offset="100%" stopColor="#3b4fc4" />
        </radialGradient>
      </defs>
      <circle cx="110" cy="110" r="92" fill="url(#headGrad)" />

      {blink ? (
        <>
          <line x1="70" y1="95" x2="94" y2="95" stroke="#101c66" strokeWidth="5" strokeLinecap="round" />
          <line x1="126" y1="95" x2="150" y2="95" stroke="#101c66" strokeWidth="5" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="82" cy="95" r="10" fill="#eaf0ff" />
          <circle cx="138" cy="95" r="10" fill="#eaf0ff" />
          <circle cx="84" cy="97" r="4.5" fill="#101c66" />
          <circle cx="140" cy="97" r="4.5" fill="#101c66" />
        </>
      )}

      <circle cx="66" cy="122" r="8" fill="#ffffff1c" />
      <circle cx="154" cy="122" r="8" fill="#ffffff1c" />

      <ellipse ref={mouthElRef} cx="110" cy="145" rx="22" ry="2" fill="#101c66" />
    </svg>
  );
}
