// 1. 游戏抽象类（需子类实现具体规则）
class Game {
	getCurrentPlayer() { throw Error("需实现getCurrentPlayer") }
	getLegalActions() { throw Error("需实现getLegalActions") }
	/**
	 * 执行一个动作
	 * @param {Object} action 输入的动作，0~15
	 * @return {Game} 新游戏
	 */
	performAction(action) { throw Error("需实现performAction") }
	isTerminal() { throw Error("需实现isTerminal") }
	/**
	 * 获取游戏结果
	 * @return {number} 1黑赢 -1白赢，1e-4平局
	 */
	getResult() { throw Error("需实现getResult") }
	clone() { throw Error("需实现clone") }
	restart() { throw Error("需实现restart") }
}

// 2. 游戏实例类
/**
 *
 *	12	13  14	15
 *   8   9	10	11
 *	 4 	 5	 6	 7	 
 *	 0   1	 2	 3	 
 *
 */
class Donkey extends Game {
	constructor(width = 4, height = 4) {
		super();
		this.history = [];
		this.width = width;
		this.height = height;
		this.currentPlayer = 1;
		this.board = new Array(width * height).fill(0);
	}
	/**
	 * 克隆当前游戏
	 */
	clone() {
		let newGame = new Donkey(this.width, this.height);
		newGame.currentPlayer = this.currentPlayer;
		newGame.history = this.history.slice();
		newGame.board = this.board.slice();
		return newGame;
	}

	/**
	 * 获取当前玩家
	 * @returns {number} 1黑-1白
	 */
	getCurrentPlayer() {
		return this.currentPlayer;
	}

	/**
	 * 返回可以落子的格点脚标，如果满盘则返回空数组
	 * @returns {array}
	 */
	getLegalActions() {
		let actions =
			this.board.map((item, i) => item === 0 ? i : null)
				.filter(index => index != null);
		return actions;
	}

	/**
	 * 执行一个动作
	 * @param {number} action 输入的动作，0~15
	 */
	performAction(action) {
		let newGame = this.clone();
		newGame.history.push(this);
		newGame.board[action] = this.currentPlayer;
		//消子
		let row = newGame.board.filter((item, i) =>
			Math.floor(i / newGame.height) === Math.floor(action / newGame.height));
		let col = newGame.board.filter((item, i) => i % newGame.width === action % newGame.width);
		let idot, jdot;
		for (let vector of Ranges.remove) {
			idot = row.map(item => item * newGame.currentPlayer);
			jdot = col.map(item => item * newGame.currentPlayer);
			if (JSON.stringify(idot) === JSON.stringify(vector)) {
				row = row.map(item => item === newGame.currentPlayer ? item : 0);
			}
			if (JSON.stringify(jdot) === JSON.stringify(vector)) {
				col = col.map(item => item === newGame.currentPlayer ? item : 0);
			}
		}
		//console.log(idot, jdot);
		//回填行
		let iStart = Math.floor(action / newGame.height) * newGame.height;
		row.forEach(item => {
			newGame.board[iStart++] = item;
		});
		//回填列
		let jStart = action % newGame.width;
		col.forEach(item => {
			newGame.board[jStart] = item;
			jStart += newGame.width;
		});
		newGame.currentPlayer *= -1;
		return newGame;
	}

	/**
	 * 游戏是否结束
	 * @return {boolean} 游戏是否已经结束
	 */
	isTerminal() {
		return this.getResult() != 0 || this.board.every(val => val !== 0);
	}

	/**
	 * 获取游戏赢家
	 * @return {number} 游戏赢家，1先手，-1后手， 1e-4平局，0尚未决出胜负
	 */
	getResult() {
		//一条驴
		for (let range of Ranges.win) {
			let dot = this.board.reduce((sum, val, i) => sum + val * range[i], 0);
			if (Math.abs(dot) === 4) {
				//console.log(range);
				return dot / 4;
			}
		}
		//满盘
		if (!this.board.some(val => val === 0)) {
			let sum = this.board.reduce((sum, val, i) => sum + val, 0);
			return sum === 0 ? 1e-4 : sum > 0 ? 1 : -1;
		}
		//无结果
		return 0;
	}

	restart() {
		return new Donkey(this.width, this.height);
	}
}

/**
 * 4行4列二顶一赢法
 * @author hrwang
 * @version 1.0
 */
class Ranges {
	static win = [
		[
			1, 1, 1, 1,
			0, 0, 0, 0,
			0, 0, 0, 0,
			0, 0, 0, 0,
		],
		[
			0, 0, 0, 0,
			1, 1, 1, 1,
			0, 0, 0, 0,
			0, 0, 0, 0,
		],
		[
			0, 0, 0, 0,
			0, 0, 0, 0,
			1, 1, 1, 1,
			0, 0, 0, 0,
		],
		[
			0, 0, 0, 0,
			0, 0, 0, 0,
			0, 0, 0, 0,
			1, 1, 1, 1,
		],
		[
			1, 0, 0, 0,
			1, 0, 0, 0,
			1, 0, 0, 0,
			1, 0, 0, 0,
		],
		[
			0, 1, 0, 0,
			0, 1, 0, 0,
			0, 1, 0, 0,
			0, 1, 0, 0,
		],
		[
			0, 0, 1, 0,
			0, 0, 1, 0,
			0, 0, 1, 0,
			0, 0, 1, 0,
		],
		[
			0, 0, 0, 1,
			0, 0, 0, 1,
			0, 0, 0, 1,
			0, 0, 0, 1,
		],
	];

	static remove = [
		//一串三
		[1, -1, -1, -1],
		[-1, -1, -1, 1],
		//二顶二
		[1, 1, -1, -1],
		[-1, -1, 1, 1],
		//两夹勾
		[1, -1, -1, 1],
		//两撑乎
		[-1, 1, 1, -1],
		//二顶一
		[1, 1, -1, 0],
		[-1, 1, 1, 0],
		[0, 1, 1, -1],
		[0, -1, 1, 1],
		//一夹勾
		[1, -1, 1, 0],
		[0, 1, -1, 1],
		//一撑乎
		[-1, 1, -1, 0],
		[0, -1, 1, -1],
	];
}