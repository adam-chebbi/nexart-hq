// The Tower (PRD 8). One building = the company, one floor = a department,
// one desk = an agent. Every light and marker comes from real data: a floor
// glows sunrise-orange only when something on it waits for the user.
//
// Rendering is on demand: the scene draws only while something moves, so an
// idle app leaves the processor to the AI (PRD 17.1).

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Department, DepartmentId, PackId } from "../domain/types";
import type { AgentState } from "../store";
import { DEFAULT_DECOR, PALETTES, seasonOf, type Decor } from "../domain/decor";
import { AgentFloor, BoardFloor, Plaza, preloadModels } from "./Office3D";
import { IndustryCorner, NameSign, Planters, SeasonDecor } from "./Props3D";

preloadModels();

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

export interface Activity {
  who: string;
  status: string;
  text: string;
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
  /** What each agent is doing, already in the owner's language. */
  activities?: Record<string, Activity>;
  onSelect(id: DepartmentId): void;
  onStepIn(id: DepartmentId): void;
  /** A click on the sky or the ground: back to the whole tower. */
  onClear?(): void;
  /** The owner's trade, for the room pieces (PRD T10). */
  pack?: PackId;
  /** Colors, season, plants and sign (PRD T15). */
  decor?: Decor;
  signText?: string | null;
  /** Time-lapse: only these floors stand (PRD T11). */
  only?: DepartmentId[] | null;
  /** Hides the status cards, e.g. for a picture someone else will see. */
  hideBubbles?: boolean;
  /** Keeps the last frame readable, so a picture or video can be made. */
  capture?: boolean;
  onCanvas?(canvas: HTMLCanvasElement): void;
  /** Filled in by the scene: which floor is under a screen point (PRD T12). */
  pickRef?: React.MutableRefObject<((x: number, y: number) => DepartmentId | null) | null>;
}

export function TowerScene(props: TowerProps) {
  const hour = new Date().getHours() + new Date().getMinutes() / 60;
  const sky = useMemo(() => skyFor(hour, props.light), [hour, props.light]);
  const down = useRef({ x: 0, y: 0 });

  return (
    <Canvas
      frameloop="demand"
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 4, 15], fov: 35 }}
      gl={{ antialias: true, powerPreference: "low-power", preserveDrawingBuffer: !!props.capture }}
      onCreated={({ gl }) => props.onCanvas?.(gl.domElement)}
      aria-hidden
      onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      onPointerMissed={(e) => {
        // A drag that ends in the sky is a turn, not a click.
        if (e.type !== "click" || props.inside || !props.selected) return;
        if (Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) > 6) return;
        props.onClear?.();
      }}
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
      {(props.decor ?? DEFAULT_DECOR).plants && <Plaza />}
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

function Building({ floors: allFloors, states, selected, inside, rising, risen = null, reducedMotion, milestones = 0, activities = {}, onSelect, onStepIn, pack = "custom", decor = DEFAULT_DECOR, signText, only = null, hideBubbles, pickRef }: TowerProps) {
  const floors = useMemo(() => (only ? allFloors.filter((f) => only.includes(f.id)) : allFloors), [allFloors, only]);
  const palette = PALETTES[decor.palette] ?? PALETTES.concrete;
  const season = seasonOf(decor.season);
  const group = useRef<THREE.Group>(null);
  const { camera, gl, invalidate, raycaster } = useThree();
  const spin = useRef({ target: -0.35, current: -0.35, dragging: false, lastX: 0, moved: 0 });
  const born = useRef(performance.now());
  const lookAt = useRef(new THREE.Vector3());
  // The camera flies between views on a timed, eased path, not a chase.
  const flight = useRef<{ from: THREE.Vector3; fromLook: THREE.Vector3; start: number; ms: number; arc: number } | null>(null);
  const view = useRef("");
  const goalPos = useRef(new THREE.Vector3());
  const goalLook = useRef(new THREE.Vector3());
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

  useEffect(() => invalidate(), [selected, inside, hover, states, activities, decor, signText, only, hideBubbles, invalidate]);

  // PRD T12: a file dropped on the canvas goes to the floor under the pointer.
  useEffect(() => {
    if (!pickRef) return;
    pickRef.current = (x, y) => {
      const box = gl.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, -((y - box.top) / box.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      for (const hit of group.current ? raycaster.intersectObject(group.current, true) : []) {
        for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (o.userData.floorId) return o.userData.floorId as DepartmentId;
      }
      return null;
    };
    return () => {
      pickRef.current = null;
    };
  }, [pickRef, gl, raycaster, camera]);

  // Agents move only while something real happens: a request running, a draft
  // waiting, a problem to report. Then the scene ticks at 30 frames a second;
  // otherwise it rests and draws nothing (PRD 17.1).
  const lively = !reducedMotion && Object.values(states).some((s) => s === "working" || s === "waiting" || s === "blocked");
  useEffect(() => {
    if (!lively) return;
    const id = setInterval(() => invalidate(), 1000 / 30);
    return () => clearInterval(id);
  }, [lively, invalidate]);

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
    goalPos.current.set(shiftX, focusY + 1.2, dist);
    goalLook.current.set(shiftX, focusY, 0);
    const key = `${selectedLevel}|${inside}|${count}`;
    if (key !== view.current) {
      view.current = key;
      // Longer rides take a little longer and pull back on the way, so the
      // owner sees where they are going (floor to floor, or out to the whole tower).
      const travel = Math.abs(goalLook.current.y - lookAt.current.y);
      flight.current = {
        from: camera.position.clone(),
        fromLook: lookAt.current.clone(),
        start: performance.now(),
        ms: 750 + Math.min(650, travel * 110),
        arc: Math.min(3.5, travel * 0.45),
      };
    }
    const f = flight.current;
    if (reducedMotion || !f) {
      camera.position.copy(goalPos.current);
      lookAt.current.copy(goalLook.current);
      flight.current = null;
    } else {
      const p = Math.min(1, (performance.now() - f.start) / f.ms);
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      camera.position.lerpVectors(f.from, goalPos.current, e);
      camera.position.z += Math.sin(Math.PI * p) * f.arc;
      lookAt.current.lerpVectors(f.fromLook, goalLook.current, e);
      if (p >= 1) flight.current = null;
      moving = true;
    }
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
          activity={hideBubbles ? undefined : activities[f.id]}
          animate={!reducedMotion}
          wall={palette.wall}
          pack={pack}
          index={i}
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
      <Roof level={count} flags={milestones} color={palette.roof} />
      <SeasonDecor season={season} roofY={count * FLOOR_H} w={W} d={D} />
      {decor.plants && <Planters d={D} />}
      {decor.sign && signText && <NameSign text={signText} y={count * FLOOR_H + 0.16} d={D} />}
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
  activity?: Activity;
  animate: boolean;
  born: React.MutableRefObject<number>;
  wall: string;
  pack: PackId;
  index: number;
  onHover(on: boolean): void;
  onClick(): void;
}

function Floor({ dept, level, state, selected, hovered, riseDelay, activity, animate, born, wall, pack, index, onHover, onClick }: FloorProps) {
  const ref = useRef<THREE.Group>(null);
  const { invalidate } = useThree();
  const y = level * FLOOR_H;
  const isBoard = dept.id === "board";

  useFrame((_, delta) => {
    if (!ref.current) return;
    // The chosen floor slides out toward the owner like a drawer, and back in when left.
    const out = selected ? 0.55 : hovered ? 0.12 : 0;
    const z = ref.current.position.z;
    if (!animate) ref.current.position.z = out;
    else if (Math.abs(out - z) > 0.002) {
      ref.current.position.z = z + (out - z) * Math.min(1, delta * 7);
      invalidate();
    } else ref.current.position.z = out;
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

  const wallColor = useMemo(() => (selected || hovered ? C.dawn : new THREE.Color(wall)), [selected, hovered, wall]);
  const waiting = state === "waiting";
  const lit = state !== "resting" && state !== "paused";

  return (
    <group
      ref={ref}
      position-y={y}
      userData={{ floorId: dept.id }}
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
      {isBoard ? (
        <BoardFloor w={W} d={D} />
      ) : (
        <AgentFloor
          id={dept.id}
          state={state}
          who={activity?.who ?? dept.lead}
          status={activity?.status ?? state}
          activity={activity?.text ?? ""}
          // The card shows for the floor in focus, and wherever an agent is busy or needs the owner.
          showBubble={!!activity && (selected || hovered || state === "working" || state === "waiting" || state === "blocked")}
          animate={animate}
          w={W}
          d={D}
        />
      )}
      {!isBoard && dept.id !== "ceo" && <IndustryCorner pack={pack} index={index} w={W} d={D} />}
    </group>
  );
}

/** The roof carries one small flag per real milestone: the building grows with the company. */
function Roof({ level, flags, color }: { level: number; flags: number; color: string }) {
  const y = level * FLOOR_H + 0.16;
  const n = Math.min(flags, 10);
  return (
    <group>
      <mesh position={[0, level * FLOOR_H + 0.08, 0]} castShadow>
        <boxGeometry args={[W + 0.2, 0.16, D + 0.2]} />
        <meshStandardMaterial color={color} roughness={0.9} />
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
