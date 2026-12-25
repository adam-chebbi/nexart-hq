// Procedural props, so no extra downloads: the pieces that make a room look
// like the owner's trade (PRD T10), the season outside (T15) and the sign
// over the door. Simple shapes in the same soft style as the CC0 furniture.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Season } from "../domain/decor";
import type { PackId } from "../domain/types";

type V3 = [number, number, number];

function Box({ p, s, c, e, r }: { p: V3; s: V3; c: string; e?: string; r?: V3 }) {
  return (
    <mesh position={p} rotation={r} castShadow receiveShadow>
      <boxGeometry args={s} />
      <meshStandardMaterial color={c} emissive={e ?? "#000000"} emissiveIntensity={e ? 0.6 : 0} roughness={0.75} />
    </mesh>
  );
}

function Cyl({ p, r, h, c, top }: { p: V3; r: number; h: number; c: string; top?: number }) {
  return (
    <mesh position={p} castShadow>
      <cylinderGeometry args={[top ?? r, r, h, 16]} />
      <meshStandardMaterial color={c} roughness={0.7} />
    </mesh>
  );
}

/** A bakery oven with a warm window and a counter with bread. */
function Oven() {
  return (
    <group>
      <Box p={[0, 0.32, 0]} s={[0.62, 0.64, 0.5]} c="#C8693E" />
      <Box p={[0, 0.34, 0.255]} s={[0.36, 0.2, 0.01]} c="#3A2318" e="#FF9A3C" />
      <Cyl p={[0.2, 0.8, -0.1]} r={0.06} h={0.34} c="#7E8A96" />
      <Box p={[0.75, 0.25, 0.05]} s={[0.6, 0.5, 0.36]} c="#E9DCC6" />
      {[-0.15, 0, 0.15].map((x) => (
        <mesh key={x} position={[0.75 + x, 0.53, 0.05]} rotation-z={Math.PI / 2} scale={[1, 1.6, 1]}>
          <capsuleGeometry args={[0.035, 0.08, 4, 8]} />
          <meshStandardMaterial color="#D9A15A" />
        </mesh>
      ))}
    </group>
  );
}

/** Parcels ready to ship and a small scale. */
function Parcels() {
  const boxes: [V3, V3][] = [
    [[0, 0.13, 0], [0.34, 0.26, 0.3]],
    [[0.36, 0.1, 0.04], [0.28, 0.2, 0.26]],
    [[0.12, 0.36, 0.02], [0.26, 0.2, 0.22]],
    [[0.66, 0.08, -0.04], [0.22, 0.16, 0.2]],
  ];
  return (
    <group>
      {boxes.map(([p, s], i) => (
        <group key={i}>
          <Box p={p} s={s} c={i % 2 ? "#C9A27A" : "#B98D63"} />
          <Box p={[p[0], p[1] + s[1] / 2 + 0.002, p[2]]} s={[0.04, 0.004, s[2] + 0.002]} c="#E8D9A8" />
        </group>
      ))}
      <Box p={[-0.42, 0.05, 0.05]} s={[0.26, 0.1, 0.22]} c="#4F5B66" />
      <Box p={[-0.42, 0.105, 0.05]} s={[0.22, 0.01, 0.18]} c="#C9D1D6" />
    </group>
  );
}

/** A care chair facing a mirror, and a reception desk. */
function Salon() {
  return (
    <group>
      <Cyl p={[0, 0.1, 0]} r={0.12} h={0.2} c="#8C97A3" />
      <Box p={[0, 0.27, 0]} s={[0.36, 0.1, 0.36]} c="#E7A9A0" />
      <Box p={[0, 0.48, -0.16]} s={[0.36, 0.36, 0.08]} c="#E7A9A0" />
      <Box p={[0, 0.7, -0.45]} s={[0.42, 0.56, 0.03]} c="#DDE8F0" e="#9FC2DA" />
      <Box p={[0.8, 0.25, 0.1]} s={[0.55, 0.5, 0.3]} c="#F2EAE2" />
      <Cyl p={[0.95, 0.56, 0.1]} r={0.05} h={0.12} c="#7AA88A" />
    </group>
  );
}

/** An easel with a canvas, and a camera on a tripod. */
function Studio() {
  return (
    <group>
      {[-0.12, 0.12].map((x) => (
        <Box key={x} p={[x, 0.45, 0]} s={[0.03, 0.9, 0.03]} c="#9A7A55" r={[0.12, 0, x > 0 ? -0.1 : 0.1]} />
      ))}
      <Box p={[0, 0.62, 0.05]} s={[0.42, 0.32, 0.02]} c="#FBF7EE" />
      <Box p={[-0.05, 0.64, 0.062]} s={[0.18, 0.12, 0.004]} c="#6FA3C7" />
      <Box p={[0.08, 0.58, 0.062]} s={[0.12, 0.1, 0.004]} c="#E6A85C" />
      {[0, 2.1, 4.2].map((a) => (
        <Box key={a} p={[0.72 + Math.sin(a) * 0.08, 0.3, Math.cos(a) * 0.08]} s={[0.02, 0.62, 0.02]} c="#2F3640" r={[Math.cos(a) * 0.22, 0, -Math.sin(a) * 0.22]} />
      ))}
      <Box p={[0.72, 0.66, 0]} s={[0.16, 0.11, 0.1]} c="#2F3640" />
      <Cyl p={[0.72, 0.66, 0.08]} r={0.035} h={0.06} c="#1C2228" />
    </group>
  );
}

/** A whiteboard with sticky notes: the agency or project room. */
function Whiteboard() {
  const notes = ["#F6D365", "#9ED2C6", "#F4A6A6", "#A8C5F0", "#F6D365", "#9ED2C6"];
  return (
    <group>
      {[-0.42, 0.42].map((x) => (
        <Box key={x} p={[x, 0.42, 0]} s={[0.03, 0.84, 0.03]} c="#8C97A3" />
      ))}
      <Box p={[0, 0.6, 0.02]} s={[0.9, 0.48, 0.02]} c="#FAFBFC" />
      {notes.map((c, i) => (
        <Box key={i} p={[-0.3 + (i % 3) * 0.3, 0.7 - Math.floor(i / 3) * 0.18, 0.035]} s={[0.1, 0.1, 0.004]} c={c} r={[0, 0, (i % 2 ? 1 : -1) * 0.06]} />
      ))}
    </group>
  );
}

/** A small server rack with status lights. */
function Rack() {
  return (
    <group>
      <Box p={[0, 0.42, 0]} s={[0.36, 0.84, 0.36]} c="#2B323B" />
      {[0, 1, 2, 3, 4].map((i) => (
        <group key={i}>
          <Box p={[0, 0.16 + i * 0.15, 0.181]} s={[0.3, 0.1, 0.004]} c="#39424D" />
          <Box p={[0.11, 0.16 + i * 0.15, 0.185]} s={[0.025, 0.025, 0.004]} c="#58D68D" e={i % 3 ? "#58D68D" : "#F5B041"} />
        </group>
      ))}
      <Whiteboard />
    </group>
  );
}

const ROOMS: Record<PackId, (() => React.ReactElement)[]> = {
  "shop-local": [Oven, Parcels],
  "shop-online": [Parcels, Whiteboard],
  beauty: [Salon, Whiteboard],
  freelancer: [Studio, Whiteboard],
  agency: [Whiteboard, Studio],
  software: [Rack, Whiteboard],
  custom: [Whiteboard, Parcels],
};

/**
 * The trade corner of a floor (PRD T10). The first piece goes to the floor
 * closest to the customers; the others alternate so floors don't look alike.
 */
export function IndustryCorner({ pack, index, w, d }: { pack: PackId; index: number; w: number; d: number }) {
  const list = ROOMS[pack] ?? ROOMS.custom;
  const Piece = list[index % list.length];
  return (
    <group position={[w / 2 - 1.55, 0.12, -d / 2 + 0.75]} rotation-y={-0.25} scale={1.15}>
      <Piece />
    </group>
  );
}

/** Snow on the roof, leaves or flowers on the ground: the season outside (PRD T15). */
export function SeasonDecor({ season, roofY, w, d }: { season: Exclude<Season, "auto">; roofY: number; w: number; d: number }) {
  const spots = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ a: i * 2.399, r: 5 + ((i * 37) % 100) / 18 })), []);
  if (season === "none") return null;
  if (season === "winter")
    return (
      <group>
        <Box p={[0, roofY + 0.2, 0]} s={[w + 0.25, 0.08, d + 0.25]} c="#F4F8FB" />
        {spots.map((s, i) => (
          <mesh key={i} position={[Math.cos(s.a) * s.r, 0.02, Math.sin(s.a) * s.r]} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.5 + (i % 4) * 0.2, 14]} />
            <meshStandardMaterial color="#EEF3F7" roughness={1} />
          </mesh>
        ))}
      </group>
    );
  const colors = season === "autumn" ? ["#D9822B", "#C0392B", "#E0A526"] : season === "spring" ? ["#F4A6C6", "#FFFFFF", "#F6D365"] : ["#58B368", "#F6D365", "#5DADE2"];
  return (
    <group>
      {spots.map((s, i) => (
        <mesh key={i} position={[Math.cos(s.a) * s.r, 0.05, Math.sin(s.a) * s.r]} castShadow>
          <sphereGeometry args={[season === "autumn" ? 0.12 : 0.08, 8, 6]} />
          <meshStandardMaterial color={colors[i % colors.length]} roughness={0.9} />
        </mesh>
      ))}
      {season === "summer" && (
        <group position={[-3.4, 0, 3.6]}>
          <Cyl p={[0, 0.6, 0]} r={0.025} h={1.2} c="#E6E6E6" />
          <mesh position={[0, 1.2, 0]} castShadow>
            <coneGeometry args={[0.7, 0.3, 12]} />
            <meshStandardMaterial color="#F5B041" />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Planters by the door, when plants are on. */
export function Planters({ d }: { d: number }) {
  return (
    <group>
      {[-2.2, 2.2].map((x) => (
        <group key={x} position={[x, 0, d / 2 + 0.6]}>
          <Box p={[0, 0.18, 0]} s={[0.5, 0.36, 0.5]} c="#B7A28A" />
          <mesh position={[0, 0.55, 0]} castShadow>
            <sphereGeometry args={[0.32, 12, 10]} />
            <meshStandardMaterial color="#5E9E6E" roughness={0.9} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** The company name on a sign over the building (canvas texture, no font files). */
export function NameSign({ text, y, d }: { text: string; y: number; d: number }) {
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 192;
    const g = c.getContext("2d");
    if (g) {
      g.fillStyle = "#1C2430";
      g.beginPath();
      g.roundRect(8, 8, 1008, 176, 36);
      g.fill();
      g.fillStyle = "#F7F3EA";
      let size = 96;
      g.font = `600 ${size}px system-ui, sans-serif`;
      while (g.measureText(text).width > 920 && size > 36) {
        size -= 4;
        g.font = `600 ${size}px system-ui, sans-serif`;
      }
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, 512, 100);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }, [text]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <group position={[0, y + 0.55, d / 2 - 0.2]}>
      {[-1.6, 1.6].map((x) => (
        <Box key={x} p={[x, -0.25, -0.05]} s={[0.05, 0.5, 0.05]} c="#5D6878" />
      ))}
      <mesh>
        <planeGeometry args={[4, 0.75]} />
        <meshStandardMaterial map={texture} transparent side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}
