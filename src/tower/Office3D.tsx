// The furnished floor: game-style CC0 furniture (KayKit, Kenney) bundled in
// public/models, and one small person per agent drawn from rounded shapes.
//
// Every pose and screen comes from the agent's real state (PRD T4, T7):
// typing only while a real AI request runs, a raised hand only while a draft
// waits for the owner. Idle agents stay still so the app costs nothing at rest.

import { useFrame, useLoader } from "@react-three/fiber";
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { AgentState } from "../store";

const BASE = `${import.meta.env.BASE_URL}models/`;
const url = (name: string) => (name.endsWith(".glb") ? `${BASE}kenney/${name}` : `${BASE}kaykit/${name}.gltf`);

export const STATE_COLOR: Record<AgentState, string> = {
  working: "#4C8DF6",
  waiting: "#EC6B2D",
  blocked: "#D8473F",
  done: "#3FA796",
  resting: "#8A97A8",
  paused: "#8A97A8",
};

// ---------------------------------------------------------------- models

/** A bundled model, cloned per use, casting soft shadows. */
export function Model({ name, ...props }: { name: string } & React.ComponentProps<"group">) {
  const gltf = useLoader(GLTFLoader, url(name));
  const obj = useMemo(() => {
    const c = gltf.scene.clone(true);
    c.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return c;
  }, [gltf]);
  return (
    <group {...props}>
      <primitive object={obj} />
    </group>
  );
}

/** Furniture appears once loaded; if a file is missing the floor simply stays plain. */
export function Furnish({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return (
    <Guard fallback={fallback}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </Guard>
  );
}

class Guard extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

// ---------------------------------------------------------------- looks

/** A stable look per floor: outfit, hair and skin picked from the id, never random. */
function lookFor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const shirts = ["#3E7CB1", "#E0A64B", "#4E9A7A", "#C8553D", "#5B6C8F", "#D98E73", "#2F8F9D", "#9C6B4E", "#6D8F3E", "#C47A9A"];
  const hair = ["#2B1D16", "#5A3A22", "#8C5A2B", "#1E1E24", "#B78A4E", "#6B4A3A"];
  const skin = ["#F1C9A5", "#D9A27B", "#B57A55", "#8D5A3B", "#F5D7BE", "#C68E68"];
  return { shirt: shirts[h % shirts.length], hair: hair[(h >>> 4) % hair.length], skin: skin[(h >>> 8) % skin.length], long: ((h >>> 12) & 1) === 1 };
}

// ---------------------------------------------------------------- person

interface PersonProps {
  id: string;
  state: AgentState;
  /** "desk" sits facing the screen; "couch" relaxes facing the room. */
  seat: "desk" | "couch";
  animate: boolean;
}

/** One agent: rounded body, small human details, no robot face (PRD 9.4). */
function Person({ id, state, seat, animate }: PersonProps) {
  const look = useMemo(() => lookFor(id), [id]);
  const root = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const t = animate ? clock.elapsedTime : 0;
    const l = armL.current;
    const r = armR.current;
    if (!l || !r || !head.current || !torso.current) return;
    head.current.rotation.set(0, 0, 0);
    torso.current.rotation.set(0, 0, 0);
    l.rotation.set(0.35, 0, 0.12);
    r.rotation.set(0.35, 0, -0.12);
    if (seat === "couch") {
      // Leaning back with a mug in the right hand.
      torso.current.rotation.x = 0.22;
      r.rotation.set(1.25, 0, -0.35);
      return;
    }
    switch (state) {
      case "working": {
        // Typing: short alternating strokes, a small nod at the screen.
        l.rotation.set(1.18 + Math.sin(t * 17) * 0.09, 0, 0.18);
        r.rotation.set(1.18 + Math.sin(t * 17 + Math.PI) * 0.09, 0, -0.18);
        head.current.rotation.x = 0.12 + Math.sin(t * 2.1) * 0.04;
        torso.current.rotation.x = -0.08;
        break;
      }
      case "waiting": {
        // A raised hand toward the owner, turned to the room.
        r.rotation.set(2.85, 0, -0.25 + Math.sin(t * 4) * 0.28);
        l.rotation.set(1.1, 0, 0.18);
        head.current.rotation.y = 0.7;
        torso.current.rotation.y = 0.25;
        break;
      }
      case "blocked": {
        // Hands on the head, a slow shake: stuck, and saying so.
        l.rotation.set(2.55, 0, 0.75);
        r.rotation.set(2.55, 0, -0.75);
        head.current.rotation.z = Math.sin(t * 1.6) * 0.14;
        head.current.rotation.x = 0.1;
        break;
      }
      case "done": {
        // Leaning back after the work is filed.
        torso.current.rotation.x = 0.18;
        l.rotation.set(0.55, 0, 0.28);
        r.rotation.set(0.55, 0, -0.28);
        head.current.rotation.x = -0.1;
        break;
      }
      default:
        break;
    }
    if (root.current) root.current.position.y = state === "working" ? Math.abs(Math.sin(t * 2.1)) * 0.004 : 0;
  });

  const skin = <meshStandardMaterial color={look.skin} roughness={0.7} />;
  const shirt = <meshStandardMaterial color={look.shirt} roughness={0.8} />;
  const pants = <meshStandardMaterial color="#2E3646" roughness={0.9} />;
  const hair = <meshStandardMaterial color={look.hair} roughness={0.9} />;

  return (
    <group ref={root} rotation-y={seat === "couch" ? Math.PI : 0}>
      {/* Legs: thighs on the seat, shins down to the floor. */}
      {[-0.055, 0.055].map((x) => (
        <group key={x}>
          <mesh position={[x, 0.03, -0.08]} rotation-x={Math.PI / 2} castShadow>
            <capsuleGeometry args={[0.038, 0.12, 4, 8]} />
            {pants}
          </mesh>
          <mesh position={[x, -0.1, -0.17]} castShadow>
            <capsuleGeometry args={[0.034, 0.18, 4, 8]} />
            {pants}
          </mesh>
          <mesh position={[x, -0.215, -0.2]} castShadow>
            <boxGeometry args={[0.07, 0.04, 0.11]} />
            <meshStandardMaterial color="#1F2530" />
          </mesh>
        </group>
      ))}
      <group ref={torso}>
        <mesh position={[0, 0.17, 0]} castShadow>
          <capsuleGeometry args={[0.09, 0.14, 6, 12]} />
          {shirt}
        </mesh>
        {/* Arms hang from the shoulders and swing from there. */}
        <group ref={armL} position={[-0.115, 0.27, 0]}>
          <mesh position={[0, -0.09, 0]} castShadow>
            <capsuleGeometry args={[0.032, 0.12, 4, 8]} />
            {shirt}
          </mesh>
          <mesh position={[0, -0.18, 0]}>
            <sphereGeometry args={[0.034, 10, 8]} />
            {skin}
          </mesh>
        </group>
        <group ref={armR} position={[0.115, 0.27, 0]}>
          <mesh position={[0, -0.09, 0]} castShadow>
            <capsuleGeometry args={[0.032, 0.12, 4, 8]} />
            {shirt}
          </mesh>
          <mesh position={[0, -0.18, 0]}>
            <sphereGeometry args={[0.034, 10, 8]} />
            {skin}
          </mesh>
          {seat === "couch" && (
            <mesh position={[0, -0.2, -0.03]}>
              <cylinderGeometry args={[0.035, 0.03, 0.07, 12]} />
              <meshStandardMaterial color="#F3F6F7" />
            </mesh>
          )}
        </group>
        <group ref={head} position={[0, 0.36, 0]}>
          <mesh castShadow>
            <sphereGeometry args={[0.1, 18, 14]} />
            {skin}
          </mesh>
          {/* Hair covers the top and back; the face looks toward -z. */}
          <mesh position={[0, 0.03, 0.018]} scale={[1.06, 0.82, 1.04]}>
            <sphereGeometry args={[0.1, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
            {hair}
          </mesh>
          {look.long && (
            <mesh position={[0, -0.04, 0.06]}>
              <boxGeometry args={[0.17, 0.12, 0.06]} />
              {hair}
            </mesh>
          )}
          {[-0.034, 0.034].map((x) => (
            <mesh key={x} position={[x, 0.0, -0.094]}>
              <sphereGeometry args={[0.011, 8, 6]} />
              <meshBasicMaterial color="#1B1F27" />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------- canvas textures

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** The monitor shows what the agent is doing, drawn live while it works. */
function drawScreen(g: CanvasRenderingContext2D, state: AgentState, t: number) {
  const w = g.canvas.width;
  const h = g.canvas.height;
  const off = state === "resting" || state === "paused";
  g.fillStyle = off ? "#121A26" : "#1B2B40";
  g.fillRect(0, 0, w, h);
  if (off) {
    g.fillStyle = "#2A3A50";
    g.beginPath();
    g.arc(w / 2, h / 2, 6, 0, Math.PI * 2);
    g.fill();
    return;
  }
  // A document window.
  g.fillStyle = "#F3F6F7";
  roundRect(g, 14, 12, w - 28, h - 24, 8);
  g.fill();
  g.fillStyle = "#D5DCE3";
  g.fillRect(14, 12, w - 28, 14);
  const widths = [0.82, 0.64, 0.9, 0.48, 0.76, 0.58];
  let shown = widths.length;
  if (state === "working") {
    // Lines appear one by one, then the page starts again.
    const step = Math.floor(t * 3) % (widths.length + 3);
    shown = Math.min(widths.length, step);
  }
  widths.slice(0, shown).forEach((f, i) => {
    g.fillStyle = i === 0 ? "#22324A" : "#8592A3";
    g.fillRect(26, 36 + i * 13, (w - 52) * f, 6);
  });
  if (state === "working" && shown < widths.length && Math.floor(t * 4) % 2 === 0) {
    g.fillStyle = "#4C8DF6";
    g.fillRect(26, 36 + shown * 13, 4, 8);
  }
  const badge = (color: string, glyph: (cx: number, cy: number) => void) => {
    const cx = w - 34;
    const cy = h - 32;
    g.fillStyle = color;
    g.beginPath();
    g.arc(cx, cy, 15, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#FFFFFF";
    g.fillStyle = "#FFFFFF";
    g.lineWidth = 4;
    g.lineCap = "round";
    glyph(cx, cy);
  };
  if (state === "waiting")
    badge(STATE_COLOR.waiting, (cx, cy) => {
      g.beginPath();
      g.moveTo(cx, cy - 8);
      g.lineTo(cx, cy + 2);
      g.stroke();
      g.beginPath();
      g.arc(cx, cy + 8, 2.2, 0, Math.PI * 2);
      g.fill();
    });
  if (state === "blocked")
    badge(STATE_COLOR.blocked, (cx, cy) => {
      g.beginPath();
      g.moveTo(cx - 6, cy - 6);
      g.lineTo(cx + 6, cy + 6);
      g.moveTo(cx + 6, cy - 6);
      g.lineTo(cx - 6, cy + 6);
      g.stroke();
    });
  if (state === "done")
    badge(STATE_COLOR.done, (cx, cy) => {
      g.beginPath();
      g.moveTo(cx - 7, cy);
      g.lineTo(cx - 2, cy + 6);
      g.lineTo(cx + 8, cy - 6);
      g.stroke();
    });
}

function useCanvasTexture(width: number, height: number) {
  return useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { canvas, g: canvas.getContext("2d") as CanvasRenderingContext2D, tex };
  }, [width, height]);
}

function Monitor({ state, animate }: { state: AgentState; animate: boolean }) {
  const { g, tex } = useCanvasTexture(256, 160);
  const last = useRef(-1);
  useEffect(() => {
    drawScreen(g, state, 99);
    tex.needsUpdate = true;
    last.current = -1;
  }, [g, tex, state]);
  useEffect(() => () => tex.dispose(), [tex]);
  useFrame(({ clock }) => {
    if (!animate || state !== "working") return;
    const tick = Math.floor(clock.elapsedTime * 8);
    if (tick === last.current) return;
    last.current = tick;
    drawScreen(g, state, clock.elapsedTime);
    tex.needsUpdate = true;
  });
  return (
    <group position={[0, 0.44, -0.2]}>
      <mesh position={[0, 0.02, 0]}>
        <boxGeometry args={[0.14, 0.012, 0.09]} />
        <meshStandardMaterial color="#3A4352" />
      </mesh>
      <mesh position={[0, 0.08, 0]}>
        <boxGeometry args={[0.03, 0.12, 0.02]} />
        <meshStandardMaterial color="#3A4352" />
      </mesh>
      <mesh position={[0, 0.25, 0]} castShadow>
        <boxGeometry args={[0.46, 0.3, 0.025]} />
        <meshStandardMaterial color="#2A313C" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.25, 0.0135]}>
        <planeGeometry args={[0.43, 0.27]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- bubble

/** A speech-bubble card above the agent: who, state, and what exactly it is doing. */
export function Bubble({ who, status, state, activity, y, visible }: { who: string; status: string; state: AgentState; activity: string; y: number; visible: boolean }) {
  const { g, canvas, tex } = useCanvasTexture(640, 168);
  useEffect(() => {
    const w = canvas.width;
    g.clearRect(0, 0, w, canvas.height);
    g.shadowColor = "rgba(15,23,36,0.28)";
    g.shadowBlur = 14;
    g.shadowOffsetY = 4;
    g.fillStyle = "rgba(255,255,255,0.97)";
    roundRect(g, 10, 8, w - 20, 128, 22);
    g.fill();
    // The tail points down to the agent.
    g.beginPath();
    g.moveTo(w / 2 - 14, 134);
    g.lineTo(w / 2, 156);
    g.lineTo(w / 2 + 14, 134);
    g.fill();
    g.shadowColor = "transparent";
    const color = STATE_COLOR[state];
    g.fillStyle = color;
    g.beginPath();
    g.arc(44, 46, 11, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#0F1724";
    g.font = "600 30px Inter, 'Segoe UI', system-ui, sans-serif";
    g.textBaseline = "middle";
    const fit = (text: string, max: number) => {
      if (g.measureText(text).width <= max) return text;
      let s = text;
      while (s.length > 1 && g.measureText(`${s}…`).width > max) s = s.slice(0, -1);
      return `${s.trimEnd()}…`;
    };
    // Status pill on the right, name on the left.
    g.font = "600 24px Inter, 'Segoe UI', system-ui, sans-serif";
    const pill = fit(status, 230);
    const pw = g.measureText(pill).width + 30;
    g.fillStyle = `${color}22`;
    roundRect(g, w - 30 - pw, 28, pw, 38, 19);
    g.fill();
    g.fillStyle = state === "resting" || state === "paused" ? "#4A5566" : color;
    g.fillText(pill, w - 30 - pw + 15, 48);
    g.fillStyle = "#0F1724";
    g.font = "700 30px Inter, 'Segoe UI', system-ui, sans-serif";
    g.fillText(fit(who, w - 120 - pw), 66, 47);
    g.fillStyle = "#3D4757";
    g.font = "500 26px Inter, 'Segoe UI', system-ui, sans-serif";
    g.fillText(fit(activity, w - 64), 32, 100);
    tex.needsUpdate = true;
  }, [g, canvas, tex, who, status, state, activity]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <sprite position={[0, y, 0]} scale={[2.3, 0.6, 1]} visible={visible} renderOrder={20}>
      <spriteMaterial map={tex} transparent depthTest={false} depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

/** A small game-style marker over the head so the state reads at a glance from afar. */
function HeadMarker({ state, animate }: { state: AgentState; animate: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = animate ? clock.elapsedTime : 0;
    ref.current.position.y = 0.72 + (state === "waiting" ? Math.sin(t * 3) * 0.03 : 0);
    ref.current.rotation.y = state === "waiting" ? t * 1.4 : 0;
    ref.current.children.forEach((c, i) => {
      if (state === "working") c.position.y = Math.max(0, Math.sin(t * 6 - i * 0.9)) * 0.04;
    });
  });
  if (state === "resting" || state === "paused") return null;
  const color = STATE_COLOR[state];
  return (
    <group ref={ref} position={[0, 0.72, 0]}>
      {state === "working" &&
        [-0.06, 0, 0.06].map((x) => (
          <mesh key={x} position={[x, 0, 0]}>
            <sphereGeometry args={[0.022, 10, 8]} />
            <meshBasicMaterial color={color} />
          </mesh>
        ))}
      {state === "waiting" && (
        <mesh scale={[0.7, 1, 0.7]}>
          <octahedronGeometry args={[0.07, 0]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.7} flatShading />
        </mesh>
      )}
      {state === "blocked" && (
        <mesh>
          <sphereGeometry args={[0.055, 16, 12]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} />
        </mesh>
      )}
      {state === "done" && (
        <mesh rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.05, 0.016, 8, 20]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
        </mesh>
      )}
    </group>
  );
}

// ---------------------------------------------------------------- the floor

export interface AgentFloorProps {
  id: string;
  state: AgentState;
  who: string;
  status: string;
  activity: string;
  showBubble: boolean;
  animate: boolean;
  /** Real width/depth of the floor, to place things along the walls. */
  w: number;
  d: number;
}

const SEAT = 0.25;
const DESK = { x: -1.3, z: 0.1, turn: 1.2 };
const COUCH = { x: 1.75, z: 0.55 };

/** An agent's floor: desk, screen, lamp, mug, shelf, a couch for breaks. */
export function AgentFloor({ id, state, who, status, activity, showBubble, animate, w, d }: AgentFloorProps) {
  const atCouch = state === "resting";
  const away = state === "paused";
  // The card floats over the person: at the desk, or on the couch.
  const spot = atCouch
    ? { x: COUCH.x + 0.15, y: 0.2, z: COUCH.z }
    : { x: DESK.x + Math.sin(DESK.turn) * 0.38, y: SEAT, z: DESK.z + Math.cos(DESK.turn) * 0.38 };
  return (
    <group position-y={0.12}>
      {/* The workstation, turned so both the person and the screen face the room. */}
      <group position={[DESK.x, 0, DESK.z]} rotation-y={DESK.turn}>
        <Furnish>
          <Model name="rug_rectangle_A" position={[0, 0, 0.1]} scale={[0.42, 1, 0.42]} />
          <Model name="table_medium" position={[0, 0, -0.18]} scale={[0.42, 0.44, 0.27]} />
          <Model name="chair_A" position={[0, 0, away ? 0.62 : 0.4]} rotation-y={away ? 0.5 : 0} scale={0.42} />
          <Model name="lamp_table" position={[-0.32, 0.44, -0.3]} scale={0.2} />
          <Model name="mug_full" position={[0.3, 0.47, -0.05]} scale={0.1} rotation-y={-0.6} />
        </Furnish>
        <Monitor state={state} animate={animate} />
        {/* Keyboard and an open notebook: small human details. */}
        <mesh position={[0, 0.448, -0.02]}>
          <boxGeometry args={[0.28, 0.012, 0.09]} />
          <meshStandardMaterial color="#D9DEE3" />
        </mesh>
        <mesh position={[-0.27, 0.447, 0.02]} rotation-y={0.25}>
          <boxGeometry args={[0.16, 0.01, 0.12]} />
          <meshStandardMaterial color="#F7F3EA" />
        </mesh>
        {!atCouch && !away && (
          <group position={[0, SEAT, 0.38]}>
            <Person id={id} state={state} seat="desk" animate={animate} />
            <HeadMarker state={state} animate={animate} />
          </group>
        )}
      </group>

      {/* The break corner: where a resting agent sits with a coffee. */}
      <group position={[COUCH.x, 0, COUCH.z]}>
        <Furnish>
          <Model name="couch_pillows" position={[0, 0, -0.15]} scale={0.36} />
          <Model name="table_low" position={[0, 0, 0.45]} scale={0.3} />
        </Furnish>
        {atCouch && (
          <group position={[0.15, 0.2, -0.05]}>
            <Person id={id} state={state} seat="couch" animate={false} />
          </group>
        )}
      </group>

      <Furnish>
        <Model name="shelf_B_small_decorated" position={[0.2, 0.5, -d / 2 + 0.12]} scale={0.5} />
        <Model name="cactus_medium_A" position={[w / 2 - 0.45, 0, -d / 2 + 0.45]} scale={0.42} />
        <Model name="lamp_standing" position={[-w / 2 + 0.4, 0, -d / 2 + 0.4]} scale={0.38} />
        <Model name="pictureframe_standing_A" position={[0.05, 0.955, -d / 2 + 0.26]} scale={0.3} />
      </Furnish>

      <group position={[spot.x, spot.y, spot.z]}>
        <Bubble who={who} status={status} state={state} activity={activity} y={1.05 - spot.y + 0.12} visible={showBubble} />
      </group>
    </group>
  );
}

/** The board room: a long table, chairs, an open notebook. The owner's floor. */
export function BoardFloor({ w, d }: { w: number; d: number }) {
  return (
    <group position-y={0.12}>
      <Furnish>
        <Model name="rug_rectangle_A" position={[-0.4, 0, 0.2]} scale={[0.75, 1, 0.65]} />
        <Model name="table_medium_long" position={[-0.4, 0, 0.2]} scale={[0.6, 0.44, 0.36]} />
        {[-1.1, -0.4, 0.3].flatMap((x) => [
          <Model key={`a${x}`} name="chair_B" position={[x, 0, -0.42]} scale={0.42} />,
          <Model key={`b${x}`} name="chair_B" position={[x, 0, 0.82]} rotation-y={Math.PI} scale={0.42} />,
        ])}
        <Model name="book_set" position={[-0.1, 0.5, 0.15]} scale={0.18} rotation-y={0.4} />
        <Model name="mug_full" position={[-0.9, 0.47, 0.3]} scale={0.1} />
        <Model name="cabinet_small_decorated" position={[w / 2 - 0.6, 0, -d / 2 + 0.45]} scale={0.45} />
        <Model name="cactus_small_A" position={[-w / 2 + 0.45, 0, -d / 2 + 0.45]} scale={0.6} />
      </Furnish>
      <mesh position={[-0.6, 0.447, 0.3]} rotation-y={0.3}>
        <boxGeometry args={[0.3, 0.01, 0.2]} />
        <meshStandardMaterial color="#F7F3EA" />
      </mesh>
    </group>
  );
}

/** A few CC0 trees and a fountain around the building, so it stands somewhere. */
export function Plaza() {
  const trees: [string, number, number, number][] = [
    ["grass-trees-tall.glb", -6.2, 2.5, 1.8],
    ["grass-trees.glb", 6.4, 1.8, 1.6],
    ["grass-trees-tall.glb", 5.6, -3.2, 1.9],
    ["grass-trees.glb", -5.8, -3.6, 1.7],
    ["grass-trees.glb", -8.4, -0.6, 1.5],
    ["grass-trees-tall.glb", 8.6, 0.6, 1.6],
  ];
  return (
    <Furnish>
      {trees.map(([name, x, z, s], i) => (
        <Model key={i} name={name} position={[x, 0, z]} scale={s} rotation-y={i * 1.3} />
      ))}
      <Model name="pavement-fountain.glb" position={[0, 0, 5.2]} scale={1.6} />
    </Furnish>
  );
}

const PRELOAD = ["table_medium", "chair_A", "lamp_table", "mug_full", "rug_rectangle_A", "couch_pillows", "table_low", "shelf_B_small_decorated", "cactus_medium_A", "lamp_standing", "pictureframe_standing_A"];
export function preloadModels() {
  for (const n of PRELOAD) useLoader.preload(GLTFLoader, url(n));
}
