class Dagun extends Game {
	static PLACE = 1; //落子
	static REMOVE = 2; //摘子
	static WALK = 3; //走子
	constructor(width = 5, height = 5) {
		super();
		this.width = width;
		this.height = height;
		this.currentPlayer = 1;
		this.history = [];
		this.removes = 0; //成项提子的个数
		this.stage = Dagun.PLACE; //游戏阶段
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
	 * 返回可以执行的动作
	 */
	getLegalActions() {
		let actions = [];
		// 落子阶段 
		if (this.stage === Dagun.PLACE) {
			// 落子
			if (this.removes === 0) {
				for (let i = 0; i < this.width * this.height; i++) {
					if (this.board[i] === 0) {
						actions.push(i);
					}
				}
			} else { // 提子
				for (let i = 0; i < this.width * this.height; i++) {
					if (this.board[i] === -this.currentPlayer && !this.isItem(i)) {
						actions.push(i);
					}
				}
			}
		}
		// 满盘提子阶段
		if (this.stage === Dagun.REMOVE) {
			for (let i = 0; i < this.width * this.height; i++) {
				if (this.board[i] === -this.currentPlayer && !this.isItem(i)) {
					actions.push(i);
				}
			}
		}
		// 走子阶段
		if (this.stage === Dagun.WALK) {
			if (this.removes === 0) { // 走子
				let allMoves = Dagun.allMoves(this.width, this.height);
				for (let move of allMoves) {
					let from = move[0];
					let to = move[1];
					if (this.board[from] === this.currentPlayer && this.board[to] === 0) {
						actions.push(move);
					}
				}
			} else { // 提子
				for (let i = 0; i < this.width * this.height; i++) {
					if (this.board[i] === -this.currentPlayer && !this.isItem(i)) {
						actions.push(i);
					}
				}
			}
		}
		return actions;
	}

	//执行动作
	performAction(action) {
		let newGame = this.clone();
		// 落子阶段
		if (newGame.stage === Dagun.PLACE) {
			if (newGame.removes === 0) { // 落子
				newGame.board[action] = newGame.currentPlayer;
				if (newGame.isItem(action)) {
					newGame.updateRemoves(action);
				}
			} else { // 提子
				newGame.board[action] = 0;
				newGame.removes -= 1;
			}
			// 是否进入提子阶段：满盘且敌方无法被提子
			if (newGame.isFull() && newGame.removes === 0) {
				newGame.stage = Dagun.REMOVE;
				newGame.removes = 1;
				newGame.currentPlayer = -1;
				if (newGame.getLegalActions().length === 0) { // 满盘白子无法提子，切换玩家
					newGame.currentPlayer = 1;
					if (newGame.getLegalActions().length === 0) { // 满盘黑子无法提子，进入走子阶段
						newGame.removes = 0;
						newGame.stage = Dagun.WALK;
						newGame.currentPlayer *= -1;
					}
				}
			} else if (newGame.removes === 0) { // 不进入提子阶段，评估是否切换玩家
				newGame.currentPlayer *= -1;
			}
			newGame.history.push(this);
			return newGame;
		}
		// 提子阶段 提对手一处非成项子，然后切换玩家
		if (newGame.stage === Dagun.REMOVE) {
			if (newGame.getCurrentPlayer() === 1) {// 黑方提子完成后进入走子阶段
				newGame.stage = Dagun.WALK;
				newGame.removes = 0;
			}
			newGame.board[action] = 0;
			newGame.currentPlayer *= -1;
			if (newGame.getLegalActions().length === 0) { // 满盘黑子无法提子，进入走子阶段
				newGame.removes = 0;
				newGame.stage = Dagun.WALK;
				newGame.currentPlayer = -1;
			}
			newGame.history.push(this);
			return newGame;
		}
		// 走子阶段
		if (newGame.stage === Dagun.WALK) {
			if (newGame.removes === 0) { // 走子
				let from = action[0], to = action[1];
				newGame.board[to] = newGame.currentPlayer;
				newGame.board[from] = 0;
				if (newGame.isItem(to)) {
					newGame.updateRemoves(to);
				}
			} else { // 提子
				newGame.board[action] = 0;
				newGame.removes -= 1;
			}
			if (newGame.removes === 0) {
				newGame.currentPlayer *= -1;
			}
			newGame.history.push(this);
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
		let a = 0, b = 0;
		this.board.forEach(item => { if (item === 1) { a++ } });
		this.board.forEach(item => { if (item === -1) { b++ } });
		if (this.stage === Dagun.WALK) {
			//少子判负
			if (a < 3) { return -1 }
			if (b < 3) { return 1 }

			//闷杀
			if (this.getLegalActions().length === 0) {
				return -this.currentPlayer;
			}
		}
		if (this.isFull()) { //满盘无法提子，判平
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
		let acc = 0;
		this.board.forEach((item, index) => {
			if (item === -this.currentPlayer && !this.isItem(index)) {
				acc += 1;
			}
		});
		this.removes = Math.min(this.removes, acc);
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

	isFull() {
		return this.board.every(cell => cell !== 0);
	}

	clone() {
		let cloned = new Dagun(this.width, this.height);
		cloned.currentPlayer = this.currentPlayer;
		cloned.history = this.history.slice();
		cloned.board = this.board.slice();
		cloned.removes = this.removes;
		cloned.stage = this.stage;
		return cloned;
	}

	restart() {
		return new Dagun(this.width, this.height);
	}

	//获取所有走法
	static allMoves(width, height, increase = 1) {
		let moves = [];
		for (let position = 0; position < width * height; position++) {
			let prevX = position % width;
			let prevY = Math.round(position / width - 0.5);
			let newPositions = [position - increase, position + increase, position + width * increase, position - width * increase];
			for (let newPosition of newPositions) {
				if (newPosition < 0 || newPosition >= width * height)
					continue;
				let newX = newPosition % width;
				let newY = Math.round(newPosition / width - 0.5);
				if (newX == prevX || newY == prevY) {
					moves.push([position, newPosition]);
				}
			}
		}
		return moves;
	}
}
