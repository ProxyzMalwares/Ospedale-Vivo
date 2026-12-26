import { useRef, useState } from 'react';

interface VirtualJoystickProps {
  onChange: (vec: { x: number; y: number }) => void;
}

const MAX_RADIUS = 44;

export function VirtualJoystick({ onChange }: VirtualJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const touchIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });

  const updateFromPoint = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      dx = (dx / dist) * MAX_RADIUS;
      dy = (dy / dist) * MAX_RADIUS;
    }
    setKnob({ x: dx, y: dy, active: true });
    const nx = dx / MAX_RADIUS;
    const ny = -dy / MAX_RADIUS; // up on screen = forward (+1)
    if (Math.hypot(nx, ny) < 0.12) {
      onChange({ x: 0, y: 0 });
    } else {
      onChange({ x: nx, y: ny });
    }
  };

  const reset = () => {
    touchIdRef.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onChange({ x: 0, y: 0 });
  };

  return (
    <div
      ref={baseRef}
      className="fixed bottom-24 left-5 z-20 w-28 h-28 rounded-full liquid-glass border border-white/25 flex items-center justify-center touch-none select-none shadow-2xl"
      style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
      onTouchStart={(e) => {
        if (touchIdRef.current !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        e.stopPropagation();
        touchIdRef.current = t.identifier;
        updateFromPoint(t.clientX, t.clientY);
      }}
      onTouchMove={(e) => {
        if (touchIdRef.current === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === touchIdRef.current) {
            e.stopPropagation();
            e.preventDefault();
            updateFromPoint(t.clientX, t.clientY);
            break;
          }
        }
      }}
      onTouchEnd={(e) => {
        if (touchIdRef.current === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === touchIdRef.current) {
            e.stopPropagation();
            reset();
            break;
          }
        }
      }}
      onTouchCancel={reset}
      onPointerDown={(e) => {
        if (e.pointerType !== 'mouse') return;
        e.stopPropagation();
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        updateFromPoint(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse' || !e.buttons) return;
        e.stopPropagation();
        updateFromPoint(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== 'mouse') return;
        reset();
      }}
    >
      <div className="w-16 h-16 rounded-full border border-dashed border-white/15 pointer-events-none" />
      <div
        className={`absolute w-12 h-12 rounded-full transition-colors pointer-events-none flex items-center justify-center shadow-lg ${
          knob.active
            ? 'bg-teal-400/80 border border-teal-200'
            : 'bg-white/30 border border-white/40'
        }`}
        style={{
          transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
        }}
      >
        <div className="w-4 h-4 rounded-full bg-white/70" />
      </div>
    </div>
  );
}
