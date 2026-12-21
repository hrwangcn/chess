/*
 * 虎跳棋专用 AI：迭代加深 Alpha-Beta 搜索
 * ------------------------------------------------------------
 * 规则完全以 tiger.js 的 Tiger 类为准：
 *   - 羊（+1）：每个格子可以向上下左右相邻的空格移动一只羊；
 *     初始的 3/5 只羊堆叠在移动后会留在原地，变成可以逐个派出的“羊群”。
 *   - 虎（-1）：可以走一步到相邻空格，也可以跳过相邻的恰好一只羊落到
 *     两格外的空格并吃掉这只羊（每回合只能吃一只）。
 *   - 羊方把老虎全部堵死则羊胜；羊的总数（board 元素之和）小于 4 时虎胜。
 *
 * AI 特性：
 *   - 迭代加深（受时间 / 最大深度限制）；超时后采用最后一个完整深度的结果，
 *     若当前层已经完整搜过部分根着法，则保留其中更优的着法；
 *   - Negamax + Alpha-Beta 剪枝 + PVS（主变例搜索）；
 *   - 置换表（Zobrist 双 32 位校验）、杀手着法、历史启发；
 *   - 吃子静态搜索（quiescence search），消除“水平线效应”；
 *   - 搜索路径重复检测（避免循环）；
 *   - 针对虎跳棋的势函数：羊群数量、虎的机动性、可吃子威胁、
 *     对虎的封锁与合围等。
 *
 * 用法（浏览器，tiger.js 之后引入本文件）：
 *   const ai = new TigerAI({ timeLimitMs: 800 });
 *   const move = ai.getMove(game);          // [from, to] 或 null
 *   console.log(ai.lastSearch);             // 深度 / 评分 / 节点数 / 主变例
 *
 * 也支持 Node.js：const { TigerAI } = require('./tiger.ai.js');
 */
(function (root) {
	'use strict';

	const INF = 1e9;
	const WIN_SCORE = 1000000;
	const MATE_THRESHOLD = WIN_SCORE - 1000;
	const SEARCH_ABORTED = { aborted: true };
	const MAX_PLY = 64;
	const MAX_STACK = 8;
	const MOVE_SHIFT = 6;
	const MOVE_MASK = (1 << MOVE_SHIFT) - 1;
	const TT_EXACT = 1;
	const TT_LOWER = 2;
	const TT_UPPER = 3;

	const DEFAULT_WEIGHTS = {
		material: 100,          // 每只羊（含尚未派出的羊群）
		tigerMobility: 26,      // 虎的每一个合法着法（走或跳吃）
		tigerThreat: 70,        // 虎当前可以直接跳吃的威胁
		blockNeighbor: 10,      // 羊占据虎相邻格，堵住虎的一步
		blockLanding: 10,       // 羊占据虎的跳吃着陆点
		wallBonus: 14,          // 相邻格与着陆点都被堵死，整条线封死
		coverage: 3,            // 空格旁有羊接应，下一手可补位
		trappedTiger: 1200,     // 已经一只都走不动的虎
		trap1: 260,             // 只剩 1 个着法的虎
		trap2: 70,              // 只剩 2 个着法的虎
		trap3: 12,              // 只剩 3 个着法的虎
		goatMobility: 2         // 羊的机动性（少量）
	};

	const DEFAULT_OPTIONS = {
		timeLimitMs: 1000,
		maxDepth: 16,
		maxNodes: 0,
		ttSizeBits: 19,
		quiescence: true,
		useTT: true,
		useTTScore: true,
		usePVS: true,
		keepTTBetweenMoves: false,
		weights: null
	};

	function nowMs() {
		if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
			return performance.now();
		}
		return Date.now();
	}

	/* ------------------------------------------------------------------ *
	 * 棋盘几何信息：每个格的相邻格、以及“隔一格跳吃”的起点/中点/落点
	 * ------------------------------------------------------------------ */
	const geometryCache = new Map();

	function getGeometry(width, height) {
		const key = width + 'x' + height;
		const cached = geometryCache.get(key);
		if (cached) return cached;

		const n = width * height;
		if (n > MOVE_MASK + 1) {
			throw new Error('TigerAI: 棋盘超过 64 格，暂不支持');
		}
		const dirs = new Array(n);       // [mid, to, mid, to, ...]，to = -1 表示落点越界
		const jumpMid = new Int16Array(1 << (MOVE_SHIFT * 2)).fill(-1);

		const offsets = [[0, -1], [1, 0], [0, 1], [-1, 0]];
		for (let i = 0; i < n; i++) {
			const x = i % width;
			const y = (i / width) | 0;
			const ds = [];
			for (let k = 0; k < 4; k++) {
				const dx = offsets[k][0];
				const dy = offsets[k][1];
				const nx = x + dx;
				const ny = y + dy;
				if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
				const mid = ny * width + nx;
				let to = -1;
				const lx = x + dx * 2;
				const ly = y + dy * 2;
				if (lx >= 0 && lx < width && ly >= 0 && ly < height) {
					to = ly * width + lx;
					jumpMid[(i << MOVE_SHIFT) | to] = mid;
				}
				ds.push(mid, to);
			}
			dirs[i] = Int8Array.from(ds);
		}

		const geo = { width, height, n, dirs, jumpMid };
		geometryCache.set(key, geo);
		return geo;
	}

	/* ------------------------------------------------------------------ *
	 * 搜索器：内部使用 make/unmake，只在根节点生成 [from, to] 数组
	 * ------------------------------------------------------------------ */
	class TigerSearch {
		constructor(options) {
			const o = Object.assign({}, DEFAULT_OPTIONS, options || {});
			this.ttSizeBits = Math.max(10, Math.min(22, o.ttSizeBits | 0));
			this.ttSize = 1 << this.ttSizeBits;
			this.ttMask = this.ttSize - 1;
			this.ttHi = new Int32Array(this.ttSize);
			this.ttFlag = new Uint8Array(this.ttSize);
			this.ttDepth = new Int8Array(this.ttSize);
			this.ttScore = new Int32Array(this.ttSize);
			this.ttMove = new Int32Array(this.ttSize);

			this.moveStack = new Array(MAX_PLY);
			this.scoreStack = new Array(MAX_PLY);
			for (let i = 0; i < MAX_PLY; i++) {
				this.moveStack[i] = new Int32Array(256);
				this.scoreStack[i] = new Float64Array(256);
			}
			this.killer1 = new Int32Array(MAX_PLY);
			this.killer2 = new Int32Array(MAX_PLY);
			this.history = [new Float64Array(4096), new Float64Array(4096)];
			this.pathLo = new Int32Array(MAX_PLY + 2);
			this.pathHi = new Int32Array(MAX_PLY + 2);
			this.pvBuffer = new Int32Array(256);
			this.weights = Object.assign({}, DEFAULT_WEIGHTS);
			this.geo = null;
			this.keysLo = null;
			this.keysHi = null;
			this.keysMaxStack = 0;
			this.board = null;
			this.nodes = 0;
			this.deadline = Infinity;
			this.maxNodes = Infinity;
			this.useQuiescence = true;
			this.useTT = true;
			this.useTTScore = true;
			this.usePVS = true;
			this.completedDepth = 0;
		}

		configure(options) {
			const o = Object.assign({}, DEFAULT_OPTIONS, options || {});
			this.useQuiescence = o.quiescence !== false;
			this.useTT = o.useTT !== false;
			this.useTTScore = o.useTTScore !== false;
			this.usePVS = o.usePVS !== false;
			this.weights = Object.assign({}, DEFAULT_WEIGHTS, o.weights || {});
			return o;
		}

		_buildKeys(maxStack) {
			const n = this.geo.n;
			const count = (maxStack + 2) * n;
			const keysLo = new Int32Array(count);
			const keysHi = new Int32Array(count);
			let s = (0x9e3779b9 ^ (this.geo.width * 73856093) ^ (this.geo.height * 19349663) ^ (maxStack * 83492791)) >>> 0;
			const next = () => {
				s ^= s << 13; s >>>= 0;
				s ^= s >>> 17;
				s ^= s << 5; s >>>= 0;
				return s | 0;
			};
			// code 0 表示空格；其 key 恒为 0。code 1..maxStack 是羊的数量，tigerCode 是虎。
			for (let code = 1; code <= maxStack + 1; code++) {
				const base = code * n;
				for (let cell = 0; cell < n; cell++) {
					keysLo[base + cell] = next();
					keysHi[base + cell] = next();
				}
			}
			this.keysLo = keysLo;
			this.keysHi = keysHi;
			this.keysMaxStack = maxStack;
			this.tigerCode = maxStack + 1;
			this.sideLo = next();
			this.sideHi = next();
			this.ttFlag.fill(0);
		}

		/**
		 * 把 Tiger 局面复制进搜索引擎内部状态，并初始化 Zobrist 哈希。
		 * 不修改传入的 game 对象。
		 */
		setPosition(game) {
			const width = game.width | 0;
			const height = game.height | 0;
			if (width < 3 || height < 3 || width * height > MOVE_MASK + 1) {
				throw new Error('TigerAI: 不支持的棋盘尺寸 ' + width + 'x' + height);
			}
			const geo = getGeometry(width, height);
			if (this.geo !== geo) {
				this.geo = geo;
				this.keysLo = null;
				this.keysHi = null;
			}
			const src = game.board;
			if (!src || src.length !== geo.n) {
				throw new Error('TigerAI: game.board 长度与宽高不符');
			}
			let maxValue = 0;
			let goats = 0;
			let tigers = 0;
			for (let i = 0; i < geo.n; i++) {
				const v = src[i] | 0;
				if (v > maxValue) maxValue = v;
				if (v > 0) goats += v;
				else if (v === -1) tigers++;
			}
			if (Array.isArray(game.history)) {
				for (let h = 0; h < game.history.length; h++) {
					const prev = game.history[h];
					if (!prev || !prev.board || prev.board.length !== geo.n) continue;
					for (let i = 0; i < geo.n; i++) {
						const pv = prev.board[i] | 0;
						if (pv > maxValue) maxValue = pv;
					}
				}
			}
			const maxStack = Math.max(MAX_STACK, maxValue);
			if (!this.keysLo || this.keysMaxStack !== maxStack) this._buildKeys(maxStack);

			this.n = geo.n;
			this.board = new Int8Array(geo.n);
			for (let i = 0; i < geo.n; i++) this.board[i] = src[i] | 0;
			this.side = (game.currentPlayer | 0) === -1 ? -1 : 1;
			this.goats = goats;
			this.tigers = tigers;

			const keysLo = this.keysLo;
			const keysHi = this.keysHi;
			const n = this.n;
			const tigerCode = this.tigerCode;
			// 约定：轮到羊方时多异或一个 side key，轮到虎方则不加。
			let lo = 0;
			let hi = 0;
			if (this.side === 1) {
				lo = this.sideLo;
				hi = this.sideHi;
			}
			for (let cell = 0; cell < n; cell++) {
				const v = this.board[cell];
				if (v === 0) continue;
				const code = v === -1 ? tigerCode : v;
				const off = code * n + cell;
				lo ^= keysLo[off];
				hi ^= keysHi[off];
			}
			this.hashLo = lo;
			this.hashHi = hi;

			// 把对局中已经出现过的局面也纳入“重复即和棋”的判断。
			// 这样双方对“回到旧局面”的价值有统一认识，不会各自只把自己
			// 搜索路径里的重复当作和棋而在实战中来回循环。
			this.historyMap = new Map();
			const hist = game.history;
			if (Array.isArray(hist)) {
				for (let h = 0; h < hist.length; h++) {
					const prev = hist[h];
					if (!prev || !prev.board || prev.board.length !== geo.n) continue;
					const prevSide = (prev.currentPlayer | 0) === -1 ? -1 : 1;
					let hlo = prevSide === 1 ? this.sideLo : 0;
					let hhi = prevSide === 1 ? this.sideHi : 0;
					for (let cell = 0; cell < geo.n; cell++) {
						const v = prev.board[cell] | 0;
						if (v === 0) continue;
						const code = v === -1 ? tigerCode : v;
						const off = code * n + cell;
						hlo ^= keysLo[off];
						hhi ^= keysHi[off];
					}
					if (!this.historyMap.has(hlo)) this.historyMap.set(hlo, hhi);
				}
			}
		}

		/* -------------------------- 走法生成 -------------------------- */

		generateMoves(out) {
			const board = this.board;
			const n = this.n;
			const dirs = this.geo.dirs;
			let count = 0;
			if (this.side === 1) {
				for (let i = 0; i < n; i++) {
					if (board[i] > 0) {
						const ds = dirs[i];
						for (let k = 0; k < ds.length; k += 2) {
							const to = ds[k];
							if (board[to] === 0) out[count++] = (i << MOVE_SHIFT) | to;
						}
					}
				}
			} else {
				const jumpMid = this.geo.jumpMid;
				for (let i = 0; i < n; i++) {
					if (board[i] !== -1) continue;
					const ds = dirs[i];
					for (let k = 0; k < ds.length; k += 2) {
						const mid = ds[k];
						const to = ds[k + 1];
						if (to < 0) {
							if (board[mid] === 0) out[count++] = (i << MOVE_SHIFT) | mid;
							continue;
						}
						const mv = board[mid];
						if (mv === 0) {
							out[count++] = (i << MOVE_SHIFT) | mid;
						} else if (mv === 1 && board[to] === 0) {
							out[count++] = (i << MOVE_SHIFT) | to;
						}
					}
				}
			}
			return count;
		}

		/* ----------------------- 落子 / 撤销落子 ----------------------- */

		makeMove(move) {
			const board = this.board;
			const n = this.n;
			const keysLo = this.keysLo;
			const keysHi = this.keysHi;
			const from = move >>> MOVE_SHIFT;
			const to = move & MOVE_MASK;
			const player = this.side;
			let lo = this.hashLo;
			let hi = this.hashHi;

			if (player === 1) {
				const oldFrom = board[from];
				const newFrom = oldFrom - 1;
				let off = oldFrom * n + from;
				lo ^= keysLo[off]; hi ^= keysHi[off];
				if (newFrom > 0) {
					off = newFrom * n + from;
					lo ^= keysLo[off]; hi ^= keysHi[off];
				}
				board[from] = newFrom;
				off = n + to;
				lo ^= keysLo[off]; hi ^= keysHi[off];
				board[to] = 1;
			} else {
				const code = this.tigerCode;
				let off = code * n + from;
				lo ^= keysLo[off]; hi ^= keysHi[off];
				board[from] = 0;
				off = code * n + to;
				lo ^= keysLo[off]; hi ^= keysHi[off];
				board[to] = -1;
				const mid = this.geo.jumpMid[move];
				if (mid >= 0) {
					off = n + mid;
					lo ^= keysLo[off]; hi ^= keysHi[off];
					board[mid] = 0;
					this.goats--;
				}
			}
			lo ^= this.sideLo; hi ^= this.sideHi;
			this.hashLo = lo; this.hashHi = hi;
			this.side = -player;
		}

		undoMove(move) {
			const board = this.board;
			const n = this.n;
			const keysLo = this.keysLo;
			const keysHi = this.keysHi;
			const from = move >>> MOVE_SHIFT;
			const to = move & MOVE_MASK;
			const mover = -this.side;
			let lo = this.hashLo;
			let hi = this.hashHi;

			if (mover === 1) {
				const curFrom = board[from];
				const oldFrom = curFrom + 1;
				if (curFrom > 0) {
					const off = curFrom * n + from;
					lo ^= keysLo[off]; hi ^= keysHi[off];
				}
				const off2 = oldFrom * n + from;
				lo ^= keysLo[off2]; hi ^= keysHi[off2];
				board[from] = oldFrom;
				const off3 = n + to;
				lo ^= keysLo[off3]; hi ^= keysHi[off3];
				board[to] = 0;
			} else {
				const code = this.tigerCode;
				let off = code * n + from;
				lo ^= keysLo[off]; hi ^= keysHi[off];
				board[from] = -1;
				off = code * n + to;
				lo ^= keysLo[off]; hi ^= keysHi[off];
				board[to] = 0;
				const mid = this.geo.jumpMid[move];
				if (mid >= 0) {
					off = n + mid;
					lo ^= keysLo[off]; hi ^= keysHi[off];
					board[mid] = 1;
					this.goats++;
				}
			}
			lo ^= this.sideLo; hi ^= this.sideHi;
			this.hashLo = lo; this.hashHi = hi;
			this.side = mover;
		}

		/* ------------------------- 局面评估 ------------------------- */

		/**
		 * 从羊方视角给局面打分（越大对羊越有利）。
		 * 搜索中由 negamax 根据行棋方取反。
		 */
		evaluateGoats() {
			const w = this.weights;
			const board = this.board;
			const n = this.n;
			const dirs = this.geo.dirs;
			let score = w.material * this.goats;
			let tigerMoves = 0;
			let jumps = 0;
			let trapped = 0;
			let goatMob = 0;

			for (let i = 0; i < n; i++) {
				const v = board[i];
				if (v === -1) {
					const ds = dirs[i];
					let tm = 0;
					for (let k = 0; k < ds.length; k += 2) {
						const mid = ds[k];
						const to = ds[k + 1];
						const mv = board[mid];
						if (mv === 0) {
							tm++;
							if (w.coverage > 0 && this._hasAdjacentGoat(mid, i)) score += w.coverage;
							if (to >= 0 && board[to] === 0 && w.coverage > 0 && this._hasAdjacentGoat(to, i)) {
								score += w.coverage;
							}
						} else if (mv > 0) {
							// 相邻格被羊堵住：虎不能走一步
							score += w.blockNeighbor;
							if (mv === 1 && to >= 0 && board[to] === 0) {
								// 但可以跳过这只羊：这是一个直接吃子威胁
								tm++;
								jumps++;
							} else {
								// 跳不过去（落点越界 / 被占 / 是羊群）：整条线封死
								score += w.wallBonus;
								if (to >= 0 && board[to] > 0) score += w.blockLanding;
							}
						}
						// mv === -1（另一只虎）时该方向同样被堵住，但不算羊的功劳
					}
					tigerMoves += tm;
					if (tm === 0) {
						score += w.trappedTiger;
						trapped++;
					} else if (tm === 1) score += w.trap1;
					else if (tm === 2) score += w.trap2;
					else if (tm === 3) score += w.trap3;
				} else if (v > 0) {
					const ds = dirs[i];
					for (let k = 0; k < ds.length; k += 2) {
						if (board[ds[k]] === 0) goatMob++;
					}
				}
			}

			score -= w.tigerMobility * tigerMoves;
			score -= w.tigerThreat * jumps;
			score += w.goatMobility * goatMob;
			return score;
		}

		_hasAdjacentGoat(cell, exclude) {
			const board = this.board;
			const ds = this.geo.dirs[cell];
			for (let k = 0; k < ds.length; k += 2) {
				const nb = ds[k];
				if (nb !== exclude && board[nb] > 0) return true;
			}
			return false;
		}

		/* --------------------------- 时间控制 --------------------------- */

		_checkLimits() {
			// 至少让第 1 层迭代完成，避免时间预算极短时返回未评估的着法。
			if (this.completedDepth > 0) {
				if (this.nodes >= this.maxNodes) throw SEARCH_ABORTED;
				if (nowMs() >= this.deadline) throw SEARCH_ABORTED;
			}
		}

		/* --------------------------- 搜索主体 --------------------------- */

		negamax(depth, alpha, beta, ply) {
			this.nodes++;
			if ((this.nodes & 2047) === 0) this._checkLimits();

			const keyLo = this.hashLo;
			const keyHi = this.hashHi;

			// 搜索路径上出现过的局面：按和棋处理（避免无限循环）
			for (let i = 0; i < ply; i++) {
				if (this.pathLo[i] === keyLo && this.pathHi[i] === keyHi) return 0;
			}
			if (this.historyMap && this.historyMap.size > 0 && this.historyMap.get(keyLo) === keyHi) return 0;
			if (ply < MAX_PLY) {
				this.pathLo[ply] = keyLo;
				this.pathHi[ply] = keyHi;
			}

			// 轮到羊方且总数不足 4：虎已经获胜
			if (this.side === 1 && this.goats - this.tigers < 4) return -WIN_SCORE + ply;

			const alphaOrig = alpha;
			const betaOrig = beta;
			const idx = keyLo & this.ttMask;
			let ttMove = 0;
			if (this.useTT && this.ttFlag[idx] !== 0 && this.ttHi[idx] === keyHi) {
				ttMove = this.ttMove[idx];
				if (this.useTTScore && this.ttDepth[idx] >= depth) {
					let s = this.ttScore[idx];
					if (s >= MATE_THRESHOLD) s -= ply;
					else if (s <= -MATE_THRESHOLD) s += ply;
					const flag = this.ttFlag[idx];
					if (flag === TT_EXACT) return s;
					if (flag === TT_LOWER) {
						if (s > alpha) alpha = s;
					} else if (s < beta) {
						beta = s;
					}
					if (alpha >= beta) return s;
				}
			}

			if (depth <= 0) {
				if (this.useQuiescence) return this.quiescence(alpha, beta, ply);
				return this.side === 1 ? this.evaluateGoats() : -this.evaluateGoats();
			}

			const moves = this.moveStack[ply];
			const count = this.generateMoves(moves);
			if (count === 0) return -WIN_SCORE + ply; // 无子可走的一方输（虎被困死 / 羊无路可走）

			this._orderMoves(moves, count, ttMove, ply);
			const scores = this.scoreStack[ply];
			const sideIdx = this.side === 1 ? 0 : 1;
			const hist = this.history[sideIdx];
			const jumpMid = this.geo.jumpMid;
			const isTiger = this.side === -1;

			let best = -INF;
			let bestMove = 0;

			for (let i = 0; i < count; i++) {
				// 惰性选择排序：只挑下一个最好的着法，遇到剪枝就可以提前结束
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
				let score;
				this.makeMove(m);
				try {
					if (i === 0 || !this.usePVS) {
						score = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
					} else {
						// PVS：先用零窗口试探，若确实能改善 alpha 再完整重搜
						score = -this.negamax(depth - 1, -alpha - 1, -alpha, ply + 1);
						if (score > alpha && score < beta) {
							score = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
						}
					}
				} catch (e) {
					this.undoMove(m);
					throw e;
				}
				this.undoMove(m);

				if (score > best) { best = score; bestMove = m; }
				if (score > alpha) {
					alpha = score;
					if (alpha >= beta) {
						// 只把安静着法记入杀手 / 历史启发
						if (!(isTiger && jumpMid[m] >= 0)) {
							if (this.killer1[ply] !== m) {
								this.killer2[ply] = this.killer1[ply];
								this.killer1[ply] = m;
							}
							hist[m] += depth * depth;
							if (hist[m] > 1e15) {
								for (let z = 0; z < 4096; z++) hist[z] *= 1e-6;
							}
						}
						break;
					}
				}
			}

			// 写入置换表（距离胜利的步数做 ply 归一化）
			if (this.useTT && (this.ttFlag[idx] === 0 || this.ttHi[idx] !== keyHi || this.ttDepth[idx] <= depth)) {
				let store = best;
				if (store >= MATE_THRESHOLD) store += ply;
				else if (store <= -MATE_THRESHOLD) store -= ply;
				this.ttHi[idx] = keyHi;
				this.ttDepth[idx] = depth;
				this.ttScore[idx] = store;
				this.ttMove[idx] = bestMove;
				this.ttFlag[idx] = best <= alphaOrig ? TT_UPPER : (best >= betaOrig ? TT_LOWER : TT_EXACT);
			}
			return best;
		}

		/**
		 * 静态搜索：只展开虎的跳吃，直到没有可吃的羊为止。
		 * 羊方没有吃子手段，直接返回评估。
		 */
		quiescence(alpha, beta, ply) {
			this.nodes++;
			if ((this.nodes & 2047) === 0) this._checkLimits();

			if (this.side === 1) {
				if (this.goats - this.tigers < 4) return -WIN_SCORE + ply;
				return this.evaluateGoats();
			}

			const moves = this.moveStack[ply];
			const count = this.generateMoves(moves);
			if (count === 0) return -WIN_SCORE + ply;

			const stand = -this.evaluateGoats(); // 虎视角
			if (stand >= beta) return stand;
			if (stand > alpha) alpha = stand;

			const jumpMid = this.geo.jumpMid;
			// 先找吃子着法，再依次展开
			for (let i = 0; i < count; i++) {
				const m = moves[i];
				if (jumpMid[m] < 0) continue;
				this.makeMove(m);
				let score;
				try {
					score = -this.quiescence(-beta, -alpha, ply + 1);
				} catch (e) {
					this.undoMove(m);
					throw e;
				}
				this.undoMove(m);
				if (score > alpha) {
					alpha = score;
					if (alpha >= beta) break;
				}
			}
			return alpha;
		}

		_scoreMove(m, ttMove, ply) {
			if (m === ttMove) return 1e12;
			if (this.side === -1 && this.geo.jumpMid[m] >= 0) return 1e11;
			if (m === this.killer1[ply]) return 1e10;
			if (m === this.killer2[ply]) return 5e9;
			return this.history[this.side === 1 ? 0 : 1][m];
		}

		_orderMoves(moves, count, ttMove, ply) {
			const scores = this.scoreStack[ply];
			for (let i = 0; i < count; i++) {
				scores[i] = this._scoreMove(moves[i], ttMove, ply);
			}
		}

		/* --------------------------- 根节点搜索 --------------------------- */

		_clearHeuristics() {
			this.killer1.fill(0);
			this.killer2.fill(0);
			this.history[0].fill(0);
			this.history[1].fill(0);
		}

		search(game, options) {
			const opts = this.configure(options);
			const started = nowMs();
			this.setPosition(game);
			this._clearHeuristics();
			this.nodes = 0;
			this.completedDepth = 0;
			this.pathLo[0] = this.hashLo;
			this.pathHi[0] = this.hashHi;

			const limit = opts.timeLimitMs;
			this.deadline = limit === Infinity ? Infinity : started + Math.max(0, Number(limit) || 0);
			this.maxNodes = opts.maxNodes > 0 ? opts.maxNodes : Infinity;

			const baseInfo = {
				move: null, score: 0, depth: 0, nodes: 0, timeMs: 0,
				pv: [], nps: 0, timedOut: false
			};

			// 终局（或没有合法着法）直接返回
			if (this.side === 1 && this.goats - this.tigers < 4) return baseInfo;
			const rootBuf = this.moveStack[0];
			let rootCount = this.generateMoves(rootBuf);
			if (rootCount === 0) {
				baseInfo.score = this.side === 1 ? 0 : 0;
				return baseInfo;
			}
			const rootMoves = new Array(rootCount);
			for (let i = 0; i < rootCount; i++) rootMoves[i] = rootBuf[i];

			// 根节点置换表着法（上一次搜索留下的）
			let rootTtMove = 0;
			const rootIdx = this.hashLo & this.ttMask;
			if (this.useTT && this.ttFlag[rootIdx] !== 0 && this.ttHi[rootIdx] === this.hashHi) {
				rootTtMove = this.ttMove[rootIdx];
			}
			const rootScore = new Float64Array(4096);
			rootScore.fill(-INF);
			for (let i = 0; i < rootMoves.length; i++) {
				rootScore[rootMoves[i]] = this._scoreMove(rootMoves[i], rootTtMove, 0);
			}
			rootMoves.sort((a, b) => rootScore[b] - rootScore[a]);

			let bestMove = rootMoves[0];
			let bestScore = -INF;
			let completedDepth = 0;
			let timedOut = false;
			let lastIterationComplete = false;
			const maxDepth = Math.max(1, opts.maxDepth | 0);

			for (let depth = 1; depth <= maxDepth; depth++) {
				lastIterationComplete = false;
				if (depth > 1) {
					// 上一轮的最佳着法排最前，其余按上一轮分数降序，提高剪枝效率
					rootMoves.sort((a, b) => {
						if (a === bestMove) return -1;
						if (b === bestMove) return 1;
						return rootScore[b] - rootScore[a];
					});
				}
				if (nowMs() >= this.deadline && depth > 1) { timedOut = true; break; }

				let alpha = -INF;
				let iterBest = 0;
				let iterScore = -INF;
				let searched = 0;
				let aborted = false;

				for (let i = 0; i < rootMoves.length; i++) {
					const m = rootMoves[i];
					this.makeMove(m);
					let score;
					try {
						if (i === 0 || !this.usePVS) {
							score = -this.negamax(depth - 1, -INF, INF, 1);
						} else {
							score = -this.negamax(depth - 1, -alpha - 1, -alpha, 1);
							if (score > alpha && score < INF) {
								score = -this.negamax(depth - 1, -INF, -alpha, 1);
							}
						}
					} catch (e) {
						this.undoMove(m);
						if (e === SEARCH_ABORTED) { aborted = true; break; }
						throw e;
					}
					this.undoMove(m);
					searched++;
					rootScore[m] = score;
					if (score > iterScore) { iterScore = score; iterBest = m; }
					if (score > alpha) alpha = score;
					if (alpha >= MATE_THRESHOLD) break; // 已经找到必胜，无需再看其余着法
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

			// 将根节点结果写入置换表，供同一局面的后续搜索使用
			if (this.useTT && lastIterationComplete && completedDepth > 0) {
				const idx = this.hashLo & this.ttMask;
				this.ttHi[idx] = this.hashHi;
				this.ttDepth[idx] = completedDepth;
				let s = bestScore;
				// ply = 0，无需归一化
				this.ttScore[idx] = s;
				this.ttMove[idx] = bestMove;
				this.ttFlag[idx] = TT_EXACT;
			}

			const pv = this._extractPv(bestMove, Math.max(1, completedDepth));
			const elapsed = Math.max(0, nowMs() - started);

			return {
				move: [bestMove >>> MOVE_SHIFT, bestMove & MOVE_MASK],
				bestMove: bestMove,
				score: bestScore,
				depth: completedDepth,
				nodes: this.nodes,
				timeMs: elapsed,
				pv: pv,
				nps: elapsed > 0 ? Math.round(this.nodes / elapsed * 1000) : 0,
				timedOut: timedOut
			};
		}

		_extractPv(firstMove, maxLen) {
			const pv = [];
			const played = [];
			const buf = this.pvBuffer;
			let m = firstMove;
			for (let i = 0; i < maxLen && m > 0; i++) {
				const count = this.generateMoves(buf);
				let legal = false;
				for (let k = 0; k < count; k++) {
					if (buf[k] === m) { legal = true; break; }
				}
				if (!legal) break;
				this.makeMove(m);
				played.push(m);
				pv.push([m >>> MOVE_SHIFT, m & MOVE_MASK]);
				const idx = this.hashLo & this.ttMask;
				if (this.ttFlag[idx] !== 0 && this.ttHi[idx] === this.hashHi) {
					m = this.ttMove[idx];
				} else {
					break;
				}
			}
			for (let i = played.length - 1; i >= 0; i--) this.undoMove(played[i]);
			return pv;
		}
	}

	/* ------------------------------------------------------------------ *
	 * 对外接口
	 * ------------------------------------------------------------------ */
	class TigerAI {
		constructor(options) {
			this.options = Object.assign({}, DEFAULT_OPTIONS, options || {});
			if (this.options.weights) {
				this.options.weights = Object.assign({}, DEFAULT_WEIGHTS, this.options.weights);
			}
			this._engine = null;
			this.lastSearch = null;
		}

		/**
		 * 重新设置搜索选项，例如：ai.setOptions({ timeLimitMs: 2000 });
		 */
		setOptions(options) {
			Object.assign(this.options, options || {});
			if (options && options.weights) {
				this.options.weights = Object.assign({}, DEFAULT_WEIGHTS, options.weights);
			}
			return this;
		}

		/**
		 * 搜索最佳着法。返回 [from, to]；终局或无子可走时返回 null。
		 * 详细统计信息在 this.lastSearch 中。
		 */
		getMove(game, overrides) {
			const info = this.search(game, overrides);
			return info && info.move ? info.move : null;
		}

		search(game, overrides) {
			if (!game || !Array.isArray(game.board) && !ArrayBuffer.isView(game.board)) {
				throw new Error('TigerAI: 需要传入 Tiger 局面对象');
			}
			const opts = Object.assign({}, this.options, overrides || {});
			if (!this._engine || (overrides && overrides.ttSizeBits && overrides.ttSizeBits !== this.options.ttSizeBits)) {
				this._engine = new TigerSearch(opts);
			}
			// 置换表的分数和“重复局面算和”的路径有关，跨着手保留会让 AI 在
			// 已出现过的局面里错误地复用旧的必胜分数；所以默认每次思考前清空。
			const keepTT = overrides && overrides.keepTTBetweenMoves !== undefined
				? overrides.keepTTBetweenMoves
				: this.options.keepTTBetweenMoves;
			if (!keepTT) this._engine.ttFlag.fill(0);
			const info = this._engine.search(game, opts);
			this.lastSearch = info;
			return info;
		}
	}

	// 兼容性别名
	const TigerAlphaBetaAI = TigerAI;

	if (typeof module !== 'undefined' && module.exports) {
		module.exports = { TigerAI, TigerAlphaBetaAI, TigerSearch, DEFAULT_WEIGHTS, DEFAULT_OPTIONS };
	}
	if (root) {
		root.TigerAI = TigerAI;
		root.TigerAlphaBetaAI = TigerAI;
	}
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
