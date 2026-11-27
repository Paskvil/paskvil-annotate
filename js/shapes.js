// shape model: every annotation is a plain JSON object in image pixel coords
// this module knows how to draw, measure, hit-test and transform them

export const FONTS = {
	sans: { label: "grotesk", css: '"Schibsted Grotesk", system-ui, sans-serif' },
	mono: { label: "mono", css: '"Martian Mono", ui-monospace, monospace' },
	system: { label: "system sans", css: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif" },
	serif: { label: "serif", css: 'Georgia, "Times New Roman", serif' },
};

export const LINE_HEIGHT = 1.25;

// which settings each shape type carries (drives the right-hand panel too)
export const PROPS = {
	line: ["stroke", "width", "dash", "headStart", "headEnd"],
	polyline: ["stroke", "width", "dash", "closed", "fill"],
	rect: ["stroke", "width", "dash", "fill"],
	ellipse: ["stroke", "width", "dash", "fill"],
	freehand: ["stroke", "width"],
	highlighter: ["stroke", "width"],
	text: ["stroke", "fill", "font", "size", "bold"],
	step: ["stroke", "size"],
	pixelate: ["block"],
};

export const BOX_TYPES = new Set(["rect", "ellipse", "pixelate"]);
const POINT_TYPES = new Set(["freehand", "highlighter"]);

const measureCtx = document.createElement("canvas").getContext("2d");

export function fontString(s, scale = 1) {
	const f = FONTS[s.font] || FONTS.sans;
	return `${s.bold ? 700 : 400} ${s.size * scale}px ${f.css}`;
}

export function textLayout(s) {
	measureCtx.font = fontString(s);
	const lines = (s.text || "").split("\n");
	const lh = s.size * LINE_HEIGHT;
	const width = Math.max(s.size * 0.5, ...lines.map((l) => measureCtx.measureText(l).width));
	const pad = s.fill ? s.size * 0.3 : 0;
	return { lines, lh, width, height: lines.length * lh, pad };
}

export function stepRadius(s) {
	return s.size * 0.8;
}

// --- drawing ---

function setDash(ctx, s) {
	ctx.setLineDash(s.dash ? [s.width * 3, s.width * 2] : []);
}

function headSize(w) {
	return Math.max(12, w * 3.5);
}

function arrowHead(ctx, tipX, tipY, ang, h) {
	const spread = 0.45;
	ctx.beginPath();
	ctx.moveTo(tipX, tipY);
	ctx.lineTo(tipX - h * Math.cos(ang - spread), tipY - h * Math.sin(ang - spread));
	ctx.lineTo(tipX - h * Math.cos(ang + spread), tipY - h * Math.sin(ang + spread));
	ctx.closePath();
	ctx.fill();
}

function smoothPath(ctx, pts) {
	ctx.beginPath();
	ctx.moveTo(pts[0][0], pts[0][1]);
	if (pts.length < 3) {
		for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
		return;
	}
	for (let i = 1; i < pts.length - 1; i++) {
		const mx = (pts[i][0] + pts[i + 1][0]) / 2;
		const my = (pts[i][1] + pts[i + 1][1]) / 2;
		ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
	}
	const last = pts[pts.length - 1];
	ctx.lineTo(last[0], last[1]);
}

function contrastText(hex) {
	const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
	if (!m) return "#fff";
	const n = parseInt(m[1], 16);
	const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
	return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? "#000" : "#fff";
}

// pixelate samples the base image only (not other annotations) - cached per region
const pixCache = new Map();
export function clearPixelCache() {
	pixCache.clear();
}

function drawPixelate(ctx, s, image) {
	const x = Math.max(0, Math.floor(s.x)), y = Math.max(0, Math.floor(s.y));
	const x2 = Math.min(image.width, Math.ceil(s.x + s.w)), y2 = Math.min(image.height, Math.ceil(s.y + s.h));
	const w = x2 - x, h = y2 - y;
	if (w < 1 || h < 1) return;
	const key = `${x},${y},${w},${h},${s.block}`;
	let tiny = pixCache.get(key);
	if (!tiny) {
		tiny = document.createElement("canvas");
		tiny.width = Math.max(1, Math.ceil(w / s.block));
		tiny.height = Math.max(1, Math.ceil(h / s.block));
		const t = tiny.getContext("2d");
		t.imageSmoothingQuality = "high";
		t.drawImage(image, x, y, w, h, 0, 0, tiny.width, tiny.height);
		if (pixCache.size > 200) pixCache.clear();
		pixCache.set(key, tiny);
	}
	const smooth = ctx.imageSmoothingEnabled;
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, x, y, w, h);
	ctx.imageSmoothingEnabled = smooth;
}

export function drawShape(ctx, s, image) {
	ctx.save();
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	ctx.strokeStyle = s.stroke;
	ctx.fillStyle = s.stroke;
	ctx.lineWidth = s.width;

	switch (s.type) {
		case "line": {
			const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
			const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
			const h = Math.min(headSize(s.width), len * 0.8);
			const cut = h * 0.75; // stop the shaft inside the head so the round cap doesn't poke out
			let ax = s.x1, ay = s.y1, bx = s.x2, by = s.y2;
			if (s.headStart) { ax += Math.cos(ang) * cut; ay += Math.sin(ang) * cut; }
			if (s.headEnd) { bx -= Math.cos(ang) * cut; by -= Math.sin(ang) * cut; }
			setDash(ctx, s);
			ctx.beginPath();
			ctx.moveTo(ax, ay);
			ctx.lineTo(bx, by);
			ctx.stroke();
			if (s.headEnd) arrowHead(ctx, s.x2, s.y2, ang, h);
			if (s.headStart) arrowHead(ctx, s.x1, s.y1, ang + Math.PI, h);
			break;
		}
		case "polyline": {
			if (s.points.length < 2) break;
			ctx.beginPath();
			ctx.moveTo(s.points[0][0], s.points[0][1]);
			for (const p of s.points.slice(1)) ctx.lineTo(p[0], p[1]);
			if (s.closed) ctx.closePath();
			if (s.closed && s.fill) { ctx.fillStyle = s.fill; ctx.fill(); }
			setDash(ctx, s);
			ctx.stroke();
			break;
		}
		case "rect": {
			if (s.fill) { ctx.fillStyle = s.fill; ctx.fillRect(s.x, s.y, s.w, s.h); }
			setDash(ctx, s);
			ctx.strokeRect(s.x, s.y, s.w, s.h);
			break;
		}
		case "ellipse": {
			ctx.beginPath();
			ctx.ellipse(s.x + s.w / 2, s.y + s.h / 2, Math.abs(s.w / 2), Math.abs(s.h / 2), 0, 0, Math.PI * 2);
			if (s.fill) { ctx.fillStyle = s.fill; ctx.fill(); }
			setDash(ctx, s);
			ctx.stroke();
			break;
		}
		case "freehand":
		case "highlighter": {
			if (s.type === "highlighter") {
				ctx.globalCompositeOperation = "multiply";
				ctx.lineCap = "butt";
			}
			if (s.points.length === 1) {
				const [x, y] = s.points[0];
				ctx.beginPath();
				ctx.arc(x, y, s.width / 2, 0, Math.PI * 2);
				ctx.fill();
				break;
			}
			smoothPath(ctx, s.points);
			ctx.stroke();
			break;
		}
		case "text": {
			const L = textLayout(s);
			if (s.fill) {
				ctx.fillStyle = s.fill;
				ctx.fillRect(s.x - L.pad, s.y - L.pad, L.width + 2 * L.pad, L.height + 2 * L.pad);
			}
			ctx.font = fontString(s);
			ctx.fillStyle = s.stroke;
			ctx.textBaseline = "middle";
			L.lines.forEach((line, i) => ctx.fillText(line, s.x, s.y + i * L.lh + L.lh / 2));
			break;
		}
		case "step": {
			const r = stepRadius(s);
			ctx.beginPath();
			ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
			ctx.fill();
			ctx.lineWidth = Math.max(1, r * 0.12);
			ctx.strokeStyle = contrastText(s.stroke) === "#fff" ? "#fff" : "#000";
			ctx.stroke();
			ctx.fillStyle = contrastText(s.stroke);
			ctx.font = `700 ${s.size}px ${FONTS.sans.css}`;
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillText(String(s.n), s.x, s.y + s.size * 0.04);
			break;
		}
		case "pixelate": {
			ctx.beginPath();
			ctx.rect(s.x, s.y, s.w, s.h);
			ctx.clip();
			drawPixelate(ctx, s, image);
			break;
		}
	}
	ctx.restore();
}

// --- geometry ---

export function normBox(x1, y1, x2, y2) {
	return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

function pointsBox(pts) {
	let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
	for (const [x, y] of pts) {
		if (x < x1) x1 = x;
		if (y < y1) y1 = y;
		if (x > x2) x2 = x;
		if (y > y2) y2 = y;
	}
	return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

// geometric bounds (the path itself, no stroke width) - used for handles and resizing
export function bounds(s) {
	switch (s.type) {
		case "line": return normBox(s.x1, s.y1, s.x2, s.y2);
		case "polyline":
		case "freehand":
		case "highlighter": return pointsBox(s.points);
		case "text": {
			const L = textLayout(s);
			return { x: s.x - L.pad, y: s.y - L.pad, w: L.width + 2 * L.pad, h: L.height + 2 * L.pad };
		}
		case "step": {
			const r = stepRadius(s);
			return { x: s.x - r, y: s.y - r, w: 2 * r, h: 2 * r };
		}
		default: return { x: s.x, y: s.y, w: s.w, h: s.h };
	}
}

// visual bounds, incl. stroke and arrow heads - used for the selection outline and marquee
export function visualBounds(s) {
	const b = bounds(s);
	let pad = 0;
	if (s.type === "line") pad = (s.headStart || s.headEnd) ? headSize(s.width) * 0.5 : s.width / 2;
	else if (["polyline", "rect", "ellipse", "freehand", "highlighter"].includes(s.type)) pad = s.width / 2;
	return { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad };
}

function distSeg(px, py, ax, ay, bx, by) {
	const dx = bx - ax, dy = by - ay;
	const l2 = dx * dx + dy * dy;
	let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
	t = Math.max(0, Math.min(1, t));
	return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function nearPolyline(pts, x, y, d, closed) {
	if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]) <= d;
	for (let i = 0; i < pts.length - 1; i++) {
		if (distSeg(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= d) return true;
	}
	if (closed) {
		const a = pts[pts.length - 1], b = pts[0];
		if (distSeg(x, y, a[0], a[1], b[0], b[1]) <= d) return true;
	}
	return false;
}

function insidePolygon(pts, x, y) {
	let inside = false;
	for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
		const [xi, yi] = pts[i], [xj, yj] = pts[j];
		if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
	}
	return inside;
}

// tol is in image px (screen tolerance / zoom)
export function hitTest(s, x, y, tol) {
	const d = (s.width || 0) / 2 + tol;
	switch (s.type) {
		case "line": {
			if (distSeg(x, y, s.x1, s.y1, s.x2, s.y2) <= d) return true;
			const h = headSize(s.width) * 0.6;
			return (s.headEnd && Math.hypot(x - s.x2, y - s.y2) <= h) || (s.headStart && Math.hypot(x - s.x1, y - s.y1) <= h);
		}
		case "polyline":
			if (s.closed && s.fill && insidePolygon(s.points, x, y)) return true;
			return nearPolyline(s.points, x, y, d, s.closed);
		case "freehand":
		case "highlighter":
			return nearPolyline(s.points, x, y, d, false);
		case "rect": {
			const outer = x >= s.x - d && x <= s.x + s.w + d && y >= s.y - d && y <= s.y + s.h + d;
			if (!outer) return false;
			if (s.fill) return true;
			const inner = x > s.x + d && x < s.x + s.w - d && y > s.y + d && y < s.y + s.h - d;
			return !inner;
		}
		case "ellipse": {
			const rx = s.w / 2, ry = s.h / 2;
			if (rx < 0.5 || ry < 0.5) return distSeg(x, y, s.x, s.y, s.x + s.w, s.y + s.h) <= d;
			const nx = (x - s.x - rx) / rx, ny = (y - s.y - ry) / ry;
			const r = Math.hypot(nx, ny);
			if (s.fill && r <= 1) return true;
			return Math.abs(r - 1) * Math.min(rx, ry) <= d;
		}
		case "step":
			return Math.hypot(x - s.x, y - s.y) <= stepRadius(s) + tol;
		default: {
			const b = bounds(s);
			return x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol;
		}
	}
}

export function moveShape(s, dx, dy) {
	switch (s.type) {
		case "line":
			s.x1 += dx; s.y1 += dy; s.x2 += dx; s.y2 += dy;
			break;
		case "polyline":
		case "freehand":
		case "highlighter":
			s.points = s.points.map(([x, y]) => [x + dx, y + dy]);
			break;
		default:
			s.x += dx; s.y += dy;
	}
}

const BOX_HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

// handles in image coords; text and step only move (their size lives in the panel)
export function handles(s) {
	if (s.type === "line") return [{ id: "p1", x: s.x1, y: s.y1 }, { id: "p2", x: s.x2, y: s.y2 }];
	if (s.type === "polyline") return s.points.map(([x, y], i) => ({ id: "v" + i, x, y }));
	if (BOX_TYPES.has(s.type) || POINT_TYPES.has(s.type)) return boxHandles(bounds(s));
	return [];
}

export function boxHandles(b) {
	const xs = { w: b.x, c: b.x + b.w / 2, e: b.x + b.w };
	const ys = { n: b.y, c: b.y + b.h / 2, s: b.y + b.h };
	return BOX_HANDLES.map((id) => ({
		id,
		x: id.includes("w") ? xs.w : id.includes("e") ? xs.e : xs.c,
		y: id.includes("n") ? ys.n : id.includes("s") ? ys.s : ys.c,
	}));
}

export const HANDLE_CURSOR = {
	nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize",
	n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize",
};

// snap (x, y) around (ox, oy) to 15 degree steps
export function snapAngle(ox, oy, x, y) {
	const ang = Math.atan2(y - oy, x - ox);
	const len = Math.hypot(x - ox, y - oy);
	const step = Math.PI / 12;
	const a = Math.round(ang / step) * step;
	return [ox + Math.cos(a) * len, oy + Math.sin(a) * len];
}

// new edges of box b after dragging handle id to (x, y) - may come out flipped (l > r)
export function dragBoxEdges(b, id, x, y) {
	let l = b.x, t = b.y, r = b.x + b.w, btm = b.y + b.h;
	if (id.includes("w")) l = x;
	if (id.includes("e")) r = x;
	if (id.includes("n")) t = y;
	if (id.includes("s")) btm = y;
	return { l, t, r, b: btm };
}

// returns a new shape: orig with handle `id` dragged to (x, y)
export function applyHandle(orig, id, x, y, shift) {
	const s = structuredClone(orig);
	if (s.type === "line") {
		if (id === "p1") {
			[s.x1, s.y1] = shift ? snapAngle(s.x2, s.y2, x, y) : [x, y];
		} else {
			[s.x2, s.y2] = shift ? snapAngle(s.x1, s.y1, x, y) : [x, y];
		}
		return s;
	}
	if (s.type === "polyline") {
		const i = +id.slice(1);
		const prev = s.points[i - 1] || s.points[i + 1];
		s.points[i] = shift && prev ? snapAngle(prev[0], prev[1], x, y) : [x, y];
		return s;
	}
	const ob = bounds(orig);
	const e = dragBoxEdges(ob, id, x, y);
	if (BOX_TYPES.has(s.type)) {
		Object.assign(s, normBox(e.l, e.t, e.r, e.b));
	} else if (POINT_TYPES.has(s.type)) {
		const sx = ob.w ? (e.r - e.l) / ob.w : 1;
		const sy = ob.h ? (e.b - e.t) / ob.h : 1;
		s.points = orig.points.map(([px, py]) => [
			ob.w ? e.l + (px - ob.x) * sx : px,
			ob.h ? e.t + (py - ob.y) * sy : py,
		]);
	}
	return s;
}

export function boxesIntersect(a, b) {
	return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}
