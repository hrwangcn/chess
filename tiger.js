class Tiger {// extends Game {
	constructor(tigerNum = 1) {
		//super();
		this.history = [];
		this.currentPlayer = 1;
		this.tigerNum = tigerNum;
		if (tigerNum == 1) { // 四行模式
			this.width = 4;
			this.height = 4;
			this.board = [3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, 0];
		} else {
			this.width = 5;
			this.height = 5;
		}
		if (tigerNum == 2) { // 二虎模式
			this.board = [3, 3, 3, 3, 3, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, 0, 0];
		}
		if (tigerNum == 3) { // 三虎模式
			this.board = [5, 5, 5, 5, 5, 0, 0, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, -1, 0, 0];
		}
		this.moves = Tiger.allMoves(this.width, this.height);
		this.eats = Tiger.allMoves(this.width, this.height, 2);
	}

	clone() {
		let newGame = new Tiger(this.tigerNum);
		newGame.board = this.board.slice();
		newGame.history = this.history.slice();
		newGame.currentPlayer = this.currentPlayer;
		return newGame;
	}

	restart() {
		return new Tiger(this.tigerNum);
	}
	getCurrentPlayer() {
		return this.currentPlayer;
	}
	getLegalActions() {
		let actions = [];
		for (let move of this.moves) {
			let choose = this.board[move[0]] / Math.abs(this.board[move[0]]);
			if (choose == this.getCurrentPlayer() && this.board[move[1]] == 0)
				actions.push(move);
		}
		if (this.getCurrentPlayer() == -1) { //Tiger eat
			for (let eat of this.eats) {
				if (this.board[eat[0]] < 0 && this.board[(eat[0] + eat[1]) / 2] == 1 && this.board[eat[1]] == 0)
					actions.push(eat);
			}
		}
		return actions;
	}
	performAction(action) {
		let newGame = this.clone();
		let player = newGame.getCurrentPlayer();
		let from = newGame.board[action[0]];
		let to = newGame.board[action[1]];
		if (from / Math.abs(from) == player && to == 0) {
			newGame.board[action[0]] += -player;
			newGame.board[action[1]] = player;
		}
		let interval = Math.abs(action[1] - action[0]);
		if (interval != 1 && interval != this.width) { //吃子
			newGame.board[(action[0] + action[1]) / 2] = 0;
		}
		newGame.currentPlayer *= -1;
		newGame.history.push(this);
		return newGame;
	}
	isTerminal() {
		//老虎被堵死
		if (this.getCurrentPlayer() == -1) {
			return this.getLegalActions().length == 0
		} else {
			//判断board中所有元素之和小于4
			return this.board.reduce((a, b) => a + b) < 4;
		}
	}
	getResult() {
		if (this.isTerminal()) {
			if (this.getCurrentPlayer() == -1 && this.getLegalActions().length == 0) {
				return 1;
			} else if (this.board.reduce((a, b) => a + b) < 4) {
				return -1;
			} else {
				return 1e-4;
			}
		}
		return 0;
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