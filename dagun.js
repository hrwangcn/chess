class Dagun extends Game {
	constructor(width = 5, height = 5) {
		super();
		this.width = width;
		this.height = height;
		this.currentPlayer = 1;
		this.history = [];
		this.removes = 0; //成项提子的个数
		this.isWalk = false; //走子阶段还是落子阶段
		this.isFull = false; //棋盘满盘
		this.select = null; //当前选中要走子的位置
		this.board = new Array(width * height).fill(0);
	}
	/**
	 * 获取当前玩家
	 * @returns {number} 1黑-1白
	 */
	getCurrentPlayer() {
		return this.currentPlayer;
	}

	/**
	 * 返回可以执行的动作，每个动作是一个长度为2的数组，[出发点,目的地]
	 * @returns {array}
	 */
	getLegalActions() {
		let actions = [];
		//落子：棋盘未满，非走子阶段，且玩家无提子权
		if (this.board.some(item => item === 0) && !this.isWalk && this.removes === 0) {
			this.board.forEach((value, index) => {
				if (value === 0) {
					actions.push(index);
				}
			});
			return actions;
		}
		//摘子：玩家有提子权
		if (this.removes !== 0) {
			this.board.forEach((item, index) => {
				if (item === -this.currentPlayer && !this.isItem(index)) {
					actions.push(index);
				}
			});
			return actions;
		}
		//选子：是走子阶段，玩家无提子权，当前选子为空
		if (this.isWalk && this.removes === 0 && this.select === null) {
			this.board.forEach((item, index) => {
				if (item === this.currentPlayer && this.neighboursOf(index).some(i => this.board[i] === 0)) {
					actions.push(index);
				}
			});
			return actions;
		}
		//走子：是走子阶段，玩家无提子权，当前选子不为空
		if (this.isWalk && this.removes === 0 && this.select !== null) {
			this.neighboursOf(this.select).forEach(item => {
				if (this.board[item] === 0) {
					actions.push(item);
				}
			});
			//允许走到自身的位置
			actions.push(this.select);
			return actions;
		}
	}

	//执行动作
	performAction(action) {
		let newGame = this.clone();
		//选中走子
		if (newGame.removes === 0 && newGame.isWalk && newGame.select === null) {
			newGame.select = action;
			return newGame;
		}

		//取消选中
		if (newGame.removes === 0 && newGame.isWalk && newGame.select === action) {
			newGame.select = null;
			return newGame;
		}
		newGame.history.push(this);

		//提子
		if (newGame.removes !== 0) {
			newGame.board[action] = 0;
			//满盘阶段的提子
			if (newGame.isFull) {
				//白子提子，切换玩家
				if (newGame.currentPlayer === -1) {
					newGame.removes = 1;
					newGame.currentPlayer *= -1;
					return newGame;
				}
				//黑子提子，进入走子
				if (newGame.currentPlayer === 1) {
					newGame.removes = 0;
					//有空位才可以进入走子
					newGame.isWalk = newGame.board.some(item => item === 0);
					newGame.currentPlayer *= -1;
					newGame.isFull = false;
					return newGame;
				}
			}
			//提子后，判断对手是否还可被提子
			if (!newGame.isFull && newGame.getLegalActions().length !== 0) {
				newGame.removes -= 1;
			} else { //对方不能被提子，则清除提子权
				newGame.removes = 0;
			}
			//提子权耗尽后，切换玩家
			if (newGame.removes === 0)
				newGame.currentPlayer *= -1;
			return newGame;
		}

		//落子
		if (newGame.removes === 0 && !newGame.isWalk) {
			newGame.board[action] = newGame.currentPlayer;
			newGame.updateRemoves(action);

			//落子未成项，且未满盘：切换玩家落子
			if (newGame.removes === 0 && newGame.board.some(item => item === 0)) {
				newGame.currentPlayer *= -1;
				return newGame;
			}
			//落子未成项，且满盘：切换为后手摘子
			if (newGame.removes === 0 && newGame.board.every(item => item !== 0)) {
				newGame.removes = 1;
				newGame.isFull = true;
				newGame.currentPlayer = -1;
				//白子不能完成提子，切换给黑子提子
				if (newGame.getLegalActions().length === 0) {
					newGame.currentPlayer *= -1;
					//黑子也不能完成提子，取消提子权
					if (newGame.getLegalActions().length === 0) {
						newGame.removes = 0;
					}
				}
				return newGame;
			}
			//落子成项，且敌方有子可提：转换到提子模式
			if (newGame.removes !== 0 && newGame.getLegalActions().length !== 0) {
				return newGame;
			}

			//落子成项，且敌方无子可提，取消提子权
			if (newGame.removes !== 0 && newGame.getLegalActions().length === 0) {
				newGame.removes = 0;
				//满盘，白子摘子
				if (!newGame.board.some(item => item === 0)) {
					newGame.isFull = true;
					newGame.removes = 1;
					newGame.currentPlayer = -1;
				}
				return newGame;
			}
		}
		//走子
		if (newGame.removes === 0 && newGame.isWalk && newGame.select !== null && newGame.select !== action) {
			newGame.board[action] = newGame.currentPlayer;
			newGame.board[newGame.select] = 0;
			newGame.select = null;
			newGame.updateRemoves(action);
			//对手无法被摘子，清除摘子权
			if (newGame.removes !== 0 && newGame.getLegalActions().length === 0) {
				newGame.removes = 0;
			}
			//未获得摘子权，切换玩家
			if (newGame.removes === 0) {
				newGame.currentPlayer *= -1;
			}
			return newGame;
		}

	}

	/**
	 * 游戏是否结束
	 * @return {boolean} 游戏是否已经结束
	 */
	isTerminal() {
		return !(this.getResult() === 0);
	}

	/**
	 * 获取游戏结果
	 */
	getResult() {
		let a = 0;
		this.board.forEach(item => { if (item === 1) { a++ } });
		let b = 0;
		this.board.forEach(item => { if (item === -1) { b++ } });
		if (this.isWalk) {
			//少子判负
			if (a < 3) { return -1 }
			if (b < 3) { return 1 }

			//闷杀
			if (this.getLegalActions().length === 0) {
				return -this.currentPlayer;
			}
		}
		if (this.isFull) { //满盘无法提子，判平
			if (this.board.every((_, i) => this.isItem(i))) {
				return 1e-4;
			}
		}
		return 0;
	}

	/**
	 * 根据成项信息更新提子权
	 * @param {number} location 
	 * @returns null
	 */
	updateRemoves(location) {
		let items = this.getRelevantRanges(location).filter(range => range !== null &&
			range.length > 2 && range.every(item => item !== 0 && item === range[0]));
		items.forEach(item => {
			switch (item.length) {
				case 3:
					this.removes += 1; break;
				case 4:
					this.removes += 1; break;
				case 5:
					this.removes += 2; break;
				default:
					break;
			}
		});
	}
	/*
	 * 确认格点是否参与成项
	 * @param {number} location 当前位置
	 * @returns {boolean} 是否成项
	 */
	isItem(location) {
		let ranges = this.getRelevantRanges(location);
		let items = ranges.filter(range => range !== null &&
			range.length > 2 && range.every(item => item !== 0 && item === range[0]));
		return items.length > 0;
	}

	/*
	* 获取与指定位置有关的所有行列正斜反斜、四小方
	* @param {number} location 当前位置
	* @returns {array} 向量
	*/
	getRelevantRanges(location) {
		//行
		let row = this.board.filter((_, i) => Math.floor(i / this.width) === Math.floor(location / this.width));
		//列
		let col = this.board.filter((_, i) => Math.floor(i % this.height) === Math.floor(location % this.height));
		//反斜
		let r2l = this.board.filter((_, i) => (i % 5 - Math.floor(i / 5)) === (Math.floor(location % 5) - Math.floor(location / 5)));
		//正斜
		let l2r = this.board.filter((_, i) => (i % 5 + Math.floor(i / 5)) === (Math.floor(location % 5) + Math.floor(location / 5)));
		//第一象限
		let qu1 = location % this.width === (this.width - 1) || Math.floor(location / this.width) === (this.height - 1) ? null :
			[this.board[location], this.board[location + 1], this.board[location + this.width], this.board[location + this.width + 1]];
		//第二象限
		let qu2 = location % this.width === 0 || Math.floor(location / this.width) === (this.height - 1) ? null :
			[this.board[location], this.board[location + this.width], this.board[location + this.width - 1], this.board[location - 1]];
		//第三象限
		let qu3 = location % this.width === 0 || Math.floor(location / this.width) === 0 ? null :
			[this.board[location], this.board[location - 1], this.board[location - this.width - 1], this.board[location - this.width]];
		//第四象限
		let qu4 = location % this.width === (this.width - 1) || Math.floor(location / this.width) === 0 ? null :
			[this.board[location], this.board[location - this.width], this.board[location - this.width + 1], this.board[location + 1]];

		return [row, col, l2r, r2l, qu1, qu2, qu3, qu4];
	}

	/*
	 * 获取相邻的位置
	 * @param {number} location 当前位置
	 * @returns {array} 邻居位置数组
	 */
	neighboursOf(location) {
		let neighbours = [location - 1, location + 1, location - this.width, location + this.width];
		return neighbours.map(target => this.board[target] !== undefined && (target % this.width === location % this.width ||
			Math.floor(target / this.width) === Math.floor(location / this.width)
		) ? target : null);
	}

	clone() {
		let cloned = new Dagun(this.width, this.height);
		cloned.currentPlayer = this.currentPlayer;
		cloned.history = [...this.history];
		cloned.board = [...this.board];
		cloned.removes = this.removes;
		cloned.isWalk = this.isWalk;
		cloned.isFull = this.isFull;
		cloned.select = this.select;
		return cloned;
	}

	restart() {
		return new Dagun(this.width, this.height);
	}
}
