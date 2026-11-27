import {
	FONTS, LINE_HEIGHT, PROPS, drawShape, bounds, visualBounds, hitTest, moveShape, handles, boxHandles,
	applyHandle, dragBoxEdges, normBox, snapAngle, boxesIntersect, textLayout, fontString, clearPixelCache,
	HANDLE_CURSOR,
} from "./shapes.js";
import { icon } from "./icons.js";

const $ = (sel) => document.querySelector(sel);

// --- config ---

const TOOLS = [
	{ id: "select", key: "v", label: "select" },
	{ id: "hand", key: "h", label: "move (pan)" },
	"-",
	{ id: "line", key: "l", label: "line", type: "line" },
	{ id: "arrow", key: "a", label: "arrow", type: "line" },
	{ id: "polyline", key: "p", label: "polyline", type: "polyline" },
	{ id: "rect", key: "r", label: "rectangle", type: "rect" },
	{ id: "ellipse", key: "e", label: "ellipse", type: "ellipse" },
	"-",
	{ id: "freehand", key: "f", label: "freehand", type: "freehand" },
	{ id: "highlighter", key: "m", label: "highlighter", type: "highlighter" },
	"-",
	{ id: "text", key: "t", label: "text", type: "text" },
	{ id: "step", key: "n", label: "numbered step", type: "step" },
	{ id: "pixelate", key: "b", label: "pixelate (redact)", type: "pixelate" },
	"-",
	{ id: "crop", key: "c", label: "crop" },
];
const TOOL = Object.fromEntries(TOOLS.filter((t) => t !== "-").map((t) => [t.id, t]));

const PALETTE = [
	"#e53935", "#fb8c00", "#ffd600", "#43a047", "#00acc1", "#1e88e5",
	"#8e24aa", "#ec407a", "#d6a84a", "#000000", "#ffffff",
];

const RED = "#e53935";
const DEFAULTS = {
	line: { stroke: RED, width: 4, dash: false, headStart: false, headEnd: false },
	arrow: { stroke: RED, width: 4, dash: false, headStart: false, headEnd: true },
	polyline: { stroke: RED, width: 4, dash: false, closed: false, fill: null },
	rect: { stroke: RED, width: 4, dash: false, fill: null },
	ellipse: { stroke: RED, width: 4, dash: false, fill: null },
	freehand: { stroke: RED, width: 4 },
	highlighter: { stroke: "#ffd600", width: 20 },
	text: { stroke: RED, fill: null, font: "sans", size: 32, bold: true },
	step: { stroke: RED, size: 24 },
	pixelate: { block: 12 },
};

const HINTS = {
	select: ["click to select, shift+click to add more, drag on empty space to select several", "double-click a text to edit it"],
	hand: ["drag to pan - or hold space with any tool"],
	line: ["shift snaps to 15° steps"],
	arrow: ["shift snaps to 15° steps"],
	polyline: ["click to add points, double-click or enter to finish", "click the first point to close the shape, shift snaps to 15°"],
	rect: ["shift draws a square"],
	ellipse: ["shift draws a circle"],
	freehand: [],
	highlighter: ["shift draws a straight stroke"],
	text: ["click to type, ctrl+enter or esc to finish", "a background color makes a label"],
	step: ["click to place the next number"],
	pixelate: ["drag over what should be hidden"],
};

const TYPE_LABEL = {
	line: "line", polyline: "polyline", rect: "rectangle", ellipse: "ellipse", freehand: "freehand",
	highlighter: "highlighter", text: "text", step: "numbered step", pixelate: "pixelate",
};

const GOLD = "#d6a84a";
const STAGE_BG = "#000a12";
const HANDLE_HIT = 7; // screen px
const HIT_TOL = 6; // screen px
const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.66, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
const LS_KEY = "paskvil-annotate:settings";

// --- state ---

const S = {
	image: null,
	imageUrl: null,
	name: "image",
	shapes: [],
	crop: null, // {x, y, w, h} in image px, null = whole image
	sel: new Set(), // selected shape ids
	tool: "select",
	settings: loadSettings(),
	view: { z: 1, x: 0, y: 0 }, // screen = image * z + (x, y)
	mode: null, // current drag interaction
	drawing: null, // shape being drawn, not in `shapes` yet
	editing: null, // {id, isNew} while a text is being typed
	space: false,
};
let nextId = 1;
let history = [];
let hIndex = -1;
let savedState = null;

function loadSettings() {
	const s = structuredClone(DEFAULTS);
	try {
		const saved = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
		for (const k in s) if (saved[k] && typeof saved[k] === "object") Object.assign(s[k], saved[k]);
	} catch { /* private mode etc. - defaults are fine */ }
	return s;
}

function saveSettings() {
	try {
		localStorage.setItem(LS_KEY, JSON.stringify(S.settings));
	} catch { /* ignore */ }
}

// --- dom ---

const welcome = $("#welcome");
const editor = $("#editor");
const stage = $("#stage");
const canvas = $("#canvas");
const ctx = canvas.getContext("2d");
const panel = $("#panel");
const textEdit = $("#text-edit");
const zoomSel = $("#zoom");
const fileInput = $("#file");
const undoBtn = $("#undo");
const redoBtn = $("#redo");
const dlBtn = $("#download");
const dlMenu = $("#download-menu");

function el(tag, attrs = {}, ...children) {
	const e = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
		else if (k === "html") e.innerHTML = v;
		else if (v === true) e.setAttribute(k, "");
		else if (v !== false && v != null) e.setAttribute(k, v);
	}
	e.append(...children.filter((c) => c != null));
	return e;
}

let toastTimer = 0;
function toast(msg) {
	const t = $("#toast");
	t.textContent = msg;
	t.hidden = false;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => (t.hidden = true), 2200);
}

// --- coordinates ---

function stagePoint(e) {
	const r = canvas.getBoundingClientRect();
	return [e.clientX - r.left, e.clientY - r.top];
}
function toImage(e) {
	const [sx, sy] = stagePoint(e);
	return [(sx - S.view.x) / S.view.z, (sy - S.view.y) / S.view.z];
}
function toScreen(x, y) {
	return [x * S.view.z + S.view.x, y * S.view.z + S.view.y];
}
const fullBox = () => ({ x: 0, y: 0, w: S.image.width, h: S.image.height });
const cropBox = () => S.crop || fullBox();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r2 = (v) => Math.round(v * 100) / 100;

// --- history (snapshots of the whole document - it's tiny) ---

function snapshot() {
	return JSON.stringify({ shapes: S.shapes, crop: S.crop });
}
function resetHistory() {
	history = [snapshot()];
	hIndex = 0;
	savedState = history[0];
	updateUndo();
}
function commit() {
	const snap = snapshot();
	if (snap === history[hIndex]) return;
	history = history.slice(0, hIndex + 1);
	history.push(snap);
	if (history.length > 300) history.shift();
	hIndex = history.length - 1;
	updateUndo();
}
function restore(snap) {
	const d = JSON.parse(snap);
	S.shapes = d.shapes;
	S.crop = d.crop;
	nextId = Math.max(0, ...S.shapes.map((s) => s.id)) + 1;
	S.sel = new Set([...S.sel].filter((id) => S.shapes.some((s) => s.id === id)));
	updateUndo();
	renderPanel();
	requestRender();
}
function settleInteractions() {
	if (S.editing) finishText();
	if (S.drawing && S.tool === "polyline") finishPoly(true);
}
function undo() {
	if (S.mode) return;
	settleInteractions();
	if (hIndex > 0) restore(history[--hIndex]);
}
function redo() {
	if (S.mode) return;
	settleInteractions();
	if (hIndex < history.length - 1) restore(history[++hIndex]);
}
function updateUndo() {
	undoBtn.disabled = hIndex <= 0;
	redoBtn.disabled = hIndex >= history.length - 1;
}
const isDirty = () => S.image && snapshot() !== savedState;

// --- selection ---

const selected = () => S.shapes.filter((s) => S.sel.has(s.id));
const single = () => (S.sel.size === 1 ? selected()[0] : null);
const byId = (id) => S.shapes.findIndex((s) => s.id === id);

function setSel(ids) {
	S.sel = new Set(ids);
	renderPanel();
	requestRender();
}

function shapeAt(x, y, filter = () => true) {
	const tol = HIT_TOL / S.view.z;
	for (let i = S.shapes.length - 1; i >= 0; i--) {
		const s = S.shapes[i];
		if (filter(s) && hitTest(s, x, y, tol)) return s;
	}
	return null;
}

function handleAt(list, e) {
	const [px, py] = stagePoint(e);
	for (let i = list.length - 1; i >= 0; i--) {
		const [hx, hy] = toScreen(list[i].x, list[i].y);
		if (Math.abs(hx - px) <= HANDLE_HIT && Math.abs(hy - py) <= HANDLE_HIT) return list[i];
	}
	return null;
}

function deleteSelected() {
	if (!S.sel.size) return;
	S.shapes = S.shapes.filter((s) => !S.sel.has(s.id));
	setSel([]);
	commit();
}

function duplicateSelected() {
	const copies = selected().map((s) => {
		const c = structuredClone(s);
		c.id = nextId++;
		moveShape(c, 12 / S.view.z, 12 / S.view.z);
		return c;
	});
	if (!copies.length) return;
	S.shapes.push(...copies);
	commit();
	setSel(copies.map((c) => c.id));
}

function nudge(dx, dy) {
	if (!S.sel.size) return;
	for (const s of selected()) moveShape(s, dx, dy);
	commit();
	requestRender();
}

// --- rendering ---

let raf = 0;
let stageW = 0;
let stageH = 0;
function requestRender() {
	if (!raf) raf = requestAnimationFrame(render);
}

let checkerPattern = null;
function checker() {
	if (!checkerPattern) {
		const c = document.createElement("canvas");
		c.width = c.height = 16;
		const g = c.getContext("2d");
		g.fillStyle = "#2a3542";
		g.fillRect(0, 0, 16, 16);
		g.fillStyle = "#1c2631";
		g.fillRect(0, 0, 8, 8);
		g.fillRect(8, 8, 8, 8);
		checkerPattern = ctx.createPattern(c, "repeat");
	}
	return checkerPattern;
}

function measureStage() {
	const r = stage.getBoundingClientRect();
	stageW = r.width;
	stageH = r.height;
}

// keep at least the last PAN_KEEP px of the image on screen, whatever pans or zooms it away
const PAN_KEEP = 20;
function clampView(area) {
	const v = S.view;
	const w = area.w * v.z, h = area.h * v.z;
	const kx = Math.min(PAN_KEEP, w), ky = Math.min(PAN_KEEP, h);
	v.x = clamp(v.x, kx - w - area.x * v.z, stageW - kx - area.x * v.z);
	v.y = clamp(v.y, ky - h - area.y * v.z, stageH - ky - area.y * v.z);
}

function render() {
	raf = 0;
	if (!S.image) return;
	const dpr = window.devicePixelRatio || 1;
	measureStage();
	const W = Math.round(stageW * dpr), H = Math.round(stageH * dpr);
	if (canvas.width !== W || canvas.height !== H) {
		canvas.width = W;
		canvas.height = H;
		checkerPattern = null;
	}
	const cropping = S.tool === "crop";
	const area = cropping ? fullBox() : cropBox();
	clampView(area);
	const { z, x, y } = S.view;

	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.fillStyle = STAGE_BG;
	ctx.fillRect(0, 0, W, H);

	// transparency checker, screen space
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	const [ax, ay] = toScreen(area.x, area.y);
	ctx.fillStyle = checker();
	ctx.fillRect(ax, ay, area.w * z, area.h * z);

	// image + annotations, image space
	ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * x, dpr * y);
	ctx.save();
	ctx.beginPath();
	ctx.rect(area.x, area.y, area.w, area.h);
	ctx.clip();
	ctx.imageSmoothingEnabled = z < 2; // crisp pixels when zoomed in
	ctx.imageSmoothingQuality = "high";
	ctx.drawImage(S.image, 0, 0);
	for (const s of S.shapes) {
		if (!S.editing || s.id !== S.editing.id) drawShape(ctx, s, S.image);
	}
	if (S.drawing) drawShape(ctx, S.drawing, S.image);
	ctx.restore();

	// overlays, screen space
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	if (cropping) drawCropOverlay();
	else drawSelection();
	if (S.mode?.type === "marquee") {
		const m = S.mode;
		const [x1, y1] = toScreen(m.x0, m.y0), [x2, y2] = toScreen(m.x1, m.y1);
		const b = normBox(x1, y1, x2, y2);
		ctx.fillStyle = "rgb(214 168 74 / 0.08)";
		ctx.fillRect(b.x, b.y, b.w, b.h);
		ctx.strokeStyle = GOLD;
		ctx.lineWidth = 1;
		ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w, b.h);
	}
	if (S.editing) layoutTextEditor();
}

function drawHandle(x, y, round = false) {
	ctx.beginPath();
	if (round) ctx.arc(x, y, 4.5, 0, Math.PI * 2);
	else ctx.rect(Math.round(x) - 4.5, Math.round(y) - 4.5, 9, 9);
	ctx.fillStyle = "#fff";
	ctx.fill();
	ctx.lineWidth = 1.5;
	ctx.strokeStyle = GOLD;
	ctx.stroke();
}

function drawSelection() {
	const sel = selected().filter((s) => !S.editing || s.id !== S.editing.id);
	const one = sel.length === 1 ? sel[0] : null;
	ctx.lineWidth = 1;
	ctx.strokeStyle = GOLD;
	ctx.setLineDash([4, 3]);
	for (const s of sel) {
		if (one && one.type === "line") continue; // its two handles say enough
		const b = visualBounds(s);
		const [sx, sy] = toScreen(b.x, b.y);
		ctx.strokeRect(Math.round(sx) - 3.5, Math.round(sy) - 3.5, Math.round(b.w * S.view.z) + 7, Math.round(b.h * S.view.z) + 7);
	}
	ctx.setLineDash([]);
	if (one) {
		const point = one.type === "line" || one.type === "polyline";
		for (const h of handles(one)) drawHandle(...toScreen(h.x, h.y), point);
	}
}

function drawCropOverlay() {
	const f = fullBox(), c = cropBox(), z = S.view.z;
	const [fx, fy] = toScreen(f.x, f.y), [cx, cy] = toScreen(c.x, c.y);
	ctx.fillStyle = "rgb(0 10 18 / 0.72)";
	ctx.beginPath();
	ctx.rect(fx, fy, f.w * z, f.h * z);
	ctx.rect(cx, cy, c.w * z, c.h * z);
	ctx.fill("evenodd");
	// thirds
	ctx.strokeStyle = "rgb(214 168 74 / 0.35)";
	ctx.lineWidth = 1;
	ctx.beginPath();
	for (let i = 1; i < 3; i++) {
		ctx.moveTo(Math.round(cx + (c.w * z * i) / 3) + 0.5, cy);
		ctx.lineTo(Math.round(cx + (c.w * z * i) / 3) + 0.5, cy + c.h * z);
		ctx.moveTo(cx, Math.round(cy + (c.h * z * i) / 3) + 0.5);
		ctx.lineTo(cx + c.w * z, Math.round(cy + (c.h * z * i) / 3) + 0.5);
	}
	ctx.stroke();
	ctx.strokeStyle = GOLD;
	ctx.strokeRect(Math.round(cx) + 0.5, Math.round(cy) + 0.5, Math.round(c.w * z) - 1, Math.round(c.h * z) - 1);
	for (const h of boxHandles(c)) drawHandle(...toScreen(h.x, h.y));
}

// --- view ---

function setZoom(z, ax = stageW / 2, ay = stageH / 2) {
	z = clamp(z, 0.05, 16);
	const ix = (ax - S.view.x) / S.view.z, iy = (ay - S.view.y) / S.view.z;
	S.view.z = z;
	S.view.x = ax - ix * z;
	S.view.y = ay - iy * z;
	updateZoomUI();
	requestRender();
}

function zoomStep(dir) {
	const z = S.view.z;
	const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z * 1.001) : [...ZOOM_STEPS].reverse().find((s) => s < z / 1.001);
	if (next) setZoom(next);
}

// mode: "w" fit width, "h" fit height, "all" whole image (never upscaled)
function fit(mode) {
	measureStage();
	const c = S.tool === "crop" ? fullBox() : cropBox();
	const M = 24;
	const zw = (stageW - 2 * M) / c.w, zh = (stageH - 2 * M) / c.h;
	const z = clamp(mode === "w" ? zw : mode === "h" ? zh : Math.min(zw, zh, 1), 0.05, 16);
	S.view.z = z;
	S.view.x = c.w * z <= stageW - 2 * M ? (stageW - c.w * z) / 2 - c.x * z : M - c.x * z;
	S.view.y = c.h * z <= stageH - 2 * M ? (stageH - c.h * z) / 2 - c.y * z : M - c.y * z;
	updateZoomUI();
	requestRender();
}

function updateZoomUI() {
	zoomSel.options[0].textContent = `${Math.round(S.view.z * 100)}%`;
	zoomSel.value = "current";
}

// --- tools ---

function setTool(id) {
	if (!TOOL[id]) return;
	settleInteractions();
	if (S.tool === id) return;
	S.tool = id;
	if (TOOL[id].type || id === "crop") S.sel = new Set();
	for (const b of document.querySelectorAll("#tools [data-tool]")) b.setAttribute("aria-pressed", String(b.dataset.tool === id));
	renderPanel();
	setCursor();
	requestRender();
}

function baseCursor() {
	if (S.mode?.type === "pan") return "grabbing";
	if (S.space || S.tool === "hand") return "grab";
	if (S.tool === "select") return "default";
	if (S.tool === "text") return "text";
	return "crosshair";
}
function setCursor(c) {
	canvas.style.cursor = c || baseCursor();
}

function hoverCursor(e, x, y) {
	if (S.space || S.tool === "hand") return setCursor();
	if (S.tool === "crop") {
		const c = cropBox();
		const h = handleAt(boxHandles(c), e);
		if (h) return setCursor(HANDLE_CURSOR[h.id]);
		return setCursor(S.crop && x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h ? "move" : "crosshair");
	}
	const one = single();
	if (one && !S.drawing) {
		const h = handleAt(handles(one), e);
		if (h) return setCursor(HANDLE_CURSOR[h.id] || "move");
	}
	if (S.tool === "select" && shapeAt(x, y)) return setCursor("move");
	if (S.tool === "text" && shapeAt(x, y, (s) => s.type === "text")) return setCursor("text");
	setCursor();
}

function pick(obj, keys) {
	return Object.fromEntries(keys.map((k) => [k, obj[k]]));
}

function createShape(tool, x, y) {
	const type = TOOL[tool].type;
	const s = { id: nextId++, type, ...pick(S.settings[tool], PROPS[type]) };
	x = r2(x);
	y = r2(y);
	if (type === "line") return Object.assign(s, { x1: x, y1: y, x2: x, y2: y });
	if (type === "freehand" || type === "highlighter") return Object.assign(s, { points: [[x, y]] });
	return Object.assign(s, { x, y, w: 0, h: 0 });
}

function updateDraw(s, x0, y0, x, y, shift) {
	switch (s.type) {
		case "line":
			[s.x2, s.y2] = (shift ? snapAngle(x0, y0, x, y) : [x, y]).map(r2);
			break;
		case "freehand":
		case "highlighter": {
			if (shift) {
				s.points = [s.points[0], [r2(x), r2(y)]];
				break;
			}
			const last = s.points[s.points.length - 1];
			if (Math.hypot(x - last[0], y - last[1]) * S.view.z >= 1.5) s.points.push([r2(x), r2(y)]);
			break;
		}
		default: {
			let w = x - x0, h = y - y0;
			if (shift) {
				const d = Math.max(Math.abs(w), Math.abs(h));
				w = Math.sign(w || 1) * d;
				h = Math.sign(h || 1) * d;
			}
			Object.assign(s, normBox(x0, y0, r2(x0 + w), r2(y0 + h)));
		}
	}
}

function finishDraw() {
	const s = S.drawing;
	S.drawing = null;
	const min = 3 / S.view.z;
	let ok = true;
	if (s.type === "line") ok = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) >= min;
	else if (s.type !== "freehand" && s.type !== "highlighter") ok = s.w >= min && s.h >= min;
	if (!ok) return requestRender();
	S.shapes.push(s);
	commit();
	setSel([s.id]);
}

// polyline: click adds points, the last point follows the cursor
function polyDown(x, y) {
	if (!S.drawing) {
		S.drawing = { id: nextId++, type: "polyline", ...pick(S.settings.polyline, PROPS.polyline), points: [[x, y], [x, y]] };
		setSel([]);
		return;
	}
	const pts = S.drawing.points;
	const [fx, fy] = pts[0];
	if (pts.length >= 4 && Math.hypot(x - fx, y - fy) * S.view.z <= 8) {
		pts.pop();
		S.drawing.closed = true;
		return finishPoly(false);
	}
	const last = pts[pts.length - 1];
	pts.push([last[0], last[1]]);
	requestRender();
}

function polyMove(x, y, shift) {
	const pts = S.drawing.points;
	const prev = pts[pts.length - 2];
	pts[pts.length - 1] = (shift ? snapAngle(prev[0], prev[1], x, y) : [x, y]).map(r2);
	requestRender();
}

function finishPoly(dropMoving) {
	const s = S.drawing;
	S.drawing = null;
	if (dropMoving) s.points.pop();
	// a double click leaves duplicate points behind
	s.points = s.points.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) * S.view.z > 2);
	if (s.points.length < 2) return requestRender();
	S.shapes.push(s);
	commit();
	setSel([s.id]);
}

function placeStep(x, y) {
	const n = Math.max(0, ...S.shapes.filter((s) => s.type === "step").map((s) => s.n)) + 1;
	const s = { id: nextId++, type: "step", ...pick(S.settings.step, PROPS.step), x: r2(x), y: r2(y), n };
	S.shapes.push(s);
	commit();
	setSel([s.id]);
}

// --- text editing (a textarea laid over the canvas) ---

const editingShape = () => (S.editing ? S.shapes.find((s) => s.id === S.editing.id) : null);

function newText(x, y) {
	const st = S.settings.text;
	const s = { id: nextId++, type: "text", ...pick(st, PROPS.text), x: r2(x), y: r2(y - (st.size * LINE_HEIGHT) / 2), text: "" };
	S.shapes.push(s);
	startEdit(s, true);
}

function startEdit(s, isNew) {
	S.editing = { id: s.id, isNew };
	S.sel = new Set([s.id]);
	textEdit.value = s.text;
	textEdit.hidden = false;
	layoutTextEditor();
	renderPanel();
	requestRender();
	setTimeout(() => {
		textEdit.focus();
		if (!isNew) textEdit.select();
	}, 0);
}

function layoutTextEditor() {
	const s = editingShape();
	if (!s) return;
	const z = S.view.z;
	const [sx, sy] = toScreen(s.x, s.y);
	const L = textLayout({ ...s, text: textEdit.value });
	Object.assign(textEdit.style, {
		left: `${sx}px`,
		top: `${sy}px`,
		font: fontString(s, z),
		lineHeight: String(LINE_HEIGHT),
		color: s.stroke,
		background: s.fill || "transparent",
		width: `${L.width * z + s.size * z * 0.6 + 4}px`,
		height: `${L.height * z}px`,
	});
}

function finishText() {
	if (!S.editing) return;
	const { id } = S.editing;
	S.editing = null;
	textEdit.hidden = true;
	const s = S.shapes.find((x) => x.id === id);
	if (s) {
		s.text = textEdit.value.replace(/\s+$/, "");
		if (!s.text.trim()) {
			S.shapes = S.shapes.filter((x) => x !== s);
			S.sel.delete(id);
		}
	}
	commit();
	renderPanel();
	requestRender();
}

textEdit.addEventListener("input", () => {
	const s = editingShape();
	if (!s) return;
	s.text = textEdit.value;
	layoutTextEditor();
	requestRender();
});
textEdit.addEventListener("blur", finishText);
textEdit.addEventListener("keydown", (e) => {
	e.stopPropagation(); // keep tool shortcuts out of the typing
	if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
		e.preventDefault();
		textEdit.blur();
	}
});

// --- crop ---

function startCrop(x, y, e) {
	const c = cropBox();
	const h = handleAt(boxHandles(c), e);
	if (h) S.mode = { type: "crop", kind: "resize", handle: h.id, orig: { ...c } };
	// uncropped, a drag anywhere starts a new crop - there's nothing to move yet
	else if (S.crop && x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) S.mode = { type: "crop", kind: "move", x0: x, y0: y, orig: { ...c } };
	else S.mode = { type: "crop", kind: "new", x0: x, y0: y, orig: { ...c } };
	S.mode.prev = S.crop;
}

function clampBox(b, f) {
	const x1 = clamp(b.x, f.x, f.x + f.w), y1 = clamp(b.y, f.y, f.y + f.h);
	const x2 = clamp(b.x + b.w, f.x, f.x + f.w), y2 = clamp(b.y + b.h, f.y, f.y + f.h);
	return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

function cropMove(m, x, y) {
	const f = fullBox();
	let b;
	if (m.kind === "move") {
		b = { ...m.orig, x: clamp(m.orig.x + x - m.x0, 0, f.w - m.orig.w), y: clamp(m.orig.y + y - m.y0, 0, f.h - m.orig.h) };
	} else if (m.kind === "resize") {
		const e = dragBoxEdges(m.orig, m.handle, x, y);
		b = clampBox(normBox(e.l, e.t, e.r, e.b), f);
	} else {
		b = clampBox(normBox(m.x0, m.y0, x, y), f);
	}
	const x1 = Math.round(b.x), y1 = Math.round(b.y);
	S.crop = { x: x1, y: y1, w: Math.round(b.x + b.w) - x1, h: Math.round(b.y + b.h) - y1 };
	updateCropInfo();
	requestRender();
}

function finishCrop(m) {
	const c = S.crop;
	if (!c || c.w < 4 || c.h < 4) S.crop = m.prev; // a click, not a drag
	else if (c.x === 0 && c.y === 0 && c.w === S.image.width && c.h === S.image.height) S.crop = null;
	commit();
	renderPanel();
	requestRender();
}

// --- pointer input ---

canvas.addEventListener("pointerdown", (e) => {
	if (!S.image || e.button === 2) return;
	closeMenu();
	canvas.setPointerCapture(e.pointerId);
	const [x, y] = toImage(e);
	if (S.editing) {
		finishText();
		if (S.tool === "text") return;
	}
	if (e.button === 1 || S.space || S.tool === "hand") {
		e.preventDefault();
		S.mode = { type: "pan", sx: e.clientX, sy: e.clientY };
		return setCursor();
	}
	if (e.button !== 0) return;
	if (S.tool === "crop") return startCrop(x, y, e);
	if (S.tool === "polyline") return polyDown(x, y);

	// the selected shape's handles work from any tool
	const one = single();
	if (one) {
		const h = handleAt(handles(one), e);
		if (h) {
			S.mode = { type: "resize", id: one.id, handle: h.id, orig: structuredClone(one) };
			return;
		}
	}

	if (S.tool === "select") {
		const hit = shapeAt(x, y);
		if (hit) {
			if (e.shiftKey && S.sel.has(hit.id)) {
				S.sel.delete(hit.id);
				return setSel([...S.sel]);
			}
			setSel(e.shiftKey ? [...S.sel, hit.id] : S.sel.has(hit.id) ? [...S.sel] : [hit.id]);
			S.mode = { type: "move", x0: x, y0: y, moved: false, orig: new Map(selected().map((s) => [s.id, structuredClone(s)])) };
		} else {
			if (!e.shiftKey) setSel([]);
			S.mode = { type: "marquee", x0: x, y0: y, x1: x, y1: y, base: new Set(S.sel) };
		}
		return;
	}
	if (S.tool === "text") {
		const hit = shapeAt(x, y, (s) => s.type === "text");
		return hit ? startEdit(hit, false) : newText(x, y);
	}
	if (S.tool === "step") return placeStep(x, y);

	S.drawing = createShape(S.tool, x, y);
	S.mode = { type: "draw", x0: r2(x), y0: r2(y) };
	setSel([]);
});

canvas.addEventListener("pointermove", (e) => {
	if (!S.image) return;
	const [x, y] = toImage(e);
	const m = S.mode;
	if (!m) {
		if (S.tool === "polyline" && S.drawing) polyMove(x, y, e.shiftKey);
		return hoverCursor(e, x, y);
	}
	switch (m.type) {
		case "pan":
			// incremental, so dragging back from the pan limit responds right away
			S.view.x += e.clientX - m.sx;
			S.view.y += e.clientY - m.sy;
			m.sx = e.clientX;
			m.sy = e.clientY;
			measureStage();
			clampView(S.tool === "crop" ? fullBox() : cropBox());
			break;
		case "draw":
			updateDraw(S.drawing, m.x0, m.y0, x, y, e.shiftKey);
			break;
		case "move": {
			let dx = x - m.x0, dy = y - m.y0;
			if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
			if (!m.moved && Math.hypot(dx, dy) * S.view.z < 2) return;
			m.moved = true;
			for (const [id, o] of m.orig) {
				const c = structuredClone(o);
				moveShape(c, dx, dy);
				S.shapes[byId(id)] = c;
			}
			break;
		}
		case "resize":
			S.shapes[byId(m.id)] = applyHandle(m.orig, m.handle, x, y, e.shiftKey);
			break;
		case "marquee": {
			m.x1 = x;
			m.y1 = y;
			const box = normBox(m.x0, m.y0, x, y);
			S.sel = new Set([...m.base, ...S.shapes.filter((s) => boxesIntersect(visualBounds(s), box)).map((s) => s.id)]);
			break;
		}
		case "crop":
			cropMove(m, x, y);
			break;
	}
	requestRender();
});

function endPointer(e) {
	const m = S.mode;
	S.mode = null;
	if (!m) return;
	switch (m.type) {
		case "draw": finishDraw(); break;
		case "move": if (m.moved) commit(); break;
		case "resize": commit(); break;
		case "marquee": renderPanel(); break;
		case "crop": finishCrop(m); break;
	}
	requestRender();
	if (e.type === "pointerup") hoverCursor(e, ...toImage(e));
	else setCursor();
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);

canvas.addEventListener("dblclick", (e) => {
	if (S.tool === "polyline" && S.drawing) return finishPoly(true);
	if (S.tool === "select") {
		const hit = shapeAt(...toImage(e), (s) => s.type === "text");
		if (hit) startEdit(hit, false);
	}
});

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

stage.addEventListener("wheel", (e) => {
	if (!S.image) return;
	e.preventDefault();
	const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? stageH : 1;
	if (e.ctrlKey || e.metaKey) {
		const [ax, ay] = stagePoint(e);
		setZoom(S.view.z * Math.exp(-e.deltaY * unit * 0.0015), ax, ay);
	} else {
		let dx = e.deltaX * unit, dy = e.deltaY * unit;
		if (e.shiftKey && !dx) [dx, dy] = [dy, 0];
		S.view.x -= dx;
		S.view.y -= dy;
		clampView(S.tool === "crop" ? fullBox() : cropBox());
		requestRender();
	}
}, { passive: false });

// --- keyboard ---

window.addEventListener("keydown", (e) => {
	if (!S.image) return;
	if (e.target.closest?.("input, select, textarea")) return;
	const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
	const mod = e.ctrlKey || e.metaKey;

	if (k === " ") {
		e.preventDefault();
		if (!S.space) {
			S.space = true;
			if (!S.mode) setCursor();
		}
		return;
	}
	if (mod) {
		const actions = {
			z: () => (e.shiftKey ? redo() : undo()),
			y: redo,
			s: () => exportImage("png"),
			a: () => { setTool("select"); setSel(S.shapes.map((s) => s.id)); },
			d: duplicateSelected,
			"=": () => zoomStep(1),
			"+": () => zoomStep(1),
			"-": () => zoomStep(-1),
			"0": () => fit("all"),
		};
		if (actions[k]) {
			e.preventDefault();
			actions[k]();
		}
		return;
	}
	if (e.altKey) return;
	const step = e.shiftKey ? 10 : 1;
	switch (k) {
		case "+": case "=": zoomStep(1); return;
		case "-": case "_": zoomStep(-1); return;
		case "0": fit("all"); return;
		case "1": setZoom(1); return;
		case "Delete": case "Backspace": e.preventDefault(); deleteSelected(); return;
		case "Escape":
			if (!dlMenu.hidden) closeMenu();
			else if (S.drawing && S.tool === "polyline") { S.drawing = null; requestRender(); }
			else setSel([]);
			return;
		case "Enter":
			if (S.drawing && S.tool === "polyline") finishPoly(true);
			else if (single()?.type === "text") startEdit(single(), false);
			return;
		case "ArrowLeft": e.preventDefault(); nudge(-step, 0); return;
		case "ArrowRight": e.preventDefault(); nudge(step, 0); return;
		case "ArrowUp": e.preventDefault(); nudge(0, -step); return;
		case "ArrowDown": e.preventDefault(); nudge(0, step); return;
	}
	const tool = TOOLS.find((t) => t !== "-" && t.key === k);
	if (tool) setTool(tool.id);
});

window.addEventListener("keyup", (e) => {
	if (e.key === " " && S.space) {
		e.preventDefault();
		S.space = false;
		if (!S.mode) setCursor();
	}
});
window.addEventListener("blur", () => {
	S.space = false;
	setCursor();
});

// --- right panel ---

const PROP_ORDER = ["stroke", "fill", "width", "dash", "headStart", "closed", "font", "size", "bold", "block"];

function renderPanel() {
	panel.replaceChildren();
	if (!S.image) return;
	if (S.tool === "crop") return cropPanel();

	const sel = selected();
	const toolType = TOOL[S.tool].type;
	let keys, value, title, types;
	if (sel.length) {
		types = new Set(sel.map((s) => s.type));
		keys = PROP_ORDER.filter((k) => sel.some((s) => PROPS[s.type].includes(k) || (k === "headStart" && PROPS[s.type].includes("headEnd"))));
		value = (k) => sel.find((s) => k in s)?.[k];
		const one = sel[0];
		title = sel.length === 1
			? (one.type === "line" && (one.headEnd || one.headStart) ? "arrow" : TYPE_LABEL[one.type])
			: `${sel.length} selected`;
	} else if (toolType) {
		types = new Set([toolType]);
		keys = PROP_ORDER.filter((k) => PROPS[toolType].includes(k));
		value = (k) => S.settings[S.tool][k];
		title = TOOL[S.tool].label;
	}

	panel.append(el("h2", {}, title || TOOL[S.tool].label));
	if (keys) for (const k of keys) panel.append(control(k, value, types));

	if (sel.length) {
		panel.append(el("button", { class: "btn danger", type: "button", html: `${icon("trash")}<span>delete</span>`, onclick: deleteSelected }));
		return;
	}
	for (const h of HINTS[S.tool] || []) panel.append(el("p", { class: "hint" }, h));
	if (S.tool === "select" || S.tool === "hand") panel.append(el("hr"), shortcuts());
}

function shortcuts() {
	const rows = [
		["space+drag", "pan"],
		["ctrl+wheel", "zoom"],
		["+ / -", "zoom in / out"],
		["0 / 1", "fit / 100%"],
		["ctrl+z / y", "undo / redo"],
		["del", "delete selection"],
		["arrows", "nudge (shift: 10px)"],
		["ctrl+d", "duplicate"],
		["ctrl+s", "download png"],
		["ctrl+v", "paste a new image"],
	];
	const dl = el("dl", { class: "keys" });
	for (const [k, v] of rows) dl.append(el("dt", {}, k), el("dd", {}, v));
	for (const t of TOOLS) if (t !== "-") dl.append(el("dt", {}, t.key), el("dd", {}, t.label));
	return dl;
}

function field(label, ...children) {
	return el("div", { class: "field" }, el("div", { class: "label" }, ...[].concat(label)), ...children);
}

function colorField(label, k, current, allowNone) {
	const cur = (current || "").toLowerCase();
	const grid = el("div", { class: "swatches" });
	if (allowNone) {
		grid.append(el("button", { type: "button", class: "swatch none", title: "none", "aria-label": "none", "aria-pressed": String(!current), onclick: () => { setProp(k, null); renderPanel(); } }));
	}
	for (const c of PALETTE) {
		grid.append(el("button", {
			type: "button", class: "swatch", style: `background:${c}`, title: c, "aria-label": c,
			"aria-pressed": String(cur === c), onclick: () => { setProp(k, c); renderPanel(); },
		}));
	}
	const custom = !!cur && !PALETTE.includes(cur);
	const input = el("input", {
		type: "color", value: /^#[0-9a-f]{6}$/.test(cur) ? cur : "#e53935", "aria-label": "custom color",
		oninput: (e) => setProp(k, e.target.value, false),
		onchange: (e) => { setProp(k, e.target.value); renderPanel(); },
	});
	grid.append(el("span", { class: "swatch custom", title: "custom color", "aria-pressed": String(custom), style: custom ? `background:${cur}` : null }, input));
	return field(label, grid);
}

function rangeField(label, k, v, min, max) {
	const out = el("output", {}, String(v));
	const range = el("input", {
		type: "range", min, max, step: 1, value: v, "aria-label": label,
		oninput: (e) => { out.textContent = e.target.value; setProp(k, +e.target.value, false); },
		onchange: (e) => setProp(k, +e.target.value),
	});
	return field([label, out], range);
}

function segField(label, options) {
	return field(label, el("div", { class: "seg" }, ...options.map(([text, pressed, onclick]) =>
		el("button", { type: "button", "aria-pressed": String(pressed), onclick: () => { onclick(); renderPanel(); } }, text))));
}

function control(k, value, types) {
	const onlyText = types.size === 1 && types.has("text");
	const v = value(k);
	switch (k) {
		case "stroke":
			return colorField(onlyText ? "text color" : "color", k, v, false);
		case "fill":
			return colorField(onlyText ? "background" : types.has("polyline") && types.size === 1 ? "fill (when closed)" : "fill", k, v, true);
		case "width":
			return rangeField("width", k, v, 1, types.has("highlighter") ? 80 : 40);
		case "dash":
			return segField("style", [["solid", !v, () => setProp(k, false)], ["dashed", !!v, () => setProp(k, true)]]);
		case "headStart": {
			const end = value("headEnd");
			return segField("arrowheads", [
				["start", !!v, () => setProp("headStart", !v)],
				["end", !!end, () => setProp("headEnd", !end)],
			]);
		}
		case "closed":
			return segField("shape", [["open", !v, () => setProp(k, false)], ["closed", !!v, () => setProp(k, true)]]);
		case "font": {
			const sel = el("select", { "aria-label": "font", onchange: (e) => setProp(k, e.target.value) },
				...Object.entries(FONTS).map(([id, f]) => el("option", { value: id, selected: id === v }, f.label)));
			return field("font", sel);
		}
		case "size": {
			const isStep = types.has("step") && !types.has("text");
			const [min, max] = isStep ? [10, 80] : [8, 200];
			const num = el("input", {
				type: "number", min, max, value: v, "aria-label": "size",
				onchange: (e) => {
					const n = clamp(Math.round(+e.target.value || v), min, max);
					e.target.value = n;
					range.value = n;
					setProp(k, n);
				},
			});
			const range = el("input", {
				type: "range", min, max, step: 1, value: v, "aria-label": "size",
				oninput: (e) => { num.value = e.target.value; setProp(k, +e.target.value, false); },
				onchange: (e) => setProp(k, +e.target.value),
			});
			return field("size", el("div", { class: "row" }, range, num));
		}
		case "bold":
			return segField("weight", [["regular", !v, () => setProp(k, false)], ["bold", !!v, () => setProp(k, true)]]);
		case "block":
			return rangeField("block size", k, v, 4, 64);
	}
	return null;
}

// apply a setting to the selection and to the current tool's defaults
function setProp(k, v, final = true) {
	const sel = selected().filter((s) => PROPS[s.type].includes(k));
	for (const s of sel) s[k] = v;
	const type = TOOL[S.tool].type;
	if (type && PROPS[type].includes(k)) {
		S.settings[S.tool][k] = v;
		saveSettings();
	}
	if (sel.length && final) commit();
	requestRender();
}

function updateCropInfo() {
	const info = panel.querySelector(".crop-info");
	const c = cropBox();
	if (info) info.textContent = `${c.w} × ${c.h} px`;
}

function cropPanel() {
	const c = cropBox();
	panel.append(
		el("h2", {}, "crop"),
		field("size", el("div", { class: "crop-info" }, `${c.w} × ${c.h} px`)),
		el("p", { class: "hint" }, "drag to set the crop area, drag the handles or the area itself to adjust"),
		el("p", { class: "hint" }, "annotations are kept - the crop only sets what gets exported"),
		el("div", { class: "field" }, el("button", { class: "btn", type: "button", disabled: !S.crop, onclick: () => { S.crop = null; commit(); renderPanel(); requestRender(); } }, "reset crop")),
		el("button", { class: "btn", type: "button", onclick: () => { setTool("select"); fit("all"); } }, "done"),
	);
}

// --- loading, closing ---

function stamp() {
	const d = new Date();
	const p = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

async function loadImage(file, name = file?.name) {
	if (!file || !file.type.startsWith("image/")) return toast("that doesn't look like an image");
	if (isDirty() && !confirm("replace the current image? your annotations will be lost")) return;
	const url = URL.createObjectURL(file);
	const img = new Image();
	img.src = url;
	try {
		await img.decode();
	} catch {
		URL.revokeObjectURL(url);
		return toast("couldn't read that image");
	}
	if (S.imageUrl) URL.revokeObjectURL(S.imageUrl);
	settleInteractions();
	Object.assign(S, { image: img, imageUrl: url, shapes: [], crop: null, sel: new Set(), drawing: null, editing: null, mode: null });
	S.name = (name || "").replace(/\.[^.]+$/, "") || `image-${stamp()}`;
	nextId = 1;
	clearPixelCache();
	welcome.hidden = true;
	editor.hidden = false;
	resetHistory();
	renderPanel();
	fit("all");
}

function closeImage() {
	settleInteractions();
	if (isDirty() && !confirm("close the image? your annotations will be lost")) return;
	if (S.imageUrl) URL.revokeObjectURL(S.imageUrl);
	Object.assign(S, { image: null, imageUrl: null, shapes: [], crop: null, sel: new Set(), drawing: null, mode: null });
	closeMenu();
	editor.hidden = true;
	welcome.hidden = false;
	fileInput.value = "";
}

// --- export ---

function toBlob(c, type, quality) {
	return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("export failed"))), type, quality));
}

async function renderExport(opaque) {
	settleInteractions();
	await Promise.all(S.shapes.filter((s) => s.type === "text" || s.type === "step").map((s) =>
		document.fonts.load(s.type === "text" ? fontString(s) : `700 ${s.size}px ${FONTS.sans.css}`, s.text || "0123456789").catch(() => {})));
	const c = cropBox();
	const out = document.createElement("canvas");
	out.width = c.w;
	out.height = c.h;
	const o = out.getContext("2d");
	if (opaque) {
		o.fillStyle = "#fff";
		o.fillRect(0, 0, c.w, c.h);
	}
	o.translate(-c.x, -c.y);
	o.imageSmoothingQuality = "high";
	o.drawImage(S.image, 0, 0);
	for (const s of S.shapes) drawShape(o, s, S.image);
	return out;
}

async function exportImage(kind) {
	if (!S.image) return;
	closeMenu();
	try {
		if (kind === "clipboard") {
			// the promise goes straight into ClipboardItem, so Safari still sees the click
			const blob = renderExport(false).then((c) => toBlob(c, "image/png"));
			await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
			toast("copied to clipboard");
		} else {
			const jpg = kind === "jpg";
			const blob = await toBlob(await renderExport(jpg), jpg ? "image/jpeg" : "image/png", 0.92);
			const a = el("a", { href: URL.createObjectURL(blob), download: `${S.name}-annotated.${kind}` });
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 10000);
		}
		savedState = snapshot();
	} catch (err) {
		console.error(err);
		toast(kind === "clipboard" ? "copying images isn't supported here - use download" : "export failed");
	}
}

// --- top bar ---

function closeMenu() {
	dlMenu.hidden = true;
	dlBtn.setAttribute("aria-expanded", "false");
}

dlBtn.addEventListener("click", () => {
	const open = dlMenu.hidden;
	dlMenu.hidden = !open;
	dlBtn.setAttribute("aria-expanded", String(open));
});
dlMenu.addEventListener("click", (e) => {
	const b = e.target.closest("[data-export]");
	if (b) exportImage(b.dataset.export);
});
document.addEventListener("pointerdown", (e) => {
	if (!e.target.closest(".menu-wrap")) closeMenu();
});
undoBtn.addEventListener("click", undo);
redoBtn.addEventListener("click", redo);
$("#close").addEventListener("click", closeImage);
zoomSel.addEventListener("change", () => {
	const v = zoomSel.value;
	if (v === "fit-w") fit("w");
	else if (v === "fit-h") fit("h");
	else if (v !== "current") setZoom(+v);
	updateZoomUI();
	zoomSel.blur();
});

// --- file input, drag & drop, paste ---

$("#open-btn").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => fileInput.files[0] && loadImage(fileInput.files[0]));

let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
window.addEventListener("dragenter", (e) => {
	if (!hasFiles(e)) return;
	dragDepth++;
	document.body.classList.add("dragging");
});
window.addEventListener("dragleave", (e) => {
	if (!hasFiles(e)) return;
	dragDepth = Math.max(0, dragDepth - 1);
	if (!dragDepth) document.body.classList.remove("dragging");
});
window.addEventListener("dragover", (e) => {
	if (hasFiles(e)) e.preventDefault();
});
window.addEventListener("drop", (e) => {
	if (!hasFiles(e)) return;
	e.preventDefault();
	dragDepth = 0;
	document.body.classList.remove("dragging");
	const f = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
	f ? loadImage(f) : toast("that doesn't look like an image");
});

window.addEventListener("paste", (e) => {
	if (e.target.closest?.("textarea, input")) return;
	const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
	if (!item) return;
	e.preventDefault();
	loadImage(item.getAsFile(), `screenshot-${stamp()}`);
});

window.addEventListener("beforeunload", (e) => {
	if (isDirty()) e.preventDefault();
});

// --- init ---

const toolsEl = $("#tools");
for (const t of TOOLS) {
	if (t === "-") {
		toolsEl.append(el("hr"));
		continue;
	}
	toolsEl.append(el("button", {
		type: "button", class: "icon-btn", "data-tool": t.id, title: `${t.label} (${t.key})`, "aria-label": t.label,
		"aria-pressed": String(t.id === S.tool), html: icon(t.id), onclick: () => setTool(t.id),
	}));
}
for (const e of document.querySelectorAll("[data-icon]")) e.innerHTML = icon(e.dataset.icon);

// clicks shouldn't move keyboard focus onto buttons - space would "click" them instead of panning,
// and a text being typed would lose focus when picking a color
document.addEventListener("mousedown", (e) => {
	if (e.target.closest("input, select, textarea")) return;
	if (e.target.closest("button")) e.preventDefault();
});

new ResizeObserver(requestRender).observe(stage);
document.fonts.addEventListener?.("loadingdone", requestRender);
