/*
 * 棋贤合 · 通用棋局界面
 * ------------------------------------------------------------
 * 为 game.html?gameType=... 提供与虎跳棋一致的前端体验：
 *   - 统一的视觉与控制区
 *   - 所有棋类的点击/拖拽交互
 *   - MCTS / MiniMax AI 对战（按棋类提供可用选项）
 *   - 悔棋、重新开始、AI 连续行动（大棍棋提子、黑白棋跳过等）
 *
 * 规则实现完全沿用 game.js / connect4.js / othello.js / tictactoe.js /
 * dagun.js / walk4.js / minimax.js / mcts.pure.js，不修改任何游戏逻辑。
 */
'use strict';

// 与原页面一致的顺序与名称，额外把虎跳棋也放进游戏切换下拉框。
const GAME_OPTIONS = [
	{ value: 'donkey', label: '二顶一' },
	{ value: 'connect4', label: '连四棋' },
	{ value: 'tictactoe', label: '井字棋' },
	{ value: 'othello', label: '黑白棋' },
	{ value: 'dagun', label: '大棍棋' },
	{ value: 'tiger', label: '虎跳棋' },
	{ value: 'walk4', label: '走四棋' }
];

const GAME_META = {
	donkey: {
		title: '二顶一',
		subtitle: '四子成线，阵型消子。',
		players: { '1': '黑方', '-1': '白方' },
		tip: '点击绿色高亮的空格落子。落子后按“二顶一”的阵型自动消去对方棋子。',
		rules: [
			{ mark: '黑', tone: 'p1', html: '<b>黑方</b>：先手，在 4×4 棋盘的空格落子。' },
			{ mark: '白', tone: 'p2', html: '<b>白方</b>：后手，落子后按“二顶一”的阵型自动消去对方棋子。' },
			{ mark: '胜', tone: 'goal', html: '<b>目标</b>：率先将己方四子连成一行或一列；若棋盘填满，则比较双方剩余棋子数。' }
		],
		aiKinds: ['mcts', 'minimax']
	},
	connect4: {
		title: '连四棋',
		subtitle: '六行七列，四子连珠。',
		players: { '1': '红方', '-1': '黄方' },
		tip: '选择一列，棋子会落到该列最下方的空格；横、竖或斜方向先连成四子者获胜。',
		rules: [
			{ mark: '红', tone: 'p1', html: '<b>红方</b>：先手，选择一列落子，棋子落到该列最下方的空格。' },
			{ mark: '黄', tone: 'p2', html: '<b>黄方</b>：后手，与红方轮流选列落子。' },
			{ mark: '胜', tone: 'goal', html: '<b>目标</b>：横、竖或斜方向率先连成四子；棋盘填满且无人连四为和棋。' }
		],
		aiKinds: ['mcts']
	},
	tictactoe: {
		title: '井字棋',
		subtitle: '三子成线，步步为先。',
		players: { '1': 'X 方', '-1': 'O 方' },
		tip: '点击任意空格落下 X 或 O；横、竖或斜方向先连成三子者获胜。',
		rules: [
			{ mark: 'X', tone: 'p1', html: '<b>X 方</b>：先手，在 3×3 棋盘的空格落子。' },
			{ mark: 'O', tone: 'p2', html: '<b>O 方</b>：后手，与 X 方轮流落子。' },
			{ mark: '胜', tone: 'goal', html: '<b>目标</b>：横、竖或斜方向先连成三子；九格填满且无人连三为和棋。' }
		],
		aiKinds: ['mcts']
	},
	othello: {
		title: '黑白棋',
		subtitle: '夹子翻转，终局数子。',
		players: { '1': '黑方', '-1': '白方' },
		tip: '点击绿色高亮的合法位置落子，被夹住的对方棋子会翻成己方颜色；无处可下的一方自动跳过。',
		rules: [
			{ mark: '黑', tone: 'p1', html: '<b>黑方</b>：先手，在 8×8 棋盘的合法位置落子，并翻转被夹住的对方棋子。' },
			{ mark: '白', tone: 'p2', html: '<b>白方</b>：后手；若轮到的一方没有合法着法会自动跳过，由对方继续。' },
			{ mark: '胜', tone: 'goal', html: '<b>目标</b>：双方都无合法着法时结束，棋盘上棋子多的一方获胜。' }
		],
		aiKinds: ['mcts']
	},
	dagun: {
		title: '大棍棋',
		subtitle: '布子成项，提子走子。',
		players: { '1': '黑方', '-1': '白方' },
		tip: '布子阶段点击空格落子；成项后点击橙红色高亮的对方棋子提子；满盘后进入走子阶段，先点自己的棋子再点目标格。',
		rules: [
			{ mark: '布', tone: 'p1', html: '<b>布子</b>：双方轮流在 5×5 棋盘落子，落子后若形成横、竖、斜或小方阵的“成项”，可获得提子次数。' },
			{ mark: '提', tone: 'p2', html: '<b>提子</b>：有提子权时，点击橙红色高亮的对方棋子将其提走；棋盘满后进入走子阶段。' },
			{ mark: '胜', tone: 'goal', html: '<b>目标</b>：走子阶段把己方棋子走到相邻空格，再次成项可继续提子；先少于 3 子或无子可走的一方判负。' }
		],
		aiKinds: ['mcts']
	},
	walk4: {
		title: '走四棋',
		subtitle: '四子走阵，落步消子。',
		players: { '1': '黑方', '-1': '白方' },
		tip: '先点击己方棋子，再点击绿色高亮的相邻空格（也可拖拽）。落子后按走四棋阵型自动消去对方棋子。',
		rules: [
			{ mark: '黑', tone: 'p1', html: '<b>黑方</b>：先手，每回合把己方一枚棋子沿横竖方向走一步到相邻空格。' },
			{ mark: '白', tone: 'p2', html: '<b>白方</b>：后手；双方走子后若落点所在行或列形成“一串三、二顶二”等阵型，会消去对方棋子。' },
			{ mark: '胜', tone: 'goal', html: '<b>目标</b>：让对方无子可走即可获胜；若双方各只剩一枚棋子则判和。' }
		],
		aiKinds: ['mcts']
	}
};

const MCTS_OPTIONS = [
	{ value: 'mcts:500', label: 'MCTS 500次' },
	{ value: 'mcts:1000', label: 'MCTS 1000次' },
	{ value: 'mcts:2000', label: 'MCTS 2000次' }
];
const MINIMAX_OPTIONS = [
	{ value: 'minimax:4', label: 'MiniMax 深度4' },
	{ value: 'minimax:6', label: 'MiniMax 深度6' },
	{ value: 'minimax:8', label: 'MiniMax 深度8' }
];
const DAGUN_AI_OPTIONS = [
	{ value: 'dagun:500', label: '大棍 AI · 0.5秒' },
	{ value: 'dagun:1500', label: '大棍 AI · 1.5秒' },
	{ value: 'dagun:3000', label: '大棍 AI · 3秒' }
];
const BOARD_MAX = { 3: 420, 4: 460, 5: 500, 6: 540, 7: 560, 8: 560 };

// ----------------------------- 全局状态 -----------------------------
const QUERY_TYPE = new URLSearchParams(window.location.search).get('gameType');
const GAME_KEY = GAME_META[QUERY_TYPE] ? QUERY_TYPE : 'donkey';
const meta = GAME_META[GAME_KEY];
const WIN_DETAIL = {
	donkey: '四子成线，落定胜局。',
	connect4: '四子连珠，赢下本局。',
	tictactoe: '三子成线，赢下本局。',
	othello: '终局数子，赢下本局。',
	dagun: '成项提子，赢下本局。',
	walk4: '走阵消子，赢下本局。'
};

let type = GAME_KEY;
let game = getGameByType(GAME_KEY);
let ai = null;
let aiValue = 'none';
let humanSide = 1;
let selected = null;
let lastMove = null;
let thinking = false;
let aiTimer = null;
let epoch = 0;
let dragFrom = null;
let hs = [];
let boardTable = null;
let cellEls = [];
let resultDismissed = false;

// ----------------------------- DOM 引用 -----------------------------
const gameTitleEl = document.getElementById('gameTitle');
const gameKickerNameEl = document.getElementById('gameKickerName');
const gameSubtitleEl = document.getElementById('gameSubtitle');
const turnBadge = document.getElementById('turnBadge');
const gameSelect = document.getElementById('gameSelect');
const sideSelect = document.getElementById('sideSelect');
const aiSelect = document.getElementById('aiSelect');
const hintEl = document.getElementById('hint');
const boardMount = document.getElementById('boardMount');
const panel = document.getElementById('panel');
const restartButton = document.getElementById('restart');
const undoButton = document.getElementById('undo');
const aiStatsEl = document.getElementById('aiStats');
const ruleListEl = document.getElementById('ruleList');
const gameTipEl = document.getElementById('gameTip');
const resultModal = document.getElementById('resultModal');
const resultDialog = resultModal ? resultModal.querySelector('.result-dialog') : null;
const resultMedal = document.getElementById('resultMedal');
const resultTitle = document.getElementById('resultTitle');
const resultDetail = document.getElementById('resultDetail');
const resultAgainButton = document.getElementById('resultAgain');
const resultCloseButton = document.getElementById('resultClose');

// ----------------------------- 基础工具 -----------------------------
function getGameByType(key) {
	switch (key) {
		case 'donkey': return new Donkey();
		case 'connect4': return new Connect4();
		case 'othello': return new Othello();
		case 'tictactoe': return new TicTacToe();
		case 'dagun': return new Dagun();
		case 'walk4': return new Walk4();
		default: return new Donkey();
	}
}

function playerName(side) {
	return meta.players[side === -1 || side === '-1' ? '-1' : '1'];
}

function makeOption(value, label) {
	const opt = document.createElement('option');
	opt.value = value;
	opt.textContent = label;
	return opt;
}

function isLegalAction(action, actions) {
	if (Array.isArray(action)) {
		return actions.some(function (a) {
			return Array.isArray(a) && a[0] === action[0] && a[1] === action[1];
		});
	}
	return actions.indexOf(action) !== -1;
}

function aiToMove() {
	return !!(ai && !game.isTerminal() && game.getCurrentPlayer() !== humanSide);
}

function humanCanAct() {
	return !thinking && !game.isTerminal() && (!ai || game.getCurrentPlayer() === humanSide);
}

function canUndo() {
	if (thinking || !game.history || game.history.length === 0) return false;
	if (!ai) return true;
	for (let i = game.history.length - 1; i >= 0; i--) {
		if (game.history[i].getCurrentPlayer() === humanSide) return true;
	}
	return false;
}

function phaseInfo() {
	if (GAME_KEY === 'dagun') {
		if (game.stage === Dagun.PLACE) return game.removes > 0 ? '布子 · 提子×' + game.removes : '布子阶段';
		if (game.stage === Dagun.REMOVE) return game.removes > 0 ? '满盘 · 提子×' + game.removes : '满盘 · 提子';
		if (game.stage === Dagun.WALK) return game.removes > 0 ? '走子 · 提子×' + game.removes : '走子阶段';
		return '对局中';
	}
	return GAME_KEY === 'walk4' ? '行棋阶段' : '落子阶段';
}

function getOutcome() {
	if (!game.isTerminal()) return null;
	const r = game.getResult();
	if (r === 1) return { winner: 1, title: playerName(1) + '获胜' };
	if (r === -1) return { winner: -1, title: playerName(-1) + '获胜' };
	if (Math.abs(r - 1e-4) < 1e-9) return { winner: 0, title: '平局' };
	return { winner: 0, title: '对局结束' };
}

// ----------------------------- 棋盘构建与渲染 -----------------------------
function buildBoard() {
	const width = game.width;
	const height = game.height;
	boardTable = document.createElement('table');
	boardTable.className = 'tiger-board game-board';
	boardTable.id = 'gameBoard';
	boardTable.setAttribute('role', 'grid');
	boardTable.setAttribute('aria-label', meta.title + '棋盘');
	boardTable.style.setProperty('--board-cols', String(width));
	boardTable.style.setProperty('--board-rows', String(height));
	boardTable.style.setProperty('--board-max', (BOARD_MAX[Math.max(width, height)] || 560) + 'px');
	boardTable.style.aspectRatio = width + ' / ' + height;
	cellEls = new Array(width * height);

	// 与原界面一致：board 索引 row 0 在视觉最下方，最上方为 row height-1。
	for (let r = height - 1; r >= 0; r--) {
		const tr = document.createElement('tr');
		tr.setAttribute('role', 'row');
		for (let c = 0; c < width; c++) {
			const idx = r * width + c;
			const td = document.createElement('td');
			td.id = String(idx);
			td.className = 'cell';
			td.dataset.index = String(idx);
			td.setAttribute('role', 'gridcell');
			td.setAttribute('draggable', 'false');
			tr.appendChild(td);
			cellEls[idx] = td;
		}
		boardTable.appendChild(tr);
	}
	boardMount.innerHTML = '';
	boardMount.appendChild(boardTable);
}

function pieceHtml(v) {
	if (GAME_KEY === 'tictactoe') {
		if (v === 1) return '<span class="piece-mark mark-x" aria-hidden="true">X</span>';
		if (v === -1) return '<span class="piece-mark mark-o" aria-hidden="true">O</span>';
		return '';
	}
	if (v === 1) return '<span class="piece-disc p1" aria-hidden="true"></span>';
	if (v === -1) return '<span class="piece-disc p2" aria-hidden="true"></span>';
	return '';
}

function renderBoard(actions, canAct) {
	const arrayPhase = actions.length > 0 && actions.every(function (a) { return Array.isArray(a); });
	const targets = new Map(); // board index -> extra class names
	const clickable = new Set();
	const selectable = new Set();
	const draggable = new Set();

	if (canAct) {
		if (arrayPhase) {
			for (let i = 0; i < actions.length; i++) {
				const from = actions[i][0];
				selectable.add(from);
				clickable.add(from);
				draggable.add(from);
				if (selected !== null && from === selected) {
					targets.set(actions[i][1], 'target');
					clickable.add(actions[i][1]);
				}
			}
		} else if (GAME_KEY === 'connect4') {
			for (let i = 0; i < actions.length; i++) {
				const col = actions[i]; // 合法列号
				for (let r = 0; r < game.height; r++) {
					const idx = r * game.width + col;
					clickable.add(idx);
					if (game.board[idx] === 0) {
						targets.set(idx, 'target');
						break;
					}
				}
			}
		} else {
			const removal = GAME_KEY === 'dagun' && game.removes > 0;
			for (let i = 0; i < actions.length; i++) {
				if (typeof actions[i] !== 'number') continue;
				targets.set(actions[i], removal ? 'target capture-target' : 'target');
				clickable.add(actions[i]);
			}
		}
	}

	for (let i = 0; i < cellEls.length; i++) {
		const td = cellEls[i];
		const v = game.board[i];
		let cls = 'cell';
		if (targets.has(i)) cls += ' ' + targets.get(i);
		if (selected === i) cls += ' selected';
		if (selectable.has(i)) cls += ' selectable';
		if (clickable.has(i)) cls += ' clickable';
		if (lastMove) {
			if (lastMove.from === i) cls += ' last-from';
			if (lastMove.to === i) cls += ' last-to';
		}
		td.className = cls;

		const html = pieceHtml(v);
		if (td.innerHTML !== html) td.innerHTML = html;

		let label = '第' + (game.height - Math.floor(i / game.width)) + '行第' + ((i % game.width) + 1) + '列，';
		if (v === 0) label += '空格';
		else if (GAME_KEY === 'tictactoe') label += (v === 1 ? 'X' : 'O');
		else label += playerName(v);
		if (targets.has(i)) {
			label += targets.get(i).indexOf('capture-target') !== -1 ? '，可以提子' : '，目标位置';
		}
		td.setAttribute('aria-label', label);
		td.setAttribute('aria-selected', selected === i ? 'true' : 'false');
		td.setAttribute('draggable', draggable.has(i) ? 'true' : 'false');
		td.tabIndex = canAct ? 0 : -1;
	}
}

// ----------------------------- 状态文字与侧栏 -----------------------------
function statusText(outcome) {
	if (outcome) {
		return outcome.winner === 0 ? outcome.title + ' · 双方握手言和' : outcome.title + ' · 对局结束';
	}
	const side = game.getCurrentPlayer();
	const phaseSuffix = GAME_KEY === 'dagun' ? ' · ' + phaseInfo() : '';
	if (thinking) return 'AI 思考中 · 正在为' + playerName(side) + '落子' + phaseSuffix;
	if (ai) {
		if (side === humanSide) return '轮到你落子 · ' + playerName(side) + phaseSuffix;
		return '轮到 AI · ' + playerName(side) + phaseSuffix;
	}
	return '轮到 ' + playerName(side) + ' 落子' + phaseSuffix;
}

function renderRuleList() {
	let html = '';
	for (let i = 0; i < meta.rules.length; i++) {
		const rule = meta.rules[i];
		html += '<li><span class="tiger-chip game-rule-chip ' + rule.tone + '" aria-hidden="true">' + rule.mark + '</span>'
			+ '<span>' + rule.html + '</span></li>';
	}
	ruleListEl.innerHTML = html;
}

function renderAIStats(outcome) {
	const option = aiSelect.options[aiSelect.selectedIndex];
	const aiLabel = option ? option.textContent : '';
	const phaseText = outcome ? '对局结束' : phaseInfo();
	if (!ai) {
		aiStatsEl.innerHTML = '<div class="stat-note">当前为双人对弈。在“AI 强度”中选择对手后，即可与电脑对战。</div>'
			+ '<div class="game-phase">' + phaseText + '</div>';
		return;
	}
	const currentText = outcome ? '对局结束' : playerName(game.getCurrentPlayer());
	aiStatsEl.innerHTML =
		'<div class="stat-grid">' +
			'<div><span>AI 强度</span><strong>' + aiLabel + '</strong></div>' +
			'<div><span>玩家执子</span><strong>' + playerName(humanSide) + '</strong></div>' +
			'<div><span>对局阶段</span><strong>' + phaseText + '</strong></div>' +
			'<div><span>当前行动</span><strong>' + currentText + '</strong></div>' +
		'</div>' +
		'<div class="stat-note">' +
			(thinking ? 'AI 正在思考，请稍候…' : outcome ? '对局已结束，可悔棋或重新开始。' : 'AI 会自动走完它的回合。') +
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

	let detail;
	if (isDraw) {
		detail = ai ? '与 AI 战成平局，再来一局分个高下吧。' : '双方握手言和，再来一局分个高下吧。';
	} else {
		detail = WIN_DETAIL[GAME_KEY] || '赢下本局。';
		if (ai) detail += ' · ' + (outcome.winner === humanSide ? '你赢了！' : 'AI 获胜');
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
	restart();
}

function updateUI() {
	if (!boardTable || cellEls.length !== game.board.length) buildBoard();
	const actions = game.getLegalActions();
	const outcome = getOutcome();
	const canAct = !thinking && !outcome && (!ai || game.getCurrentPlayer() === humanSide);
	renderBoard(actions, canAct);

	hintEl.textContent = statusText(outcome);

	restartButton.disabled = false;
	undoButton.disabled = !canUndo();
	gameSelect.disabled = thinking;
	aiSelect.disabled = thinking;
	sideSelect.disabled = thinking || !ai;

	if (outcome) {
		turnBadge.textContent = '对局结束';
		turnBadge.dataset.tone = 'over';
	} else {
		const side = game.getCurrentPlayer();
		turnBadge.textContent = playerName(side) + '行动';
		turnBadge.dataset.tone = side === 1 ? 'goat' : 'tiger';
	}
	renderAIStats(outcome);
	syncResultModal(outcome);
}

// ----------------------------- 落子与 AI -----------------------------
function highlightFor(previous, next, action) {
	if (Array.isArray(action)) return { from: action[0], to: action[1] };
	if (typeof action !== 'number') return null;
	if (GAME_KEY === 'connect4') {
		for (let r = 0; r < next.height; r++) {
			const idx = r * next.width + action;
			if (previous.board[idx] === 0 && next.board[idx] !== 0) return { to: idx };
		}
		return { to: action };
	}
	return { to: action };
}

function commitAction(action, byAI) {
	if (action === null || action === undefined) return false;
	const previous = game;
	let next;
	try {
		next = previous.performAction(action);
	} catch (err) {
		console.error(err);
		thinking = false;
		updateUI();
		return false;
	}
	if (!next || !Array.isArray(next.board)) return false;

	game = next;
	lastMove = highlightFor(previous, next, action);
	hs.push({ player: previous.getCurrentPlayer(), move: action });
	selected = null;
	dragFrom = null;

	if (byAI) {
		if (aiToMove()) {
			// 大棍棋提子、黑白棋跳过等情况下 AI 可能连续行动
			thinking = true;
			epoch++;
			if (aiTimer !== null) { clearTimeout(aiTimer); aiTimer = null; }
			const token = epoch;
			aiTimer = setTimeout(function () { aiStep(token); }, 240);
		} else {
			thinking = false;
		}
		updateUI();
	} else {
		updateUI();
		if (aiToMove()) scheduleAI();
	}
	return true;
}

function scheduleAI() {
	if (thinking || !aiToMove()) return;
	epoch++;
	if (aiTimer !== null) { clearTimeout(aiTimer); aiTimer = null; }
	const token = epoch;
	thinking = true;
	selected = null;
	updateUI();
	aiTimer = setTimeout(function () { aiStep(token); }, 70);
}

function aiStep(token) {
	aiTimer = null;
	if (token !== epoch) return;
	if (!aiToMove()) {
		thinking = false;
		updateUI();
		return;
	}
	let move = null;
	try {
		move = ai.getMove(game);
	} catch (err) {
		console.error(err);
		thinking = false;
		updateUI();
		hintEl.textContent = 'AI 搜索出错：' + (err && err.message ? err.message : String(err));
		return;
	}
	if (token !== epoch) return;
	if (move === null || move === undefined) {
		thinking = false;
		updateUI();
		return;
	}
	const actions = game.getLegalActions();
	if (!isLegalAction(move, actions)) {
		console.warn('AI returned an illegal action; falling back to the first legal action.', move, actions);
		if (actions.length === 0) {
			thinking = false;
			updateUI();
			return;
		}
		move = Array.isArray(actions[0]) ? actions[0].slice() : actions[0];
	}
	commitAction(move, true);
}

function cancelPendingAI() {
	epoch++;
	if (aiTimer !== null) {
		clearTimeout(aiTimer);
		aiTimer = null;
	}
	thinking = false;
}

// ----------------------------- 交互 -----------------------------
function handleCell(index) {
	if (!humanCanAct()) return;
	const actions = game.getLegalActions();
	const arrayPhase = actions.length > 0 && actions.every(function (a) { return Array.isArray(a); });

	if (arrayPhase) {
		if (selected !== null) {
			if (selected === index) {
				selected = null;
				updateUI();
				return;
			}
			const move = actions.find(function (a) {
				return Array.isArray(a) && a[0] === selected && a[1] === index;
			});
			if (move) {
				commitAction([move[0], move[1]], false);
				return;
			}
		}
		const isSource = actions.some(function (a) { return Array.isArray(a) && a[0] === index; });
		selected = isSource ? index : null;
		updateUI();
		return;
	}

	let action = index;
	if (GAME_KEY === 'connect4') action = index % game.width;
	if (actions.indexOf(action) !== -1) commitAction(action, false);
}

function restart() {
	cancelPendingAI();
	game = game.restart();
	selected = null;
	lastMove = null;
	dragFrom = null;
	hs = [];
	updateUI();
	if (aiToMove()) scheduleAI();
}

function undoMove() {
	if (!canUndo()) return;
	cancelPendingAI();
	let target = null;
	if (ai) {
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
	hs = [];
	updateUI();
	if (aiToMove()) scheduleAI();
}

function selectGameFromDropdown() {
	const target = gameSelect.value;
	if (target === 'tiger') {
		window.location.href = 'tiger.html';
	} else {
		window.location.href = 'game.html?gameType=' + encodeURIComponent(target);
	}
}

function applyAISelection() {
	aiValue = aiSelect.value;
	if (aiValue === 'none') {
		ai = null;
	} else {
		const parts = aiValue.split(':');
		const kind = parts[0];
		const param = parseInt(parts[1], 10);
		if (kind === 'dagun') ai = new DagunAI({ timeLimitMs: param, maxDepth: 16 });
		else if (kind === 'mcts') ai = new MctsAI(param);
		else if (kind === 'minimax') ai = new MiniMaxAI(param);
		else ai = null;
	}
	cancelPendingAI();
	game = game.restart();
	selected = null;
	lastMove = null;
	dragFrom = null;
	hs = [];
	updateUI();
	if (aiToMove()) scheduleAI();
}

// ----------------------------- 兼容旧接口 -----------------------------
async function selfPlay(ai1, ai2) {
	cancelPendingAI();
	ai = null;
	game = game.restart();
	selected = null;
	lastMove = null;
	dragFrom = null;
	hs = [];
	updateUI();
	const first = ai1 || new MctsAI(1000);
	const second = ai2 || first;
	let current = first;
	const token = epoch;
	while (token === epoch && !game.isTerminal()) {
		const move = current.getMove(game);
		if (move === null || move === undefined) break;
		const previous = game;
		game = game.performAction(move);
		lastMove = highlightFor(previous, game, move);
		updateUI();
		current = current === first ? second : first;
		await new Promise(function (resolve) { setTimeout(resolve, 400); });
	}
}

// ----------------------------- 初始化与事件 -----------------------------
function init() {
	document.body.dataset.game = GAME_KEY;
	document.title = meta.title + ' · 棋贤合';
	gameTitleEl.textContent = meta.title;
	gameKickerNameEl.textContent = meta.title;
	gameSubtitleEl.textContent = meta.subtitle;
	gameTipEl.textContent = meta.tip;
	renderRuleList();

	for (let i = 0; i < GAME_OPTIONS.length; i++) {
		gameSelect.appendChild(makeOption(GAME_OPTIONS[i].value, GAME_OPTIONS[i].label));
	}
	gameSelect.value = GAME_KEY;

	sideSelect.appendChild(makeOption('1', '先手 · ' + playerName(1)));
	sideSelect.appendChild(makeOption('-1', '后手 · ' + playerName(-1)));
	sideSelect.value = '1';

	aiSelect.appendChild(makeOption('none', '双人对弈'));
	if (GAME_KEY === 'dagun') {
		for (let i = 0; i < DAGUN_AI_OPTIONS.length; i++) aiSelect.appendChild(makeOption(DAGUN_AI_OPTIONS[i].value, DAGUN_AI_OPTIONS[i].label));
	}
	for (let i = 0; i < MCTS_OPTIONS.length; i++) aiSelect.appendChild(makeOption(MCTS_OPTIONS[i].value, MCTS_OPTIONS[i].label));
	if (meta.aiKinds.indexOf('minimax') !== -1) {
		for (let i = 0; i < MINIMAX_OPTIONS.length; i++) aiSelect.appendChild(makeOption(MINIMAX_OPTIONS[i].value, MINIMAX_OPTIONS[i].label));
	}
	aiSelect.value = 'none';

	gameSelect.addEventListener('change', selectGameFromDropdown);
	aiSelect.addEventListener('change', applyAISelection);
	sideSelect.addEventListener('change', function () {
		humanSide = Number(sideSelect.value) === -1 ? -1 : 1;
		if (!ai) {
			updateUI();
			return;
		}
		cancelPendingAI();
		game = game.restart();
		selected = null;
		lastMove = null;
		dragFrom = null;
		hs = [];
		updateUI();
		if (aiToMove()) scheduleAI();
	});
	restartButton.addEventListener('click', restart);
	undoButton.addEventListener('click', undoMove);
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
	panel.addEventListener('dragstart', function (e) {
		const td = e.target && e.target.closest ? e.target.closest('td.cell') : null;
		if (!td || !humanCanAct() || td.getAttribute('draggable') !== 'true') {
			e.preventDefault();
			return;
		}
		const from = Number(td.dataset.index);
		dragFrom = from;
		selected = from;
		try {
			e.dataTransfer.effectAllowed = 'move';
			e.dataTransfer.setData('text/plain', String(from));
		} catch (err) { /* ignore */ }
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
		const move = actions.find(function (a) { return Array.isArray(a) && a[0] === from && a[1] === to; });
		if (move) commitAction([move[0], move[1]], false);
		else { selected = null; updateUI(); }
	});
	panel.addEventListener('dragend', function () {
		dragFrom = null;
		selected = null;
		updateUI();
	});

	buildBoard();
	updateUI();
}

init();
