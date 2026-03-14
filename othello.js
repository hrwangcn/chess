class Othello {
	constructor() {
		this.history = [];
		this.currentPlayer = 1;	// 1: 黑棋(先手), -1: 白棋
		this.width = 8;
		this.height = 8;
		this.board = new Array(this.width * this.height).fill(0);
		this.board[27] = 1;   // 3,3 黑
		this.board[36] = 1;   // 4,4 黑
		this.board[28] = -1;  // 3,4 白
		this.board[35] = -1;  // 4,3 白
	}

	clone() {
		let newGame = new Othello();
		newGame.board = this.board.slice();
		newGame.history = this.history.slice();
		newGame.currentPlayer = this.currentPlayer;
		return newGame;
	}
	
	restart() {
		return new Othello();
	}
	
	getCurrentPlayer() {
		return this.currentPlayer;
	}
	
	// 获取当前玩家所有合法落子位置 (返回索引数组)
	getLegalActions() {
		let actions = [];
		const opponent = -this.currentPlayer;
		for (let i = 0; i < this.board.length; i++) {
			if (this.board[i] !== 0) continue; // 只能下在空位
			
			// 检查8个方向是否有可翻转的棋子
			let isValid = false;
			const directions = Othello.getAllDirections(i);
			
			for (let d of directions) {
				let [dr, dc] = d;
				let r = Math.floor(i / this.width) + dr;
				let c = (i % this.width) + dc;
				let steps = 1;
				// 第一个必须是对方棋子
				if (r < 0 || r >= this.height || c < 0 || c >= this.width) continue;
				let idx = r * this.width + c;
				if (this.board[idx] !== opponent) continue;
				
				// 继续沿方向前进直到遇到己方棋子或边界或空格
				let foundMine = false;
				while (true) {
					r += dr;
					c += dc;
					if (r < 0 || r >= this.height || c < 0 || c >= this.width) break;
					idx = r * this.width + c;
					if (this.board[idx] === 0) break; // 遇到空格终止
					if (this.board[idx] === this.currentPlayer) {
						foundMine = true;
						break;
					}
					// 对方棋子继续
				}
				if (foundMine) {
					isValid = true;
					break; // 只要一个方向合法即可
				}
			}
			if (isValid) actions.push(i);
		}
		return actions;
	}
	
	// 执行落子，返回新游戏状态（自动切换玩家）
	performAction(action) {
		let newGame = this.clone();
		let player = newGame.getCurrentPlayer();
		let opponent = -player;
		let r0 = Math.floor(action / this.width);
		let c0 = action % this.width;
		
		// 放置棋子
		newGame.board[action] = player;
		
		// 翻转八个方向
		const directions = Othello.getAllDirections(action);
		for (let d of directions) {
			let [dr, dc] = d;
			let r = r0 + dr;
			let c = c0 + dc;
			let toFlip = [];
			// 收集这个方向上要翻转的棋子
			while (r >= 0 && r < this.height && c >= 0 && c < this.width) {
				let idx = r * this.width + c;
				if (newGame.board[idx] === 0) break;
				if (newGame.board[idx] === opponent) {
					toFlip.push(idx);
					r += dr;
					c += dc;
				} else if (newGame.board[idx] === player) {
					// 遇到己方棋子，将toFlip全部翻转
					for (let flipIdx of toFlip) {
						newGame.board[flipIdx] = player;
					}
					break;
				}
			}
		}
		
		// 记录历史
		newGame.history.push(this);
		// 切换玩家
		newGame.currentPlayer = opponent;
		
		// 如果对方没有合法落子，则当前玩家继续 (跳过对方)
		if (newGame.getLegalActions().length === 0) {
			newGame.currentPlayer = player;
			// 如果双方都无棋可下，则游戏结束 (由isTerminal判断)
		}
		
		return newGame;
	}
	
	// 判断游戏是否终止（双方均无合法落子）
	isTerminal() {
		if (this.getLegalActions().length > 0) return false;
		// 切换玩家再检查一次
		let opponentGame = this.clone();
		opponentGame.currentPlayer = -this.currentPlayer;
		return opponentGame.getLegalActions().length === 0;
	}
	
	// 返回胜负结果: 1 (当前玩家胜), -1 (对方胜), 1e-4 (平局), 或者 0 (未结束)
	getResult() {
		if (!this.isTerminal()) return 0;
		let diff = 0;
		for (let val of this.board) {
			if (val === 1) diff++;
			else if (val === -1) diff--;
		}
		if (diff > 0) return 1;   // 黑胜 (当前玩家不一定是谁，调用者需注意)
		if (diff < 0) return -1;  // 白胜
		return 1e-4;                 // 平局
	}
	
	// 静态工具：返回给定位置的所有八个方向的行列偏移
	static getAllDirections(location) {
		// 不考虑边界，只是方向向量
		const dirs = [
			[-1, -1], [-1, 0], [-1, 1],
			[0, -1],           [0, 1],
			[1, -1],  [1, 0],  [1, 1]
		];
		return dirs;
	}
}