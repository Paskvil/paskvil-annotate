// 24x24 stroke icons, drawn in currentColor
const P = {
	select: '<path d="M5.5 3.5l13 7.5-6 1.5-3 6z"/>',
	hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
	line: '<path d="M5 19L19 5"/>',
	arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
	polyline: '<path d="M3 18l5-9 5 6 3-9 5 5"/>',
	rect: '<rect x="3.5" y="5.5" width="17" height="13" rx="1"/>',
	ellipse: '<ellipse cx="12" cy="12" rx="9" ry="7"/>',
	freehand: '<path d="M3 17c2.5-5 4.5-10 6.5-10 2.5 0 .5 9 3 9 2 0 3-5 5-5 1.5 0 2 2 3.5 2.5"/>',
	highlighter: '<path d="M9 11l-6 6v3h9l3-3"/><path d="M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
	text: '<path d="M5 7V4.5h14V7M12 4.5v15M9 19.5h6"/>',
	step: '<circle cx="12" cy="12" r="9"/><path d="M10 9.5l2.5-2v9"/>',
	pixelate: '<rect x="3.5" y="3.5" width="17" height="17" rx="1"/><path d="M3.5 3.5h5.7v5.7H3.5zM14.8 3.5h5.7v5.7h-5.7zM9.2 9.2h5.6v5.6H9.2zM3.5 14.8h5.7v5.7H3.5zM14.8 14.8h5.7v5.7h-5.7z" fill="currentColor" stroke="none"/>',
	crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
	undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
	redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
	download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
	close: '<path d="M6 6l12 12M18 6L6 18"/>',
	trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
	image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
};

export function icon(name) {
	return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;
}
