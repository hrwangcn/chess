/*
 * 虎跳棋前端控制器：负责棋盘渲染、玩家操作、人机对战与 AI 搜索信息展示。
 * 依赖：tiger.js（规则）、tiger.ai.js（迭代加深 Alpha-Beta AI）
 */
'use strict';

const LEVELS = {
	easy: { label: '入门', timeLimitMs: 300, maxDepth: 12 },
	normal: { label: '标准', timeLimitMs: 800, maxDepth: 16 },
	hard: { label: '困难', timeLimitMs: 2000, maxDepth: 20 },
	master: { label: '大师', timeLimitMs: 4000, maxDepth: 24 }
};

const SIDE_NAMES = { '1': '羊方', '-1': '虎方' };
const AI_WIN_SCORE = 1000000;
const AI_MATE_THRESHOLD = AI_WIN_SCORE - 1000;

// ----------------------------- DOM 引用 -----------------------------
const modeSelect = document.getElementById('modeSelect');
const sideSelect = document.getElementById('sideSelect');
const levelSelect = document.getElementById('levelSelect');
const boardMount = document.getElementById('boardMount');
const panel = document.getElementById('panel');
const infoEl = document.getElementById('info');
const aiStatsEl = document.getElementById('aiStats');
const turnBadge = document.getElementById('turnBadge');
const toggleAIButton = document.getElementById('toggleAI');
const undoButton = document.getElementById('undo');
const restartButton = document.getElementById('restart');
const resultModal = document.getElementById('resultModal');
const resultDialog = resultModal ? resultModal.querySelector('.result-dialog') : null;
const resultMedal = document.getElementById('resultMedal');
const resultTitle = document.getElementById('resultTitle');
const resultDetail = document.getElementById('resultDetail');
const resultAgainButton = document.getElementById('resultAgain');
const resultCloseButton = document.getElementById('resultClose');

// ----------------------------- 对局状态 -----------------------------
let game = null;
let isAIPlaying = false;
let humanSide = 1;
let selected = null;
let lastMove = null;
let thinking = false;
let aiTimer = null;
let epoch = 0;
let dragFrom = null;
let positionCounts = new Map();
let isDrawByRepetition = false;
let lastAISearch = null;
let boardTable = null;
let cellEls = [];
let resultDismissed = false;

const ai = new TigerAI(levelSearchOptions(levelSelect.value));

// ----------------------------- 工具函数 -----------------------------
function levelSearchOptions(level) {
	const lv = LEVELS[level] || LEVELS.normal;
	return { timeLimitMs: lv.timeLimitMs, maxDepth: lv.maxDepth };
}

function applyLevel() {
	const lv = LEVELS[levelSelect.value] || LEVELS.normal;
	ai.setOptions({ timeLimitMs: lv.timeLimitMs, maxDepth: lv.maxDepth });
}

function formatNumber(n) {
	return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function cellName(index) {
	const width = game.width;
	const height = game.height;
	const col = String.fromCharCode(65 + (index % width));
	const row = height - Math.floor(index / width);
	return col + row;
}

function positionKeyOf(state) {
	return state.currentPlayer + '|' + state.board.join(',');
}

// ----------------------------- 终局 / 和棋 -----------------------------
function getOutcome() {
	if (isDrawByRepetition) {
		return { winner: 0, title: '和棋', detail: '同一局面已经出现三次' };
	}
	if (game.isTerminal()) {
		const r = game.getResult();
		if (r === 1) return { winner: 1, title: '羊方获胜', detail: '老虎已被围困，无路可走' };
		if (r === -1) return { winner: -1, title: '虎方获胜', detail: '羊的总数已经低于老虎数量 + 4' };
		if (Math.abs(r - 1e-4) < 1e-9) return { winner: 0, title: '和棋', detail: '双方均无法取胜' };
		return { winner: 0, title: '对局结束', detail: '' };
	}
	const legal = game.getLegalActions();
	if (legal.length === 0) {
		const loser = game.getCurrentPlayer();
		return {
			winner: -loser,
			title: loser === 1 ? '虎方获胜' : '羊方获胜',
			detail: '轮到的一方无子可走'
		};
	}
	return null;
}

function resetPositionCounts() {
	positionCounts = new Map();
	isDrawByRepetition = false;
	recordCurrentPosition();
}

function recordCurrentPosition() {
	const key = positionKeyOf(game);
	const count = (positionCounts.get(key) || 0) + 1;
	positionCounts.set(key, count);
	if (count >= 3) isDrawByRepetition = true;
}

function rebuildPositionCounts() {
	positionCounts = new Map();
	isDrawByRepetition = false;
	const states = game.history.concat([game]);
	for (let i = 0; i < states.length; i++) {
		const key = positionKeyOf(states[i]);
		const count = (positionCounts.get(key) || 0) + 1;
		positionCounts.set(key, count);
		if (count >= 3) isDrawByRepetition = true;
	}
}

// ----------------------------- 交互状态 -----------------------------
function humanCanAct() {
	return !thinking && !getOutcome() && (!isAIPlaying || game.getCurrentPlayer() === humanSide);
}

function aiToMove() {
	return isAIPlaying && !getOutcome() && game.getCurrentPlayer() !== humanSide;
}

function canUndo() {
	if (thinking || !game || game.history.length === 0) return false;
	if (!isAIPlaying) return true;
	for (let i = game.history.length - 1; i >= 0; i--) {
		if (game.history[i].getCurrentPlayer() === humanSide) return true;
	}
	return false;
}

// ----------------------------- 棋盘渲染 -----------------------------
function buildBoard() {
	boardTable = document.createElement('table');
	boardTable.className = 'tiger-board';
	boardTable.id = 'tigerBoard';
	boardTable.setAttribute('role', 'grid');
	boardTable.setAttribute('aria-label', '虎跳棋棋盘');
	boardTable.style.setProperty('--board-cols', String(game.width));
	boardTable.style.setProperty('--board-rows', String(game.height));
	cellEls = [];
	for (let r = 0; r < game.height; r++) {
		const tr = document.createElement('tr');
		tr.setAttribute('role', 'row');
		for (let c = 0; c < game.width; c++) {
			const idx = r * game.width + c;
			const td = document.createElement('td');
			td.id = String(idx);
			td.className = 'cell';
			td.dataset.index = String(idx);
			td.setAttribute('role', 'gridcell');
			td.setAttribute('draggable', 'false');
			tr.appendChild(td);
			cellEls.push(td);
		}
		boardTable.appendChild(tr);
	}
	boardMount.innerHTML = '';
	boardMount.appendChild(boardTable);
}

function renderBoard(actions, canAct) {
	const sources = new Set();
	if (canAct) {
		for (let i = 0; i < actions.length; i++) sources.add(actions[i][0]);
	}
	const targets = new Set();
	if (selected !== null) {
		for (let i = 0; i < actions.length; i++) {
			if (actions[i][0] === selected) targets.add(actions[i][1]);
		}
	}
	const width = game.width;
	for (let i = 0; i < cellEls.length; i++) {
		const td = cellEls[i];
		const v = game.board[i];
		let cls = 'cell';
		if (v > 0) cls += ' goat';
		else if (v === -1) cls += ' tiger';
		if (selected === i) cls += ' selected';
		if (targets.has(i)) {
			const gap = Math.abs(i - selected);
			cls += (gap !== 1 && gap !== width) ? ' target capture-target' : ' target';
		}
		if (lastMove !== null) {
			if (i === lastMove[0]) cls += ' last-from';
			if (i === lastMove[1]) cls += ' last-to';
		}
		td.className = cls;

		let html = '';
		if (v > 0) {
			html = '<span class="piece goat" aria-hidden="true">羊</span>';
			if (v > 1) html += '<span class="stack-badge" aria-hidden="true">×' + v + '</span>';
		} else if (v === -1) {
			html = '<span class="piece tiger" aria-hidden="true">虎</span>';
		}
		// 内容未变时不写 innerHTML，避免拖拽 / 选中的闪烁
		if (td.innerHTML !== html) td.innerHTML = html;

		const row = Math.floor(i / width);
		const col = i % width;
		let label = '第 ' + (row + 1) + ' 行第 ' + (col + 1) + ' 列，';
		if (v > 0) label += '羊 ' + v + ' 只';
		else if (v === -1) label += '老虎';
		else label += '空格';
		if (targets.has(i)) label += '，可以移到此处';
		td.setAttribute('aria-label', label);
		td.setAttribute('aria-selected', selected === i ? 'true' : 'false');
		td.setAttribute('draggable', (canAct && sources.has(i)) ? 'true' : 'false');
		td.tabIndex = canAct ? 0 : -1;
	}
}

function statusText(outcome) {
	if (outcome) return outcome.title + (outcome.detail ? ' · ' + outcome.detail : '');
	const side = game.getCurrentPlayer();
	if (!isAIPlaying) return '轮到' + SIDE_NAMES[side] + '落子';
	if (thinking) return 'AI 思考中 · 正在为' + SIDE_NAMES[-humanSide] + '搜索';
	if (side === humanSide) return '轮到你落子 · 执' + SIDE_NAMES[humanSide];
	return '轮到 AI · 执' + SIDE_NAMES[-humanSide];
}

function renderAIStats() {
	if (thinking) {
		aiStatsEl.innerHTML = '<div class="stat-note">正在迭代加深搜索，请稍候…</div>';
		return;
	}
	const info = lastAISearch;
	if (!info || !info.move) {
		aiStatsEl.textContent = isAIPlaying
			? '等待 AI 落子……'
			: '点击“人机对战”后，AI 将使用迭代加深 Alpha-Beta 搜索应战。';
		return;
	}

	let scoreText;
	if (!Number.isFinite(info.score)) scoreText = '—';
	else if (info.score >= AI_MATE_THRESHOLD) scoreText = '必胜';
	else if (info.score <= -AI_MATE_THRESHOLD) scoreText = '必败';
	else scoreText = (info.score >= 0 ? '+' : '') + (info.score / 100).toFixed(2);

	const timeText = info.timeMs >= 1000
		? (info.timeMs / 1000).toFixed(2) + ' 秒'
		: Math.max(1, Math.round(info.timeMs)) + ' 毫秒';

	let pvText = '—';
	if (info.pv && info.pv.length) {
		pvText = info.pv.slice(0, 8).map(function (p) {
			return cellName(p[0]) + '→' + cellName(p[1]);
		}).join(' · ');
		if (info.pv.length > 8) pvText += ' …';
	}

	aiStatsEl.innerHTML =
		'<div class="stat-grid">' +
			'<div><span>完成深度</span><strong>' + info.depth + '</strong></div>' +
			'<div><span>AI 评分</span><strong>' + scoreText + '</strong></div>' +
			'<div><span>搜索节点</span><strong>' + formatNumber(info.nodes) + '</strong></div>' +
			'<div><span>思考用时</span><strong>' + timeText + '</strong></div>' +
		'</div>' +
		'<div class="pv-line"><span class="pv-label">主变例</span>' + pvText + '</div>' +
		'<div class="stat-note">' +
			(info.timedOut ? '时间到，采用已完成深度的搜索结果' : '已完成最大深度搜索') +
			' · 评分正数表示 AI 占优' +
		'</div>';
}

// ----------------------------- 终局弹窗 -----------------------------
function hideResultModal() {
	if (resultModal) resultModal.hidden = true;
}

function dismissResultModal() {
	resultDismissed = true;
	hideResultModal();
}

function syncResultModal(outcome) {
	if (!resultModal || !resultDialog) return;
	if (!outcome) {
		resultDismissed = false;
		hideResultModal();
		return;
	}
	if (resultDismissed) return;

	const isDraw = outcome.winner === 0;
	resultDialog.dataset.result = isDraw ? 'draw' : 'win';
	resultMedal.textContent = isDraw ? '和' : '胜';
	resultTitle.textContent = outcome.title;

	let detail = outcome.detail || '';
	if (isAIPlaying) {
		const suffix = isDraw ? '与 AI 战成平局' : (outcome.winner === humanSide ? '你赢了！' : 'AI 获胜');
		detail += (detail ? ' · ' : '') + suffix;
	}
	resultDetail.textContent = detail;

	if (resultModal.hidden) {
		resultModal.hidden = false;
		requestAnimationFrame(function () {
			if (!resultModal.hidden && resultAgainButton) {
				try { resultAgainButton.focus({ preventScroll: true }); } catch (err) { resultAgainButton.focus(); }
			}
		});
	}
}

function playAgainFromResult() {
	hideResultModal();
	resultDismissed = false;
	restartGame();
}

function updateUI() {
	if (!game) return;
	if (!boardTable || cellEls.length !== game.board.length) buildBoard();

	const actions = game.getLegalActions();
	const outcome = getOutcome();
	const canAct = !thinking && !outcome && (!isAIPlaying || game.getCurrentPlayer() === humanSide);
	renderBoard(actions, canAct);

	infoEl.textContent = statusText(outcome);

	toggleAIButton.textContent = isAIPlaying ? '关闭人机' : '人机对战';
	toggleAIButton.setAttribute('aria-pressed', isAIPlaying ? 'true' : 'false');
	toggleAIButton.disabled = thinking;
	undoButton.disabled = !canUndo();
	modeSelect.disabled = thinking;
	sideSelect.disabled = thinking;
	levelSelect.disabled = thinking;
	document.body.classList.toggle('ai-thinking', thinking);

	if (outcome) {
		turnBadge.textContent = '对局结束';
		turnBadge.dataset.tone = 'over';
	} else {
		const side = game.getCurrentPlayer();
		turnBadge.textContent = SIDE_NAMES[side] + '行动';
		turnBadge.dataset.tone = side === 1 ? 'goat' : 'tiger';
	}

	renderAIStats();
	syncResultModal(outcome);
}

// ----------------------------- 对局流程 -----------------------------
function cancelPendingAI() {
	epoch++;
	if (aiTimer !== null) {
		clearTimeout(aiTimer);
		aiTimer = null;
	}
	thinking = false;
}

function scheduleAIMove() {
	if (thinking || !aiToMove()) return;
	epoch++;
	const token = epoch;
	thinking = true;
	updateUI();

	aiTimer = setTimeout(function () {
		aiTimer = null;
		if (token !== epoch) return;
		if (!aiToMove()) {
			thinking = false;
			updateUI();
			return;
		}

		let info = null;
		try {
			info = ai.search(game);
		} catch (err) {
			console.error(err);
			if (token !== epoch) return;
			thinking = false;
			updateUI();
			infoEl.textContent = 'AI 搜索出错：' + (err && err.message ? err.message : String(err));
			return;
		}
		if (token !== epoch) return;

		if (info && info.move) lastAISearch = info;
		thinking = false;

		const legal = game.getLegalActions();
		const isLegal = !!(info && info.move && legal.some(function (a) {
			return a[0] === info.move[0] && a[1] === info.move[1];
		}));
		if (!isLegal) {
			if (legal.length === 0) {
				updateUI();
				return;
			}
			// 理论上不会发生；如搜索引擎返回了非法着法，退回第一个合法着法保证对局能继续
			commitMove(legal[0]);
			return;
		}
		commitMove(info.move);
	}, 40);
}

function commitMove(action) {
	if (!action) return false;
	const legal = game.getLegalActions();
	const isLegal = legal.some(function (a) {
		return a[0] === action[0] && a[1] === action[1];
	});
	if (!isLegal) return false;

	game = game.performAction(action);
	lastMove = [action[0], action[1]];
	selected = null;
	dragFrom = null;
	thinking = false;
	recordCurrentPosition();
	updateUI();

	if (!getOutcome() && aiToMove()) scheduleAIMove();
	return true;
}

function handleCell(index) {
	if (!humanCanAct()) return;
	const actions = game.getLegalActions();
	if (selected !== null) {
		if (selected === index) {
			selected = null;
			updateUI();
			return;
		}
		const isMove = actions.some(function (a) {
			return a[0] === selected && a[1] === index;
		});
		if (isMove) {
			commitMove([selected, index]);
			return;
		}
	}
	let isSource = false;
	for (let i = 0; i < actions.length; i++) {
		if (actions[i][0] === index) { isSource = true; break; }
	}
	selected = isSource ? index : null;
	updateUI();
}

function applyHumanMove(from, to) {
	if (!humanCanAct()) return false;
	return commitMove([from, to]);
}

function toggleAI() {
	if (thinking) return;
	isAIPlaying = !isAIPlaying;
	selected = null;
	if (isAIPlaying) {
		updateUI();
		if (aiToMove()) scheduleAIMove();
	} else {
		cancelPendingAI();
		updateUI();
	}
}

function newGameWithCurrentMode() {
	cancelPendingAI();
	game = new Tiger(Number(modeSelect.value) || 2);
	selected = null;
	lastMove = null;
	lastAISearch = null;
	dragFrom = null;
	resetPositionCounts();
	buildBoard();
	updateUI();
	if (aiToMove()) scheduleAIMove();
}

function restartGame() {
	cancelPendingAI();
	game = game.restart();
	selected = null;
	lastMove = null;
	lastAISearch = null;
	dragFrom = null;
	resetPositionCounts();
	updateUI();
	if (aiToMove()) scheduleAIMove();
}

function undoMove() {
	if (!canUndo()) return;
	cancelPendingAI();
	let target = null;
	if (isAIPlaying) {
		for (let i = game.history.length - 1; i >= 0; i--) {
			if (game.history[i].getCurrentPlayer() === humanSide) {
				target = game.history[i];
				break;
			}
		}
	} else {
		target = game.history[game.history.length - 1];
	}
	if (!target) {
		updateUI();
		return;
	}
	game = target;
	selected = null;
	lastMove = null;
	dragFrom = null;
	isDrawByRepetition = false;
	rebuildPositionCounts();
	updateUI();
	if (aiToMove()) scheduleAIMove();
}

// 原有页面自带的 AI 自我博弈接口（兼容控制台调用）
async function selfPlay(ai1, ai2) {
	cancelPendingAI();
	isAIPlaying = false;
	epoch++;
	const token = epoch;
	game = game.restart();
	selected = null;
	lastMove = null;
	lastAISearch = null;
	resetPositionCounts();
	updateUI();

	const first = ai1 || new TigerAI(levelSearchOptions(levelSelect.value));
	const second = ai2 || first;
	let current = first;
	while (token === epoch && !getOutcome()) {
		const move = current.getMove(game);
		if (!move) break;
		game = game.performAction(move);
		lastMove = [move[0], move[1]];
		if (current.lastSearch) lastAISearch = current.lastSearch;
		recordCurrentPosition();
		updateUI();
		current = current === first ? second : first;
		await new Promise(function (resolve) { setTimeout(resolve, 250); });
	}
}

// 兼容原页面的 checkEnd()：返回终局描述，未结束时返回 undefined
function checkEnd() {
	const outcome = getOutcome();
	return outcome ? outcome.title + (outcome.detail ? '：' + outcome.detail : '') : undefined;
}

// 兼容原页面的 makeMove(startElement, endElement)
function makeMove(start, end) {
	const from = (typeof start === 'number') ? start : parseInt(start && start.id, 10);
	const to = (typeof end === 'number') ? end : parseInt(end && end.id, 10);
	if (Number.isNaN(from) || Number.isNaN(to) || !humanCanAct()) return;
	commitMove([from, to]);
}

// 兼容旧版：供外部读取当前棋盘字符串（调试用）
function tigerBoardText() {
	return game.board.join(',');
}

// ----------------------------- 事件绑定 -----------------------------
modeSelect.addEventListener('change', function () {
	newGameWithCurrentMode();
});

sideSelect.addEventListener('change', function () {
	humanSide = Number(sideSelect.value) === -1 ? -1 : 1;
	selected = null;
	if (isAIPlaying) {
		newGameWithCurrentMode();
	} else {
		updateUI();
	}
});

levelSelect.addEventListener('change', function () {
	applyLevel();
	updateUI();
});

toggleAIButton.addEventListener('click', toggleAI);
undoButton.addEventListener('click', undoMove);
restartButton.addEventListener('click', restartGame);
resultAgainButton.addEventListener('click', playAgainFromResult);
resultCloseButton.addEventListener('click', dismissResultModal);
document.addEventListener('keydown', function (e) {
	if (e.key === 'Escape' && resultModal && !resultModal.hidden) dismissResultModal();
});

panel.addEventListener('click', function (e) {
	const td = e.target && e.target.closest ? e.target.closest('td.cell') : null;
	if (!td) return;
	handleCell(Number(td.dataset.index));
});

panel.addEventListener('keydown', function (e) {
	if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
	const td = e.target && e.target.closest ? e.target.closest('td.cell') : null;
	if (!td) return;
	e.preventDefault();
	handleCell(Number(td.dataset.index));
});

// 鼠标拖拽
panel.addEventListener('dragstart', function (e) {
	const td = e.target && e.target.closest ? e.target.closest('td.cell') : null;
	if (!td || !humanCanAct()) {
		e.preventDefault();
		return;
	}
	const from = Number(td.dataset.index);
	const actions = game.getLegalActions();
	const isSource = actions.some(function (a) { return a[0] === from; });
	if (!isSource) {
		e.preventDefault();
		return;
	}
	dragFrom = from;
	selected = from;
	try {
		e.dataTransfer.effectAllowed = 'move';
		e.dataTransfer.setData('text/plain', String(from));
	} catch (err) { /* 某些旧浏览器只读 dataTransfer，不影响逻辑 */ }
	// 拖拽过程中不重建棋盘，只给源格子加上选中样式，避免打断浏览器拖拽
	td.classList.add('selected');
});

panel.addEventListener('dragover', function (e) {
	if (dragFrom === null) return;
	e.preventDefault();
	try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* ignore */ }
});

panel.addEventListener('drop', function (e) {
	if (dragFrom === null) return;
	e.preventDefault();
	const from = dragFrom;
	dragFrom = null;
	const td = e.target && e.target.closest ? e.target.closest('td.cell') : null;
	if (!td || !humanCanAct()) {
		selected = null;
		updateUI();
		return;
	}
	const to = Number(td.dataset.index);
	const actions = game.getLegalActions();
	const isMove = actions.some(function (a) { return a[0] === from && a[1] === to; });
	if (isMove) {
		commitMove([from, to]);
	} else {
		selected = null;
		updateUI();
	}
});

panel.addEventListener('dragend', function () {
	dragFrom = null;
	selected = null;
	updateUI();
});

// ----------------------------- 初始化 -----------------------------
applyLevel();
newGameWithCurrentMode();
