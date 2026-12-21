/*
 * 大棍棋专用 AI：迭代加深 Negamax + Alpha-Beta
 * ============================================================
 * 规则实现完全以 dagun.js 的 Dagun 类为准（不修改游戏逻辑）。
 *
 * 专门针对大棍棋的设计：
 *   1. 位棋盘（两个 25 位 bitboard）实现高速合法性判断与成项检测；
 *   2. “成项”预计算为 36 条范围（5 行 + 5 列 + 10 条长度>=3 的斜线
 *      + 16 个 2×2 小方阵），与 Dagun.getRelevantRanges / isItem 完全一致；
 *   3. 成项后的连续提子属于同一回合：搜索中同一方继续行动时深度不递减，
 *      把“落子/走子 + 提子”的完整回合一起搜索；
 *   4. 迭代加深、置换表（Zobrist 双 32 位校验）、杀手着法、历史启发、
 *      主要变例（PV）收集；
 *   5. 历史/路径重复检测（重复局面按和棋处理，避免循环）；
 *   6. 大棍棋专用静态评估：子力、临胜阈值（对方少于 3 子判负）、
 *      受保护棋子、待执行提子权、走子阶段机动性、成项威胁（一条线
 *      只差一子即可成项）、潜在成项（差两子）等，均分阶段处理。
 *
 * 用法（浏览器，在 dagun.js 之后加载）：
 *   const ai = new DagunAI({ timeLimitMs: 1000 });
 *   const move = ai.getMove(game);     // 落子/提子返回数字，走子返回 [from, to]
 *   console.log(ai.lastSearch);        // depth / score / nodes / timeMs / pv
 *
 * Node.js：const { DagunAI } = require('./dagun.ai.js');
 */
(function (root) {
	'use strict';

	const SIZE = 5;
	const CELLS = 25;
	const FULL = (1 << CELLS) - 1;
	const WALK_FLAG = 32;                 // <32 为格子动作；>=32 为 [from,to] 走子
	const STAGE_PLACE = 1;
	const STAGE_REMOVE = 2;
	const STAGE_WALK = 3;
	const WIN_SCORE = 1000000;
	const MATE_THRESHOLD = WIN_SCORE - 1000;
	const INF = 1e9;
	const MAX_PLY = 64;
	const TIMEOUT = { aborted: true };

	const DEFAULT_WEIGHTS = {
		material: 100,        // 每多一子的价值
		nearThreshold: 24,    // 走子阶段：对方子数 3/4/5 时接近“少于3子判负”的奖励
		mobility: 8,          // 走子阶段：每多一个合法走到相邻空格的价值
		protection: 10,       // 每个处于成项（不可被提）状态的棋子
		pendingRemoval: 88,   // 当前玩家剩余的每一次提子权
		threat: 48,           // 一条范围只差一子即可成项（按可获得的提子次数加权）
		latent: 7             // 一条范围只差两子成项的潜在价值
	};

	const DEFAULT_OPTIONS = {
		timeLimitMs: 1000,
		maxDepth: 16,
		maxNodes: 0,
		ttSizeBits: 18,
		weights: null,
		keepTTBetweenMoves: false
	};

	/* ------------------------------------------------------------------ *
	 * 预计算：成项范围、邻接、popcount
	 * ------------------------------------------------------------------ */

	function popcount(x) {
		x = x - ((x >>> 1) & 0x55555555);
		x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
		return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
	}

	const ranges = [];
	const rangesByCell = Array.from({ length: CELLS }, function () { return []; });
	const neighborMask = new Int32Array(CELLS);

	function addRange(cells) {
		if (cells.length < 3) return;
		let mask = 0;
		for (let i = 0; i < cells.length; i++) mask |= (1 << cells[i]);
		const r = { mask, len: cells.length, gain: cells.length === 5 ? 2 : 1 };
		const index = ranges.length;
		ranges.push(r);
		for (let i = 0; i < cells.length; i++) rangesByCell[cells[i]].push(index);
	}

	(function buildTables() {
		// 行、列
		for (let r = 0; r < SIZE; r++) {
			const row = [];
			for (let c = 0; c < SIZE; c++) row.push(r * SIZE + c);
			addRange(row);
		}
		for (let c = 0; c < SIZE; c++) {
			const col = [];
			for (let r = 0; r < SIZE; r++) col.push(r * SIZE + c);
			addRange(col);
		}
		// 斜线：与 Dagun.getRelevantRanges 一致，只考虑长度 >= 3 的
		for (let sum = 0; sum <= 8; sum++) {
			const cells = [];
			for (let r = 0; r < SIZE; r++) {
				const c = sum - r;
				if (c >= 0 && c < SIZE) cells.push(r * SIZE + c);
			}
			addRange(cells);
		}
		for (let diff = -4; diff <= 4; diff++) {
			const cells = [];
			for (let r = 0; r < SIZE; r++) {
				const c = r + diff;
				if (c >= 0 && c < SIZE) cells.push(r * SIZE + c);
			}
			addRange(cells);
		}
		// 16 个 2×2 小方阵
		for (let r = 0; r < SIZE - 1; r++) {
			for (let c = 0; c < SIZE - 1; c++) {
				addRange([
					r * SIZE + c, r * SIZE + c + 1,
					(r + 1) * SIZE + c, (r + 1) * SIZE + c + 1
				]);
			}
		}
		// 上下左右相邻
		const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
		for (let i = 0; i < CELLS; i++) {
			const x = i % SIZE;
			const y = (i / SIZE) | 0;
			let mask = 0;
			for (let d = 0; d < 4; d++) {
				const nx = x + dirs[d][0];
				const ny = y + dirs[d][1];
				if (nx >= 0 && nx < SIZE && ny >= 0 && ny < SIZE) mask |= (1 << (ny * SIZE + nx));
			}
			neighborMask[i] = mask;
		}
	})();

	const RANGE_COUNT = ranges.length; // 应为 36

	function protectedBits(bits) {
		let result = 0;
		for (let i = 0; i < RANGE_COUNT; i++) {
			const r = ranges[i];
			if ((bits & r.mask) === r.mask) result |= r.mask;
		}
		return result;
	}

	// 在 bitboard 上计算“落在 cell 后新成项获得的提子次数”（未按可提对方棋子数截断）。
	function rawGainAt(ownBits, cell) {
		let gain = 0;
		const list = rangesByCell[cell];
		for (let i = 0; i < list.length; i++) {
			const r = ranges[list[i]];
			if ((ownBits & r.mask) === r.mask) gain += r.gain;
		}
		return gain;
	}

	function canRemoveAny(p1, p2, player) {
		const opp = player === 1 ? p2 : p1;
		return (opp & ~protectedBits(opp)) !== 0;
	}

	function hasAnyWalkMove(p1, p2, player) {
		const own = player === 1 ? p1 : p2;
		const empty = FULL & ~(p1 | p2);
		let bits = own;
		while (bits) {
			const bit = bits & -bits;
			const idx = 31 - Math.clz32(bit);
			bits ^= bit;
			if (neighborMask[idx] & empty) return true;
		}
		return false;
	}

	function hasAnyMove(state) {
		if (state.stage === STAGE_WALK) {
			if (state.removes > 0) return canRemoveAny(state.p1, state.p2, state.player);
			return hasAnyWalkMove(state.p1, state.p2, state.player);
		}
		if (state.stage === STAGE_REMOVE) return canRemoveAny(state.p1, state.p2, state.player);
		// STAGE_PLACE
		if (state.removes > 0) return canRemoveAny(state.p1, state.p2, state.player);
		return (FULL & ~(state.p1 | state.p2)) !== 0;
	}

	/**
	 * 终局分数（当前行动方视角）；未终局返回 null。
	 * 与 Dagun.getResult 完全对应：
	 *   - 走子阶段某方少于 3 子：该方负
	 *   - 走子阶段无合法着法：轮到的一方负
	 *   - 棋盘满且所有格子都属于某个成项：和棋
	 */
	function terminalScore(state, ply) {
		let result = 0; // 1 黑胜, -1 白胜, 1e-4 和, 0 未结束
		if (state.stage === STAGE_WALK) {
			const count1 = popcount(state.p1);
			const count2 = popcount(state.p2);
			if (count1 < 3) result = -1;
			else if (count2 < 3) result = 1;
			else if (!hasAnyMove(state)) result = -state.player;
		}
		if (result === 0 && (state.p1 | state.p2) === FULL) {
			const occupiedItems = protectedBits(state.p1) | protectedBits(state.p2);
			if (occupiedItems === FULL) result = 1e-4;
		}
		if (result === 0) return null;
		if (result === 1e-4) return 0;
		const currentWins = result === state.player;
		return currentWins ? WIN_SCORE - ply : -WIN_SCORE + ply;
	}

	/* ------------------------------------------------------------------ *
	 * Zobrist：位棋盘按 5 位一块查表，外加行动方/阶段/提子数
	 * ------------------------------------------------------------------ */

	function buildZobrist() {
		let s = 0x6d2b79f5 >>> 0;
		const next = function () {
			s ^= s << 13; s >>>= 0;
			s ^= s >>> 17;
			s ^= s << 5; s >>>= 0;
			return s | 0;
		};
		const chunks = 5;
		const p1Lo = new Int32Array(chunks * 32), p1Hi = new Int32Array(chunks * 32);
		const p2Lo = new Int32Array(chunks * 32), p2Hi = new Int32Array(chunks * 32);
		for (let c = 0; c < chunks; c++) {
			for (let v = 0; v < 32; v++) {
				const idx = c * 32 + v;
				p1Lo[idx] = next(); p1Hi[idx] = next();
				p2Lo[idx] = next(); p2Hi[idx] = next();
			}
		}
		const playerLo = [next(), next()];
		const playerHi = [next(), next()];
		const stageLo = [0, next(), next(), next()];
		const stageHi = [0, next(), next(), next()];
		const removesLo = new Int32Array(32), removesHi = new Int32Array(32);
		for (let i = 0; i < 32; i++) { removesLo[i] = next(); removesHi[i] = next(); }
		return { p1Lo, p1Hi, p2Lo, p2Hi, playerLo, playerHi, stageLo, stageHi, removesLo, removesHi };
	}

	const ZOBRIST = buildZobrist();

	function hashState(p1, p2, player, stage, removes) {
		let lo = 0;
		let hi = 0;
		const z = ZOBRIST;
		for (let c = 0; c < 5; c++) {
			const i1 = c * 32 + ((p1 >>> (c * 5)) & 31);
			const i2 = c * 32 + ((p2 >>> (c * 5)) & 31);
			lo ^= z.p1Lo[i1] ^ z.p2Lo[i2];
			hi ^= z.p1Hi[i1] ^ z.p2Hi[i2];
		}
		const pi = player === 1 ? 0 : 1;
		lo ^= z.playerLo[pi] ^ z.stageLo[stage] ^ z.removesLo[removes & 31];
		hi ^= z.playerHi[pi] ^ z.stageHi[stage] ^ z.removesHi[removes & 31];
		return [lo, hi];
	}

	function boardToBits(board) {
		let p1 = 0;
		let p2 = 0;
		for (let i = 0; i < CELLS; i++) {
			if (board[i] === 1) p1 |= (1 << i);
			else if (board[i] === -1) p2 |= (1 << i);
		}
		return [p1, p2];
	}

	/* ------------------------------------------------------------------ *
	 * 落子 / 提子 / 走子（返回新状态，不修改入参）
	 * ------------------------------------------------------------------ */

	function gainAfter(p1, p2, player, cell) {
		const own = player === 1 ? p1 : p2;
		let gain = rawGainAt(own, cell);
		if (gain > 0) {
			const opp = player === 1 ? p2 : p1;
			const removable = popcount(opp & ~protectedBits(opp));
			if (gain > removable) gain = removable;
		}
		return gain;
	}

	function enterRemoveStage(p1, p2) {
		// 与 Dagun.performAction 满盘后的处理一致
		let removes = 1;
		let stage = STAGE_REMOVE;
		let player = -1;
		if (!canRemoveAny(p1, p2, player)) {
			player = 1;
			if (!canRemoveAny(p1, p2, player)) {
				removes = 0;
				stage = STAGE_WALK;
				player = -1;
			}
		}
		return { stage, removes, player };
	}

	function applyMove(s, move) {
		const player = s.player;
		let p1 = s.p1;
		let p2 = s.p2;
		let stage = s.stage;
		let removes = s.removes;
		let nextPlayer = player;

		if (move >= WALK_FLAG) {
			// 走子：只有 stage===WALK && removes===0 时可能
			const code = move - WALK_FLAG;
			const from = code >> 5;
			const to = code & 31;
			const bitFrom = 1 << from;
			const bitTo = 1 << to;
			if (player === 1) p1 = (p1 & ~bitFrom) | bitTo;
			else p2 = (p2 & ~bitFrom) | bitTo;
			const gain = gainAfter(p1, p2, player, to);
			if (gain > 0) removes = gain;
			else nextPlayer = -player;
			return { p1, p2, player: nextPlayer, stage: STAGE_WALK, removes };
		}

		const cell = move;
		const bit = 1 << cell;

		if (stage === STAGE_PLACE) {
			if (removes === 0) {
				if (player === 1) p1 |= bit; else p2 |= bit;
				removes = gainAfter(p1, p2, player, cell);
			} else {
				if (player === 1) p2 &= ~bit; else p1 &= ~bit;
				removes -= 1;
			}
			const full = (p1 | p2) === FULL;
			if (full && removes === 0) {
				const t = enterRemoveStage(p1, p2);
				stage = t.stage; removes = t.removes; nextPlayer = t.player;
			} else if (removes === 0) {
				nextPlayer = -player;
			} else {
				nextPlayer = player;
			}
			return { p1, p2, player: nextPlayer, stage, removes };
		}

		if (stage === STAGE_REMOVE) {
			if (player === 1) {
				// 黑方提子后进入走子阶段（先切换阶段，再提子并换手）
				stage = STAGE_WALK;
				removes = 0;
				p2 &= ~bit;
				nextPlayer = -1;
			} else {
				p1 &= ~bit;
				nextPlayer = 1;
				if (!canRemoveAny(p1, p2, nextPlayer)) {
					removes = 0;
					stage = STAGE_WALK;
					nextPlayer = -1;
				}
			}
			return { p1, p2, player: nextPlayer, stage, removes };
		}

		// STAGE_WALK && removes > 0：提子
		if (player === 1) p2 &= ~bit; else p1 &= ~bit;
		removes -= 1;
		nextPlayer = removes === 0 ? -player : player;
		return { p1, p2, player: nextPlayer, stage: STAGE_WALK, removes };
	}

	function generateMoves(s, out) {
		let count = 0;
		if (s.stage === STAGE_WALK && s.removes === 0) {
			const own = s.player === 1 ? s.p1 : s.p2;
			const empty = FULL & ~(s.p1 | s.p2);
			let bits = own;
			while (bits) {
				const bit = bits & -bits;
				const from = 31 - Math.clz32(bit);
				bits ^= bit;
				let targets = neighborMask[from] & empty;
				while (targets) {
					const tb = targets & -targets;
					const to = 31 - Math.clz32(tb);
					targets ^= tb;
					out[count++] = WALK_FLAG + (from << 5) + to;
				}
			}
		} else if (s.stage === STAGE_PLACE && s.removes === 0) {
			let empties = FULL & ~(s.p1 | s.p2);
			while (empties) {
				const bit = empties & -empties;
				empties ^= bit;
				out[count++] = 31 - Math.clz32(bit);
			}
		} else {
			// 各种提子：PLACE/WALK 的 removes>0，或满盘 REMOVE 阶段
			const opp = s.player === 1 ? s.p2 : s.p1;
			let targets = opp & ~protectedBits(opp);
			while (targets) {
				const bit = targets & -targets;
				targets ^= bit;
				out[count++] = 31 - Math.clz32(bit);
			}
		}
		return count;
	}

	function moveToAction(move) {
		if (move >= WALK_FLAG) {
			const code = move - WALK_FLAG;
			return [code >> 5, code & 31];
		}
		return move;
	}

	function actionToMove(action) {
		if (Array.isArray(action)) return WALK_FLAG + ((action[0] & 31) << 5) + (action[1] & 31);
		return action;
	}

	/* ------------------------------------------------------------------ *
	 * 搜索器
	 * ------------------------------------------------------------------ */

	class DagunSearch {
		constructor(options) {
			const o = Object.assign({}, DEFAULT_OPTIONS, options || {});
			this.ttBits = Math.max(10, Math.min(22, o.ttSizeBits | 0));
			this.ttSize = 1 << this.ttBits;
			this.ttMask = this.ttSize - 1;
			this.ttHi = new Int32Array(this.ttSize);
			this.ttFlag = new Uint8Array(this.ttSize);
			this.ttDepth = new Int8Array(this.ttSize);
			this.ttScore = new Int32Array(this.ttSize);
			this.ttMove = new Int32Array(this.ttSize);
			this.weights = Object.assign({}, DEFAULT_WEIGHTS);

			this.moveStack = new Array(MAX_PLY);
			this.scoreStack = new Array(MAX_PLY);
			for (let i = 0; i < MAX_PLY; i++) {
				this.moveStack[i] = new Int32Array(128);
				this.scoreStack[i] = new Float64Array(128);
			}
			this.killer1 = new Int32Array(MAX_PLY);
			this.killer2 = new Int32Array(MAX_PLY);
			this.history = new Float64Array(1024);
			this.pathLo = new Int32Array(MAX_PLY + 2);
			this.pathHi = new Int32Array(MAX_PLY + 2);
			this.pvBuffer = new Int32Array(128);

			this.nodes = 0;
			this.deadline = Infinity;
			this.maxNodes = Infinity;
			this.completedDepth = 0;
			this.rootState = null;
			this.historyMap = new Map();
			this.rootMove = 0;
		}

		configure(options) {
			const o = Object.assign({}, DEFAULT_OPTIONS, options || {});
			this.weights = Object.assign({}, DEFAULT_WEIGHTS, o.weights || {});
			return o;
		}

		_clearHeuristics() {
			this.killer1.fill(0);
			this.killer2.fill(0);
			this.history.fill(0);
		}

		setPosition(game) {
			if (!game || game.width !== SIZE || game.height !== SIZE || !Array.isArray(game.board) && !ArrayBuffer.isView(game.board)) {
				throw new Error('DagunAI: 需要 5×5 的 Dagun 局面');
			}
			if (!game.stage) throw new Error('DagunAI: 传入的对象不是 Dagun 局面');
			const bits = boardToBits(game.board);
			this.rootState = {
				p1: bits[0], p2: bits[1],
				player: game.currentPlayer === -1 ? -1 : 1,
				stage: game.stage,
				removes: game.removes | 0
			};
			this.historyMap = new Map();
			const hist = game.history;
			if (Array.isArray(hist)) {
				for (let i = 0; i < hist.length; i++) {
					const h = hist[i];
					if (!h || !h.board || h.board.length !== CELLS || !h.stage) continue;
					const hb = boardToBits(h.board);
					const key = hashState(hb[0], hb[1], h.currentPlayer === -1 ? -1 : 1, h.stage, h.removes | 0);
					if (!this.historyMap.has(key[0])) this.historyMap.set(key[0], key[1]);
				}
			}
		}

		_checkLimits() {
			if (this.completedDepth > 0) {
				if (this.nodes >= this.maxNodes) throw TIMEOUT;
				if (nowMs() >= this.deadline) throw TIMEOUT;
			}
		}

		/* ----------------------------- 评估 ----------------------------- */

		evaluate(state) {
			const w = this.weights;
			const own = state.player === 1 ? state.p1 : state.p2;
			const opp = state.player === 1 ? state.p2 : state.p1;
			const empty = FULL & ~(state.p1 | state.p2);
			const ownCount = popcount(own);
			const oppCount = popcount(opp);

			let score = (ownCount - oppCount) * w.material;

			// 走子阶段的“少于 3 子判负”临近度
			if (state.stage === STAGE_WALK) {
				if (oppCount < 6) score += (6 - oppCount) * w.nearThreshold;
				if (ownCount < 6) score -= (6 - ownCount) * w.nearThreshold;
			}

			// 成项保护 / 威胁 / 潜在成项
			let protectedOwn = 0;
			let protectedOpp = 0;
			let threatOwn = 0;
			let threatOpp = 0;
			let latentOwn = 0;
			let latentOpp = 0;
			const placing = state.stage === STAGE_PLACE && state.removes === 0;
			const walking = state.stage === STAGE_WALK && state.removes === 0;

			for (let i = 0; i < RANGE_COUNT; i++) {
				const r = ranges[i];
				const mask = r.mask;
				const oc = popcount(own & mask);
				const ec = popcount(opp & mask);
				if (ec === 0) {
					if (oc === r.len) { protectedOwn |= mask; continue; }
					if (oc === 0) continue;
					const missing = r.len - oc;
					if (missing === 1) {
						if (placing) threatOwn += r.gain;
						else if (walking) {
							const missBit = mask & ~own;
							const cell = 31 - Math.clz32(missBit);
							if (neighborMask[cell] & own & ~mask) threatOwn += r.gain;
						}
					} else if (missing === 2) latentOwn += r.gain;
				} else if (oc === 0) {
					if (ec === r.len) { protectedOpp |= mask; continue; }
					const missing = r.len - ec;
					if (missing === 1) {
						if (placing) threatOpp += r.gain;
						else if (walking) {
							const missBit = mask & ~opp;
							const cell = 31 - Math.clz32(missBit);
							if (neighborMask[cell] & opp & ~mask) threatOpp += r.gain;
						}
					} else if (missing === 2) latentOpp += r.gain;
				}
				// 双方都有子的范围对任何一方都不可能再成项
			}

			score += (popcount(protectedOwn) - popcount(protectedOpp)) * w.protection;
			score += (threatOwn - threatOpp) * w.threat;
			score += (latentOwn - latentOpp) * w.latent;

			// 当前玩家剩余的提子权（REMOVE 阶段可能出现在叶节点）
			if (state.removes > 0) score += state.removes * w.pendingRemoval;

			// 走子阶段机动性（有提子权时只看提子，不计算行棋）
			if (walking) {
				let ownMoves = 0;
				let oppMoves = 0;
				let bits = own;
				while (bits) {
					const bit = bits & -bits;
					const idx = 31 - Math.clz32(bit);
					bits ^= bit;
					ownMoves += popcount(neighborMask[idx] & empty);
				}
				bits = opp;
				while (bits) {
					const bit = bits & -bits;
					const idx = 31 - Math.clz32(bit);
					bits ^= bit;
					oppMoves += popcount(neighborMask[idx] & empty);
				}
				score += (ownMoves - oppMoves) * w.mobility;
			}

			return score;
		}

		/* --------------------------- 着法排序 --------------------------- */

		_scoreMove(state, move, ttMove, ply, ownBits) {
			if (move === ttMove) return 1e12;
			if (ply < MAX_PLY) {
				if (move === this.killer1[ply]) return 1e10;
				if (move === this.killer2[ply]) return 5e9;
			}
			let tactical = 0;
			if (state.stage === STAGE_WALK && state.removes === 0 && move >= WALK_FLAG) {
				const to = (move - WALK_FLAG) & 31;
				tactical = rawGainAt(ownBits | (1 << to), to);
			} else if (state.stage === STAGE_PLACE && state.removes === 0 && move < WALK_FLAG) {
				tactical = rawGainAt(ownBits | (1 << move), move);
			}
			if (tactical > 0) return 1e11 + tactical * 1000;
			return this.history[move & 1023];
		}

		_orderMoves(state, moves, count, ttMove, ply, ownBits) {
			const scores = this.scoreStack[ply];
			for (let i = 0; i < count; i++) {
				scores[i] = this._scoreMove(state, moves[i], ttMove, ply, ownBits);
			}
		}

		/* ----------------------------- Negamax ----------------------------- */

		negamax(state, depth, alpha, beta, ply) {
			this.nodes++;
			if ((this.nodes & 2047) === 0) this._checkLimits();
			if (ply >= MAX_PLY - 1) return this.evaluate(state);

			const h = hashState(state.p1, state.p2, state.player, state.stage, state.removes);
			const keyLo = h[0];
			const keyHi = h[1];
			for (let i = 0; i < ply; i++) {
				if (this.pathLo[i] === keyLo && this.pathHi[i] === keyHi) return 0;
			}
			if (this.historyMap.size > 0 && this.historyMap.get(keyLo) === keyHi) return 0;
			this.pathLo[ply] = keyLo;
			this.pathHi[ply] = keyHi;

			const terminal = terminalScore(state, ply);
			if (terminal !== null) return terminal;

			if (depth <= 0) return this.evaluate(state);

			const alphaOrig = alpha;
			const betaOrig = beta;
			const idx = keyLo & this.ttMask;
			let ttMove = 0;
			if (this.ttFlag[idx] !== 0 && this.ttHi[idx] === keyHi) {
				ttMove = this.ttMove[idx];
				if (this.ttDepth[idx] >= depth) {
					let s = this.ttScore[idx];
					if (s >= MATE_THRESHOLD) s -= ply;
					else if (s <= -MATE_THRESHOLD) s += ply;
					const flag = this.ttFlag[idx];
					if (flag === 1) return s;
					if (flag === 2) { if (s > alpha) alpha = s; }
					else if (s < beta) beta = s;
					if (alpha >= beta) return s;
				}
			}

			const moves = this.moveStack[ply];
			const count = generateMoves(state, moves);
			if (count === 0) {
				// 正常情况已在 terminalScore 处理；这里兜底视为无着可走者负
				return -WIN_SCORE + ply;
			}
			const ownBits = state.player === 1 ? state.p1 : state.p2;
			this._orderMoves(state, moves, count, ttMove, ply, ownBits);
			const scores = this.scoreStack[ply];

			let best = -INF;
			let bestMove = 0;
			for (let i = 0; i < count; i++) {
				let bi = i;
				let bs = scores[i];
				for (let j = i + 1; j < count; j++) {
					if (scores[j] > bs) { bs = scores[j]; bi = j; }
				}
				if (bi !== i) {
					const tm = moves[i]; moves[i] = moves[bi]; moves[bi] = tm;
					scores[i] = scores[bi]; scores[bi] = bs;
				}
				const m = moves[i];
				const child = applyMove(state, m);
				const same = child.player === state.player;
				let score;
				try {
					if (same) {
						// 同一方继续行动（提子/连续提子）：深度不递减
						score = this.negamax(child, depth, alpha, beta, ply + 1);
					} else {
						score = -this.negamax(child, depth - 1, -beta, -alpha, ply + 1);
					}
				} catch (e) {
					throw e;
				}
				if (score > best) { best = score; bestMove = m; }
				if (score > alpha) {
					alpha = score;
					if (alpha >= beta) {
						if (ply < MAX_PLY) {
							if (this.killer1[ply] !== m) {
								this.killer2[ply] = this.killer1[ply];
								this.killer1[ply] = m;
							}
							const hm = m & 1023;
							this.history[hm] += depth * depth;
							if (this.history[hm] > 1e14) this.history.fill(0);
						}
						break;
					}
				}
			}

			if (this.ttFlag[idx] === 0 || this.ttHi[idx] !== keyHi || this.ttDepth[idx] <= depth) {
				let store = best;
				if (store >= MATE_THRESHOLD) store += ply;
				else if (store <= -MATE_THRESHOLD) store -= ply;
				this.ttHi[idx] = keyHi;
				this.ttDepth[idx] = depth;
				this.ttScore[idx] = store;
				this.ttMove[idx] = bestMove;
				this.ttFlag[idx] = best <= alphaOrig ? 3 : (best >= betaOrig ? 2 : 1);
			}
			return best;
		}

		_extractPv(firstMove, maxLen) {
			const pv = [];
			let state = this.rootState;
			let move = firstMove;
			const buf = this.pvBuffer;
			for (let i = 0; i < maxLen && move; i++) {
				const count = generateMoves(state, buf);
				let legal = false;
				for (let k = 0; k < count; k++) if (buf[k] === move) { legal = true; break; }
				if (!legal) break;
				pv.push(moveToAction(move));
				state = applyMove(state, move);
				const h = hashState(state.p1, state.p2, state.player, state.stage, state.removes);
				const idx = h[0] & this.ttMask;
				if (this.ttFlag[idx] !== 0 && this.ttHi[idx] === h[1]) move = this.ttMove[idx];
				else break;
			}
			return pv;
		}

		search(game, options) {
			const opts = this.configure(options);
			const started = nowMs();
			this.setPosition(game);
			this._clearHeuristics();
			this.nodes = 0;
			this.completedDepth = 0;

			const limit = opts.timeLimitMs;
			this.deadline = limit === Infinity ? Infinity : started + Math.max(0, Number(limit) || 0);
			this.maxNodes = opts.maxNodes > 0 ? opts.maxNodes : Infinity;

			const baseInfo = { move: null, bestMove: 0, score: 0, depth: 0, nodes: 0, timeMs: 0, pv: [], timedOut: false };
			const root = this.rootState;
			const rootBuf = this.moveStack[0];
			const rootCount = generateMoves(root, rootBuf);
			if (rootCount === 0) return baseInfo;
			const rootMoves = new Array(rootCount);
			for (let i = 0; i < rootCount; i++) rootMoves[i] = rootBuf[i];

			const rootHash = hashState(root.p1, root.p2, root.player, root.stage, root.removes);
			this.pathLo[0] = rootHash[0];
			this.pathHi[0] = rootHash[1];

			const rootScore = new Float64Array(1024);
			rootScore.fill(-INF);
			const rootOwnBits = root.player === 1 ? root.p1 : root.p2;
			for (let i = 0; i < rootMoves.length; i++) {
				rootScore[rootMoves[i] & 1023] = this._scoreMove(root, rootMoves[i], 0, 0, rootOwnBits);
			}
			rootMoves.sort(function (a, b) { return rootScore[b & 1023] - rootScore[a & 1023]; });

			let bestMove = rootMoves[0];
			let bestScore = -INF;
			let completedDepth = 0;
			let timedOut = false;
			let lastIterationComplete = false;
			const maxDepth = Math.max(1, opts.maxDepth | 0);

			for (let depth = 1; depth <= maxDepth; depth++) {
				lastIterationComplete = false;
				if (depth > 1) {
					rootMoves.sort(function (a, b) {
						if (a === bestMove) return -1;
						if (b === bestMove) return 1;
						return rootScore[b & 1023] - rootScore[a & 1023];
					});
				}
				if (depth > 1 && nowMs() >= this.deadline) { timedOut = true; break; }

				let alpha = -INF;
				let iterBest = 0;
				let iterScore = -INF;
				let searched = 0;
				let aborted = false;

				for (let i = 0; i < rootMoves.length; i++) {
					const m = rootMoves[i];
					const child = applyMove(root, m);
					const same = child.player === root.player;
					let score;
					try {
						if (same) {
							score = this.negamax(child, depth, alpha, INF, 1);
						} else {
							score = -this.negamax(child, depth - 1, -INF, -alpha, 1);
						}
					} catch (e) {
						if (e === TIMEOUT) { aborted = true; break; }
						throw e;
					}
					searched++;
					rootScore[m & 1023] = score;
					if (score > iterScore) { iterScore = score; iterBest = m; }
					if (score > alpha) alpha = score;
					if (alpha >= MATE_THRESHOLD) break;
				}

				if (searched > 0) {
					bestMove = iterBest;
					bestScore = iterScore;
				}
				if (aborted) { timedOut = true; break; }
				completedDepth = depth;
				this.completedDepth = depth;
				lastIterationComplete = true;
				if (bestScore >= MATE_THRESHOLD || bestScore <= -MATE_THRESHOLD) break;
				if (rootMoves.length === 1) break;
				if (nowMs() >= this.deadline) { timedOut = true; break; }
			}

			if (lastIterationComplete && completedDepth > 0) {
				// 将根节点最佳着法写入置换表，供 PV 提取使用
				const rootIdx = rootHash[0] & this.ttMask;
				this.ttHi[rootIdx] = rootHash[1];
				this.ttDepth[rootIdx] = completedDepth;
				this.ttScore[rootIdx] = bestScore;
				this.ttMove[rootIdx] = bestMove;
				this.ttFlag[rootIdx] = 1;
			}

			const pv = this._extractPv(bestMove, Math.max(1, completedDepth));
			const elapsed = Math.max(0, nowMs() - started);
			const info = {
				move: moveToAction(bestMove),
				bestMove: bestMove,
				score: bestScore,
				depth: completedDepth,
				nodes: this.nodes,
				timeMs: elapsed,
				pv: pv,
				timedOut: timedOut
			};
			this.rootMove = bestMove;
			return info;
		}
	}

	/* ------------------------------------------------------------------ *
	 * 对外接口
	 * ------------------------------------------------------------------ */
	class DagunAI {
		constructor(options) {
			this.options = Object.assign({}, DEFAULT_OPTIONS, options || {});
			if (this.options.weights) this.options.weights = Object.assign({}, DEFAULT_WEIGHTS, this.options.weights);
			this._engine = null;
			this.lastSearch = null;
		}

		setOptions(options) {
			Object.assign(this.options, options || {});
			if (options && options.weights) this.options.weights = Object.assign({}, DEFAULT_WEIGHTS, options.weights);
			return this;
		}

		getMove(game, overrides) {
			const info = this.search(game, overrides);
			return info && info.move !== null && info.move !== undefined ? info.move : null;
		}

		search(game, overrides) {
			const opts = Object.assign({}, this.options, overrides || {});
			if (!this._engine || (overrides && overrides.ttSizeBits && overrides.ttSizeBits !== this.options.ttSizeBits)) {
				this._engine = new DagunSearch(opts);
			}
			const keepTT = overrides && overrides.keepTTBetweenMoves !== undefined
				? overrides.keepTTBetweenMoves
				: this.options.keepTTBetweenMoves;
			if (!keepTT) this._engine.ttFlag.fill(0);
			const info = this._engine.search(game, opts);
			this.lastSearch = info;
			return info;
		}
	}

	const DagunAlphaBetaAI = DagunAI;

	if (typeof module !== 'undefined' && module.exports) {
		module.exports = {
			DagunAI, DagunAlphaBetaAI, DagunSearch,
			DEFAULT_WEIGHTS, DEFAULT_OPTIONS,
			_ranges: ranges, _popcount: popcount, _hashState: hashState,
			_applyMove: applyMove, _generateMoves: generateMoves,
			_terminalScore: terminalScore, _boardToBits: boardToBits
		};
	}
	if (root) {
		root.DagunAI = DagunAI;
		root.DagunAlphaBetaAI = DagunAI;
	}

	function nowMs() {
		if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') return performance.now();
		return Date.now();
	}
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
