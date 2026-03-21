class Walk4 {// extends Game {
	constructor() {
		this.history = [];
		this.currentPlayer = 1;
		this.width = 4;
		this.height = 4;
		this.board = [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1];
		this.moves = Walk4.allMoves(this.width, this.height);
	}

	clone() {
		let newGame = new Walk4();
		newGame.board = this.board.slice();
		newGame.history = this.history.slice();
		newGame.currentPlayer = this.currentPlayer;
		return newGame;
	}

	restart() {
		return new Walk4();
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
		return actions;
	}
	performAction(action) {
		let newGame = this.clone();
		let player = newGame.getCurrentPlayer();
		newGame.board[action[0]] = 0;
		newGame.board[action[1]] = player;
		let x = action[1] % this.width, y = Math.floor(action[1] / this.width);
		let row = newGame.board.filter((item, index) => Math.floor(index / this.width) === y);
		let col = newGame.board.filter((item, index) => index % this.width === x);
		let localRow = row.map(item => item * player);
		let localCol = col.map(item => item * player);
		//消子
		for(let remove of Walk4.removes){
			if (Walk4.isSame(remove, localRow)){
				newGame.board = newGame.board.map((item, index) => {
					if(Math.floor(index / this.width) === y && item != player){
						return 0;
					}
					return item;
				})
			}
			if (Walk4.isSame(remove, localCol)){
				newGame.board = newGame.board.map((item, index) => {
					if(index % this.width === x && item != player){
						return 0;
					}
					return item;
				})
			}
		}
		newGame.currentPlayer *= -1;
		newGame.history.push(this);
		return newGame;
	}
	isTerminal() {
		return this.getResult() != 0;
	}
	getResult() {
		if(this.getLegalActions().length === 0)
			return -this.currentPlayer;
		if(this.board.filter(item => item === 1).length === 1 && this.board.filter(item => item === -1).length === 1)
			return 1e-4;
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
	
	//比较两个数组每个元素是否相同
	static isSame(arr1, arr2){
		return JSON.stringify(arr1) === JSON.stringify(arr2);
	}
	
	static removes = [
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
