// PRD T13: the City view. Each company is a small building on the same
// street: one storey per floor, lit orange where something waits for the
// owner. Counts only; nothing from inside a company is shown.
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { CompanySummary } from "../domain/types";

const STOREY = 0.55;
const GAP = 3.4;

function Label({ text, sub, y }: { text: string; sub: string; y: number }) {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 160;
    const g = c.getContext("2d");
    if (g) {
      g.fillStyle = "rgba(20,28,38,0.86)";
      g.beginPath();
      g.roundRect(4, 4, 504, 152, 28);
      g.fill();
      g.fillStyle = "#F7F3EA";
      g.textAlign = "center";
      let size = 52;
      g.font = `600 ${size}px system-ui, sans-serif`;
      while (g.measureText(text).width > 470 && size > 26) {
        size -= 2;
        g.font = `600 ${size}px system-ui, sans-serif`;
      }
      g.fillText(text, 256, 72);
      g.font = "32px system-ui, sans-serif";
      g.fillStyle = "#C9D1D6";
      g.fillText(sub, 256, 124);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [text, sub]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <sprite position={[0, y, 0]} scale={[2.4, 0.75, 1]}>
      <spriteMaterial map={tex} depthTest={false} transparent />
    </sprite>
  );
}

function Block({ c, x, sub, onPick }: { c: CompanySummary; x: number; sub: string; onPick(): void }) {
  const [hover, setHover] = useState(false);
  const storeys = Math.max(1, c.floors.length);
  const wall = c.locked ? "#8A939C" : c.current ? "#F3F6F7" : hover ? "#E3E8EB" : "#C9D1D6";
  return (
    <group
      position={[x, 0, 0]}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHover(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        setHover(false);
        document.body.style.cursor = "";
      }}
      onClick={(e) => {
        e.stopPropagation();
        onPick();
      }}
    >
      {Array.from({ length: storeys }, (_, i) => (
        <group key={i} position-y={i * STOREY}>
          <mesh position-y={STOREY / 2} castShadow receiveShadow>
            <boxGeometry args={[2, STOREY - 0.04, 1.6]} />
            <meshStandardMaterial color={wall} roughness={0.85} />
          </mesh>
          <mesh position={[0, STOREY / 2, 0.81]}>
            <planeGeometry args={[1.6, STOREY * 0.42]} />
            <meshStandardMaterial
              color={c.waiting && i === storeys - 1 ? "#EC6B2D" : c.locked ? "#59626B" : "#F6E3C4"}
              emissive={c.waiting && i === storeys - 1 ? "#EC6B2D" : c.locked ? "#000000" : "#F6E3C4"}
              emissiveIntensity={c.waiting && i === storeys - 1 ? 0.9 : c.locked ? 0 : 0.25}
            />
          </mesh>
        </group>
      ))}
      <mesh position-y={storeys * STOREY + 0.05} castShadow>
        <boxGeometry args={[2.1, 0.1, 1.7]} />
        <meshStandardMaterial color={c.current ? "#EC6B2D" : "#8C97A3"} />
      </mesh>
      <Label text={c.name} sub={sub} y={storeys * STOREY + 0.75} />
    </group>
  );
}

function Street({ companies, subFor, onPick }: { companies: CompanySummary[]; subFor(c: CompanySummary): string; onPick(c: CompanySummary): void }) {
  const { camera, gl, invalidate } = useThree();
  const group = useRef<THREE.Group>(null);
  const width = (companies.length - 1) * GAP;
  const tallest = Math.max(1, ...companies.map((c) => c.floors.length)) * STOREY;
  useEffect(() => {
    const dist = Math.max(8, width * 0.9 + 6);
    camera.position.set(0, tallest + 3.5, dist);
    camera.lookAt(0, tallest / 2, 0);
    invalidate();
  }, [camera, width, tallest, invalidate]);
  // Drag to look along the street.
  useEffect(() => {
    const el = gl.domElement;
    let down: number | null = null;
    const start = (e: PointerEvent) => (down = e.clientX);
    const move = (e: PointerEvent) => {
      if (down == null || !group.current) return;
      group.current.rotation.y += (e.clientX - down) * 0.006;
      down = e.clientX;
      invalidate();
    };
    const end = () => (down = null);
    el.addEventListener("pointerdown", start);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    return () => {
      el.removeEventListener("pointerdown", start);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
    };
  }, [gl, invalidate]);
  return (
    <group ref={group}>
      {companies.map((c, i) => (
        <Block key={c.root} c={c} x={i * GAP - width / 2} sub={subFor(c)} onPick={() => onPick(c)} />
      ))}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.005, 1.6]}>
        <planeGeometry args={[width + 6, 1.2]} />
        <meshStandardMaterial color="#59626B" roughness={1} />
      </mesh>
    </group>
  );
}

export function City3D({ companies, light, subFor, onPick }: { companies: CompanySummary[]; light: boolean; subFor(c: CompanySummary): string; onPick(c: CompanySummary): void }) {
  const sky = light ? "#DCE6EE" : "#16202D";
  return (
    <Canvas frameloop="demand" shadows dpr={[1, 2]} camera={{ fov: 35 }} gl={{ antialias: true, powerPreference: "low-power" }} aria-hidden>
      <color attach="background" args={[sky]} />
      <fog attach="fog" args={[sky, 30, 70]} />
      <ambientLight intensity={light ? 0.9 : 0.5} />
      <hemisphereLight args={["#ffffff", light ? "#d8cfc4" : "#2a2420", light ? 1.1 : 0.6]} />
      <directionalLight position={[-8, 14, 10]} intensity={light ? 1.5 : 0.9} castShadow shadow-mapSize={[1024, 1024]} />
      <mesh rotation-x={-Math.PI / 2} position-y={-0.01} receiveShadow>
        <circleGeometry args={[60, 48]} />
        <meshStandardMaterial color={light ? "#D9DED8" : "#1A2230"} roughness={1} />
      </mesh>
      <Street companies={companies} subFor={subFor} onPick={onPick} />
    </Canvas>
  );
}
