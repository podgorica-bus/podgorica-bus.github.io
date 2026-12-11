(function (root) {
  "use strict";
  const distance = (a, b) => {
    const rad = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
    return Math.round(12742000 * Math.asin(Math.sqrt(Math.min(1, h))));
  };

  function planJourney(data, input) {
    const stops = new Map(data.stops.map(s => [String(s.id), s]));
    function point(value) {
      if (typeof value === "string" && stops.has(value)) return stops.get(value);
      if (Number.isFinite(value?.lat) && Math.abs(value.lat) <= 90 &&
          Number.isFinite(value?.lng) && Math.abs(value.lng) <= 180) return value;
      throw new Error("Provide a known stop ID or valid {lat, lng} coordinates.");
    }
    const from = point(input.from), to = point(input.to);
    const radius = input.walkRadiusMeters ?? 500, limit = input.limit ?? 8;
    if (!Number.isInteger(radius) || radius < 0 || radius > 1500 ||
        !Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error("Invalid radius or limit.");
    const near = p => new Map([...stops].map(([id, s]) => [id, distance(p, s)]).filter(([, d]) => d <= radius));
    const starts = near(from), ends = near(to);
    const first = [], last = new Map(), options = new Map();
    function add(legs, access, transfer, exit) {
      if (legs.length === 1 && legs[0].board.id === legs[0].alight.id) return;
      const walk = access + transfer + exit;
      const score = walk + legs.reduce((n, l) => n + 140 * l.stopCount, 0) + (legs.length - 1) * 450;
      const key = JSON.stringify(legs.map(l => [l.routeId, l.directionId, l.variantId]));
      if (options.has(key) && options.get(key).score <= score) return;
      options.set(key, { score, legs, walkingMeters: { access, transfer, exit, total: walk } });
    }
    for (const route of data.routes) for (const direction of route.directions) for (const variant of direction.variants) {
      const ids = variant.stopIds.map(String);
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i], b = ids[j];
        if ((!starts.has(a) && !ends.has(b)) || a === b || !stops.has(a) || !stops.has(b)) continue;
        const leg = { routeId: route.id, line: route.short, directionId: direction.id,
          variantId: variant.id, toward: variant.to, board: stops.get(a), alight: stops.get(b),
          stopCount: j - i, stopIds: ids.slice(i, j + 1) };
        if (starts.has(a)) first.push(leg);
        if (ends.has(b)) {
          if (!last.has(a)) last.set(a, []);
          last.get(a).push(leg);
          if (starts.has(a)) add([leg], starts.get(a), 0, ends.get(b));
        }
      }
    }
    const transfers = new Map();
    for (const a of first) {
      const id = String(a.alight.id);
      if (!transfers.has(id)) transfers.set(id, [...last.keys()].map(b => [b, distance(a.alight, stops.get(b))])
        .filter(([, d]) => d <= 250));
      for (const [board, walk] of transfers.get(id)) for (const b of last.get(board)) {
        if (a.routeId === b.routeId || a.board.id === b.alight.id) continue;
        add([a, b], starts.get(String(a.board.id)), walk, ends.get(String(b.alight.id)));
      }
    }
    return {
      generatedAt: data.generatedAt,
      status: options.size ? "ok" : "no_route",
      nearbyStops: { from: starts.size, to: ends.size },
      notes: "Static routes; no departure times or transfer guarantees. Walking distances are straight-line estimates. At most one transfer. Ranking is heuristic, not travel time.",
      journeys: [...options.values()].sort((a, b) => a.score - b.score).slice(0, limit)
        .map(({ legs, walkingMeters }) => ({ legs, walkingMeters }))
    };
  }

  if (typeof module !== "undefined" && module.exports) module.exports = planJourney;
  else root.planPodgoricaJourney = planJourney;
})(globalThis);
