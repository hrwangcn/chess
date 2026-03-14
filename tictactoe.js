class TicTacToe {
	constructor() {
		this.history = [];
		this.currentPlayer = 1;
		this.width = 3;
		this.height = 3;
		this.board = new Array(this.width * this.height).fill(0);
		this.lines =
			[
				[0, 1, 2], 
				[3, 4, 5], 
				[6, 7, 8], 
				[0, 3, 6], 
				[1, 4, 7], 
				[2, 5, 8], 
				[0, 4, 8], 
				[2, 4, 6]
			];
	}

	clone() {
		let newGame = new TicTacToe();
		newGame.board = this.board.slice();
		newGame.history = this.history.slice();
		newGame.currentPlayer = this.currentPlayer;
		return newGame;
	}
	
	restart() {
		return new TicTacToe();
	}
	getCurrentPlayer() {
		return this.currentPlayer;
	}
	getLegalActions() {
		let actions = [];
		this.board.forEach((item,index) => {
			item == 0 && actions.push(index);
		});
		return actions;
	}
	performAction(action) {
		let newGame = this.clone();
		let player = newGame.getCurrentPlayer();
		newGame.board[action] = player;
		newGame.currentPlayer *= -1;
		newGame.history.push(this);
		return newGame;
	}
	isTerminal() {
		return this.getResult() != 0 || this.board.every(item => item != 0);
	}
	getResult() {
		for(let line of this.lines){
			let a = this.board[line[0]];
			let b = this.board[line[1]];
			let c = this.board[line[2]];
			if(a != 0 && a == b && b == c){
				return a;
			}
		}
		if(this.isTerminal()){
			return 1e-4;
		}
		return 0;
	}
}