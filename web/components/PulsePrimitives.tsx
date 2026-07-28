"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { motion, useReducedMotion } from "motion/react";
import { Activity, Radio, ShieldCheck, Sparkles } from "lucide-react";
import { Suspense, useRef } from "react";
import type { Mesh } from "three";

export type PulseState = "idle" | "listening" | "thinking" | "speaking" | "offline" | "error";

function PulseMesh({ state, level }: { state: PulseState; level: number }) {
  const mesh = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    const time = clock.getElapsedTime();
    const energy = state === "speaking" ? .16 : state === "listening" ? .1 + level * .22 : state === "thinking" ? .12 : .04;
    const scale = 1 + Math.sin(time * (state === "speaking" ? 5 : 2.2)) * energy;
    mesh.current.scale.setScalar(scale);
    mesh.current.rotation.y = time * (state === "thinking" ? .8 : .22);
    mesh.current.rotation.x = Math.sin(time * .35) * .12;
  });
  const color = state === "listening" ? "#00A86B" : state === "error" ? "#E93C3C" : state === "offline" ? "#8190A5" : state === "thinking" ? "#1267D6" : "#FF6500";
  return (
    <mesh ref={mesh}>
      <icosahedronGeometry args={[1, 10]} />
      <meshStandardMaterial color={color} roughness={.18} metalness={.18} emissive={color} emissiveIntensity={.38} />
    </mesh>
  );
}

export function PulseOrb({ state = "idle", level = 0, onClick, size = "large" }: { state?: PulseState; level?: number; onClick?: () => void; size?: "small" | "large" }) {
  const reduced = useReducedMotion();
  return (
    <button type="button" className={`pulse-orb pulse-orb-${size} pulse-${state}`} onClick={onClick} aria-label="Activer Moov Pulse">
      <span className="pulse-rings" aria-hidden />
      {!reduced && (
        <span className="pulse-canvas" aria-hidden>
          <Canvas camera={{ position: [0, 0, 3.35], fov: 42 }} dpr={[1, 1.5]} gl={{ alpha: true, antialias: true }}>
            <ambientLight intensity={1.35} />
            <directionalLight position={[3, 4, 5]} intensity={3.4} color="#fff4e8" />
            <pointLight position={[-3, -2, 2]} intensity={4} color="#1267D6" />
            <Suspense fallback={null}><PulseMesh state={state} level={level} /></Suspense>
          </Canvas>
        </span>
      )}
      <span className="pulse-fallback" aria-hidden><Sparkles /></span>
      <span className="pulse-badge"><Radio size={12} /> PULSE</span>
    </button>
  );
}

export function MoovSurface({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <motion.section className={`moov-surface ${className}`} initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .16 }} transition={{ duration: .5, ease: [0.22, 1, 0.36, 1] }}>{children}</motion.section>;
}

export function LiveSignal({ label = "Écosystème en direct", detail = "12 services connectés" }: { label?: string; detail?: string }) {
  return <span className="live-signal"><i /><span>{label}</span><small>{detail}</small></span>;
}

export function MetricTicker({ value, label, accent = false }: { value: string; label: string; accent?: boolean }) {
  return <motion.div className={`metric-ticker ${accent ? "accent" : ""}`} initial={{ opacity: 0, scale: .94 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }}><strong>{value}</strong><span>{label}</span></motion.div>;
}

export function JourneyTransition({ index, title, text }: { index: string; title: string; text: string }) {
  return <motion.article className="journey-card" whileHover={{ y: -6 }} transition={{ type: "spring", stiffness: 260, damping: 22 }}><span>{index}</span><div><b>{title}</b><small>{text}</small></div></motion.article>;
}

export function DemoControl() {
  return <div className="demo-control"><ShieldCheck size={15} /><span>Mode démonstration sécurisé</span><Activity size={14} /></div>;
}
