// The Tower (PRD 8). One building = the company, one floor = a department,
// one desk = an agent. Every light and marker comes from real data: a floor
// glows sunrise-orange only when something on it waits for the user.
//
// Rendering is on demand: the scene draws only while something moves, so an
// idle app leaves the processor to the AI (PRD 17.1).

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Department, DepartmentId } from "../domain/types";
import type { AgentState } from "../store";

const FLOOR_H = 1.5;
const W = 7;
const D = 4.2;

const C = {
  night: new THREE.Color("#0F1724"),
  dawn: new THREE.Color("#F3F6F7"),
  sunrise: new THREE.Color("#EC6B2D"),
  done: new THREE.Color("#3FA796"),
  blocked: new THREE.Color("#D8473F"),
  concrete: new THREE.Color("#C9D1D6"),
  wood: new THREE.Color("#B98B5E"),
  screen: new THREE.Color("#22324A"),
};

/** Sky color follows the user's real time of day (PRD 8.4). */
function skyFor(hour: number, light: boolean): THREE.Color {
  const stops: [number, string][] = light
    ? [[0, "#AEB9C6"], [6, "#E9D5C6"], [9, "#DCE6EE"], [17, "#E3E5E8"], [20, "#B8C0CC"], [24, "#AEB9C6"]]
    : [[0, "#0B111B"], [6, "#2A2530"], [9, "#1A2636"], [17, "#1A2333"], [20, "#121A28"], [24, "#0B111B"]];
  for (let i = 0; i < stops.length - 1; i++) {
    const [h0, c0] = stops[i];
    const [h1, c1] = stops[i + 1];
    if (hour >= h0 && hour <= h1) return new THREE.Color(c0).lerp(new THREE.Color(c1), (hour - h0) / (h1 - h0));
  }
  return new THREE.Color(stops[0][1]);
}

export interface TowerProps {
  floors: Department[];
  states: Record<string, AgentState>;
  selected: DepartmentId | null;
  /** Stepped into a floor: the office panel covers the right side. */
  inside: boolean;
  rising: boolean;
  /** A floor that was just added rises in on its own (PRD D1). */
  risen?: DepartmentId | null;
  light: boolean;
  reducedMotion: boolean;
  /** Real milestones reached: one flag each on the roof (PRD 15). */
  milestones?: number;
  onSelect(id: DepartmentId): void;
  onStepIn(id: DepartmentId): void;
}

export function TowerScene(props: TowerProps) {
  const hour = new Date().getHours() + new Date().getMinutes() / 60;
  const sky = useMemo(() => skyFor(hour, props.light), [hour, props.light]);

  return (
    <Canvas
      frameloop="demand"
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 4, 15], fov: 35 }}
      gl={{ antialias: true, powerPreference: "low-power" }}
      aria-hidden
    >
      <color attach="background" args={[sky]} />
      <fog attach="fog" args={[sky, 26, 60]} />
      <ambientLight intensity={props.light ? 0.9 : 0.45} />
      <hemisphereLight args={[props.light ? "#ffffff" : "#9fb3cc", props.light ? "#d8cfc4" : "#2a2420", props.light ? 1.2 : 0.6]} />
      <directionalLight
        position={[-8, 14, 10]}
        intensity={props.light ? 1.6 : 0.9}
        color={hour < 8 || hour > 18 ? "#ffc9a0" : "#ffffff"}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-12}
        shadow-camera-right={12}
        shadow-camera-top={16}
        shadow-camera-bottom={-4}
      />
      <Building {...props} />
      <Ground light={props.light} />
    </Canvas>
  );
}

function Ground({ light }: { light: boolean }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={-0.01} receiveShadow>
      <circleGeometry args={[40, 48]} />
      <meshStandardMaterial color={light ? "#D9DED8" : "#1A2230"} roughness={1} />
    </mesh>
  );
}

function Building({ floors, states, selected, inside, rising, risen = null, reducedMotion, milestones = 0, onSelect, onStepIn }: TowerProps) {
  const group = useRef<THREE.Group>(null);
  const { camera, gl, invalidate } = useThree();
  const spin = useRef({ target: -0.35, current: -0.35, dragging: false, lastX: 0, moved: 0 });
  const born = useRef(performance.now());
  const lookAt = useRef(new THREE.Vector3());
  const [hover, setHover] = useState<DepartmentId | null>(null);

  // Floors listed top to bottom; the lowest floor sits on the ground.
  const count = floors.length;
  const levelOf = (i: number) => count - 1 - i;
  const selectedLevel = selected ? levelOf(floors.findIndex((f) => f.id === selected)) : -1;

  // Drag to turn (T1). Listeners live on the canvas so the rail and panels keep their own input.
  useEffect(() => {
    const el = gl.domElement;
    const s = spin.current;
    const down = (e: PointerEvent) => {
      s.dragging = true;
      s.lastX = e.clientX;
      s.moved = 0;
    };
    const move = (e: PointerEvent) => {
      if (!s.dragging) return;
      const dx = e.clientX - s.lastX;
      s.lastX = e.clientX;
      s.moved += Math.abs(dx);
      s.target += dx * 0.008;
      invalidate();
    };
    const up = () => (s.dragging = false);
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [gl, invalidate]);

  // Scroll to ride the floors (T1).
  useEffect(() => {
    const el = gl.domElement;
    let last = 0;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      if (now - last < 140 || count === 0) return;
      last = now;
      const idx = selected ? floors.findIndex((f) => f.id === selected) : count - 1;
      const next = Math.min(count - 1, Math.max(0, idx + (e.deltaY > 0 ? 1 : -1)));
      onSelect(floors[next].id);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [gl, floors, selected, count, onSelect]);

  useEffect(() => {
    born.current = performance.now();
    invalidate();
  }, [rising, risen, invalidate]);

  useEffect(() => invalidate(), [selected, inside, hover, states, invalidate]);

  useFrame((_, delta) => {
    let moving = false;
    const s = spin.current;
    const k = reducedMotion ? 1 : Math.min(1, delta * 6);

    s.current += (s.target - s.current) * k;
    if (Math.abs(s.target - s.current) > 0.0005) moving = true;
    if (group.current) group.current.rotation.y = s.current;

    // The camera rides to the selected floor, or frames the whole building.
    const focusY = selectedLevel >= 0 ? selectedLevel * FLOOR_H + FLOOR_H / 2 : (count * FLOOR_H) / 2;
    const dist = selectedLevel >= 0 ? (inside ? 13 : 11) : 9 + count * 1.6;
    // Inside a floor, look past the building's right so it stays clear of the office panel.
    const shiftX = inside ? 2.3 : 0;
    const target = new THREE.Vector3(shiftX, focusY + 1.2, dist);
    camera.position.lerp(target, k);
    if (camera.position.distanceTo(target) > 0.01) moving = true;
    lookAt.current.lerp(new THREE.Vector3(shiftX, focusY, 0), k);
    camera.lookAt(lookAt.current);

    // The building rises floor by floor after onboarding (PRD 7.1 step 5).
    if (rising && !reducedMotion && performance.now() - born.current < count * 450 + 800) moving = true;
    if (risen && !reducedMotion && performance.now() - born.current < 1300) moving = true;

    if (moving) invalidate();
  });

  return (
    <group ref={group}>
      {floors.map((f, i) => (
        <Floor
          key={f.id}
          dept={f}
          level={levelOf(i)}
          state={states[f.id] ?? "resting"}
          selected={selected === f.id}
          hovered={hover === f.id}
          riseDelay={reducedMotion ? -1 : rising ? levelOf(i) * 0.45 : risen === f.id ? 0 : -1}
          born={born}
          onHover={(on) => setHover((h) => (on ? f.id : h === f.id ? null : h))}
          onClick={() => {
            // A drag that ends on a floor is a turn, not a click.
            if (spin.current.moved > 6) return;
            if (selected === f.id) onStepIn(f.id);
            else onSelect(f.id);
          }}
        />
      ))}
      <Roof level={count} flags={milestones} />
    </group>
  );
}

interface FloorProps {
  dept: Department;
  level: number;
  state: AgentState;
  selected: boolean;
  hovered: boolean;
  riseDelay: number;
  born: React.MutableRefObject<number>;
  onHover(on: boolean): void;
  onClick(): void;
}

function Floor({ dept, level, state, selected, hovered, riseDelay, born, onHover, onClick }: FloorProps) {
  const ref = useRef<THREE.Group>(null);
  const y = level * FLOOR_H;
  const isBoard = dept.id === "board";

  useFrame(() => {
    if (!ref.current) return;
    if (riseDelay < 0) {
      ref.current.scale.y = 1;
      return;
    }
    const t = (performance.now() - born.current) / 1000 - riseDelay;
    const p = Math.min(1, Math.max(0, t / 0.6));
    const eased = 1 - Math.pow(1 - p, 3);
    ref.current.scale.y = Math.max(0.001, eased);
    ref.current.visible = p > 0;
  });

  const wallColor = selected || hovered ? C.dawn : C.concrete;
  const waiting = state === "waiting";
  const lit = state !== "resting" && state !== "paused";

  return (
    <group
      ref={ref}
      position-y={y}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        onHover(false);
        document.body.style.cursor = "";
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {/* Slab */}
      <mesh position={[0, 0.06, 0]} castShadow receiveShadow>
        <boxGeometry args={[W, 0.12, D]} />
        <meshStandardMaterial color={wallColor} roughness={0.85} />
      </mesh>
      {/* Back wall with a window band; the front is cut away like a dollhouse. */}
      <mesh position={[0, FLOOR_H / 2, -D / 2 + 0.06]} receiveShadow>
        <boxGeometry args={[W, FLOOR_H, 0.12]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <mesh position={[0, FLOOR_H * 0.58, -D / 2 + 0.13]}>
        <planeGeometry args={[W - 1, FLOOR_H * 0.38]} />
        <meshStandardMaterial
          color={waiting ? C.sunrise : lit ? "#F6E3C4" : "#7D8A9C"}
          emissive={waiting ? C.sunrise : lit ? new THREE.Color("#F6E3C4") : C.night}
          emissiveIntensity={waiting ? 0.9 : lit ? 0.35 : 0}
        />
      </mesh>
      {/* Side walls */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * (W - 0.12)) / 2, FLOOR_H / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.12, FLOOR_H, D]} />
          <meshStandardMaterial color={wallColor} roughness={0.9} />
        </mesh>
      ))}
      {/* Selection edge on the open front. */}
      {(selected || hovered) && (
        <mesh position={[0, 0.13, D / 2 - 0.02]}>
          <boxGeometry args={[W, 0.03, 0.04]} />
          <meshBasicMaterial color={selected ? C.dawn : "#94A2B4"} />
        </mesh>
      )}
      {isBoard ? <BoardTable /> : <Desk state={state} />}
      <Plant x={W / 2 - 0.6} z={-D / 2 + 0.6} />
    </group>
  );
}

/** One desk per agent (T3). The marker above shows the state without reading (T4). */
function Desk({ state }: { state: AgentState }) {
  const lampOn = state !== "resting" && state !== "paused";
  const busy = state === "working";
  return (
    <group position={[-0.8, 0.12, 0.1]}>
      <mesh position={[0, 0.38, 0]} castShadow>
        <boxGeometry args={[1.6, 0.06, 0.8]} />
        <meshStandardMaterial color={C.wood} roughness={0.7} />
      </mesh>
      {[-0.7, 0.7].map((x) => (
        <mesh key={x} position={[x, 0.19, 0]}>
          <boxGeometry args={[0.06, 0.38, 0.7]} />
          <meshStandardMaterial color="#6B7280" />
        </mesh>
      ))}
      {/* Screen */}
      <mesh position={[0, 0.66, -0.22]} castShadow>
        <boxGeometry args={[0.7, 0.42, 0.04]} />
        <meshStandardMaterial color={C.screen} emissive={busy ? new THREE.Color("#8FB4FF") : lampOn ? new THREE.Color("#5B7BA6") : C.night} emissiveIntensity={busy ? 1.2 : lampOn ? 0.5 : 0} />
      </mesh>
      {/* Mug: a small human detail (PRD 9.4) */}
      <mesh position={[0.55, 0.46, 0.15]}>
        <cylinderGeometry args={[0.05, 0.05, 0.1, 12]} />
        <meshStandardMaterial color="#F3F6F7" />
      </mesh>
      {/* Chair with the agent */}
      <mesh position={[0, 0.3, 0.6]} castShadow>
        <boxGeometry args={[0.5, 0.08, 0.5]} />
        <meshStandardMaterial color="#334155" />
      </mesh>
      <mesh position={[0, 0.62, 0.62]} castShadow>
        <capsuleGeometry args={[0.16, 0.3, 4, 10]} />
        <meshStandardMaterial color={state === "resting" || state === "paused" ? "#5A6676" : "#E7ECEF"} roughness={0.6} />
      </mesh>
      <StateMarker state={state} />
    </group>
  );
}

function StateMarker({ state }: { state: AgentState }) {
  if (state === "resting" || state === "working" || state === "paused") return null;
  const color = state === "waiting" ? C.sunrise : state === "blocked" ? C.blocked : C.done;
  return (
    <group position={[0, 1.18, 0.62]}>
      {state === "blocked" ? (
        // A red stop light: the floor hit a problem it reports in its office.
        <mesh>
          <sphereGeometry args={[0.1, 16, 12]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1} />
        </mesh>
      ) : state === "waiting" ? (
        // Raised hand
        <mesh>
          <capsuleGeometry args={[0.06, 0.22, 4, 8]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} />
        </mesh>
      ) : (
        <mesh rotation-z={Math.PI / 4}>
          <torusGeometry args={[0.1, 0.03, 8, 16]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} />
        </mesh>
      )}
    </group>
  );
}

function BoardTable() {
  return (
    <group position={[-0.3, 0.12, 0.2]}>
      <mesh position={[0, 0.4, 0]} castShadow>
        <cylinderGeometry args={[1, 1, 0.06, 32]} />
        <meshStandardMaterial color={C.wood} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.2, 0]}>
        <cylinderGeometry args={[0.12, 0.2, 0.4, 12]} />
        <meshStandardMaterial color="#6B7280" />
      </mesh>
      {/* An open notebook */}
      <mesh position={[0.2, 0.44, 0.2]} rotation-y={0.3}>
        <boxGeometry args={[0.5, 0.02, 0.34]} />
        <meshStandardMaterial color="#F3F6F7" />
      </mesh>
    </group>
  );
}

function Plant({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0.12, z]}>
      <mesh position={[0, 0.18, 0]}>
        <cylinderGeometry args={[0.16, 0.12, 0.36, 12]} />
        <meshStandardMaterial color="#B3653A" />
      </mesh>
      <mesh position={[0, 0.55, 0]} castShadow>
        <icosahedronGeometry args={[0.32, 0]} />
        <meshStandardMaterial color="#4E7D5B" flatShading />
      </mesh>
    </group>
  );
}

/** The roof carries one small flag per real milestone: the building grows with the company. */
function Roof({ level, flags }: { level: number; flags: number }) {
  const y = level * FLOOR_H + 0.16;
  const n = Math.min(flags, 10);
  return (
    <group>
      <mesh position={[0, level * FLOOR_H + 0.08, 0]} castShadow>
        <boxGeometry args={[W + 0.2, 0.16, D + 0.2]} />
        <meshStandardMaterial color="#8C97A3" roughness={0.9} />
      </mesh>
      {Array.from({ length: n }, (_, i) => {
        const x = -W / 2 + 0.4 + (i * (W - 0.8)) / Math.max(1, n - 1 || 1);
        return (
          <group key={i} position={[n === 1 ? 0 : x, y, -D / 2 + 0.3]}>
            <mesh position={[0, 0.35, 0]}>
              <cylinderGeometry args={[0.02, 0.02, 0.7, 6]} />
              <meshStandardMaterial color="#C9D1D6" />
            </mesh>
            <mesh position={[0.13, 0.6, 0]}>
              <boxGeometry args={[0.24, 0.15, 0.02]} />
              <meshStandardMaterial color={C.done} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
