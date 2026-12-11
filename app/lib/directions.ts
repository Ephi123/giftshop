// Turn-by-turn steps for the delivery map. Works on the answer of an OSRM routing
// server: where each turn is along the road, and how far along the driver is.

export type Point = { latitude: number; longitude: number };
type LatLng = [number, number];

type OsrmStep = {
  distance: number;
  name?: string;
  maneuver: { type: string; modifier?: string; exit?: number };
};
export type OsrmRoute = {
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] };
  legs?: { steps?: OsrmStep[] }[];
};

export type Turn = { at: number; icon: string; text: string };
export type RoadRoute = {
  line: LatLng[];
  /** Meters from the start to each point of the line. */
  along: number[];
  meters: number;
  seconds: number;
  turns: Turn[];
};
export type Progress = { at: number; offRoute: number };

const METERS_PER_DEGREE = 111_320;

const sides: Record<string, { icon: string; turn: string; keep: string }> = {
  "uturn": { icon: "↶", turn: "Make a U-turn", keep: "Make a U-turn" },
  "sharp right": { icon: "↘", turn: "Turn sharp right", keep: "Keep right" },
  "right": { icon: "→", turn: "Turn right", keep: "Keep right" },
  "slight right": { icon: "↗", turn: "Turn slightly right", keep: "Keep right" },
  "straight": { icon: "↑", turn: "Go straight", keep: "Go straight" },
  "slight left": { icon: "↖", turn: "Turn slightly left", keep: "Keep left" },
  "left": { icon: "←", turn: "Turn left", keep: "Keep left" },
  "sharp left": { icon: "↙", turn: "Turn sharp left", keep: "Keep left" },
};

const ordinal = (value: number) => {
  const tens = value % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ["th", "st", "nd", "rd"][value % 10] ?? "th";
  return `${value}${suffix}`;
};

function describe(step: OsrmStep): { icon: string; text: string } | null {
  const { type, modifier = "straight", exit } = step.maneuver;
  const side = sides[modifier] ?? sides.straight;
  const onto = step.name ? ` onto ${step.name}` : "";
  switch (type) {
    case "arrive":
      return {
        icon: "⚑",
        text: modifier.includes("left") ? "The address is on your left"
          : modifier.includes("right") ? "The address is on your right" : "Arrive at the address",
      };
    case "roundabout":
    case "rotary":
      return { icon: "↻", text: `At the roundabout, ${exit ? `take the ${ordinal(exit)} exit` : "go around"}${onto}` };
    case "roundabout turn":
      return { icon: "↻", text: `At the roundabout, ${side.turn.toLowerCase()}${onto}` };
    case "fork":
    case "merge":
    case "on ramp":
    case "off ramp":
      return { icon: side.icon, text: `${side.keep}${onto}` };
    // Nothing for the driver to do: the start, leaving a roundabout already
    // announced, or a road that only changes its name.
    case "depart":
    case "exit roundabout":
    case "exit rotary":
    case "notification":
      return null;
    default:
      if (modifier === "straight" && (type === "new name" || type === "continue")) return null;
      return { icon: side.icon, text: `${side.turn}${onto}` };
  }
}

function project(from: LatLng, to: LatLng, point: Point) {
  const scale = Math.cos((point.latitude * Math.PI) / 180);
  const x = (lon: number) => (lon - point.longitude) * METERS_PER_DEGREE * scale;
  const y = (lat: number) => (lat - point.latitude) * METERS_PER_DEGREE;
  const [ax, ay, bx, by] = [x(from[1]), y(from[0]), x(to[1]), y(to[0])];
  const [dx, dy] = [bx - ax, by - ay];
  const length = Math.hypot(dx, dy);
  const share = length ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (length * length))) : 0;
  return { off: Math.hypot(ax + share * dx, ay + share * dy), share, length };
}

export function readRoute(route: OsrmRoute): RoadRoute {
  const line = route.geometry.coordinates.map(([lon, lat]): LatLng => [lat, lon]);
  const along = [0];
  for (let i = 1; i < line.length; i += 1) {
    const start = { latitude: line[i - 1][0], longitude: line[i - 1][1] };
    along.push(along[i - 1] + project(line[i - 1], line[i], start).length);
  }
  // Use the server's own road length, so turns and progress share one scale.
  const total = along[along.length - 1];
  const scale = total ? route.distance / total : 1;
  let at = 0;
  const turns: Turn[] = [];
  for (const step of route.legs?.flatMap((leg) => leg.steps ?? []) ?? []) {
    const said = describe(step);
    if (said) turns.push({ at, ...said });
    at += step.distance;
  }
  return { line, along: along.map((value) => value * scale), meters: route.distance, seconds: route.duration, turns };
}

/** Where the driver is along the route, and how far from it. */
export function progressOn(route: RoadRoute, point: Point, previous = 0): Progress {
  let near: Progress = { at: 0, offRoute: Infinity };
  let any: Progress = { at: 0, offRoute: Infinity };
  for (let i = 1; i < route.line.length; i += 1) {
    const { off, share } = project(route.line[i - 1], route.line[i], point);
    const at = route.along[i - 1] + share * (route.along[i] - route.along[i - 1]);
    if (off < any.offRoute) any = { at, offRoute: off };
    // A route can pass the same place twice, so the stretch just ahead wins.
    if (at >= previous - 60 && at <= previous + 600 && off < near.offRoute) near = { at, offRoute: off };
  }
  return near.offRoute <= 40 ? near : any;
}

/** The next thing to do, and the one after it when it follows quickly. */
export function nextTurn(route: RoadRoute, at: number): { turn: Turn; meters: number; then: Turn | null } | null {
  // A turn stays up until the driver is really past it: GPS is a few meters off.
  const index = route.turns.findIndex((turn, i) => turn.at > at - 8 || i === route.turns.length - 1);
  if (index < 0) return null;
  const turn = route.turns[index];
  const after = route.turns[index + 1];
  return { turn, meters: Math.max(0, turn.at - at), then: after && after.at - turn.at <= 150 ? after : null };
}
