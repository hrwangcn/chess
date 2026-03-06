class MiniMaxAI {
	constructor(deepth = 6){
		this.minimax = new MiniMax(deepth);
	}
	
	//调用算法获取最佳移动
	getMove(game){
		let legalMoves = game.getLegalActions();
		if(legalMoves.length === 0) return null;
		
		//对于空棋盘，通常选择中间
		if(game.board.every(item => item === 0)) return 9;
		return this.minimax.getBestMove(game);
	}
}

class MiniMax {

	constructor(deepth){
		this.deepth = deepth;
	}
	
	//获取最佳动作
	getBestMove(game) {
		let result = this.alphaBeta(game, this.deepth, -Infinity, Infinity, true);
		//console.log(result.score);
		return result.move;
	}
	
	//应用alpha-beta算法剪枝
	alphaBeta(game, depth, alpha, beta, isMaximizing) {
		//console.log(deepth);
		if (game.isTerminal() || depth === 0) {
				return { score: this.evaluate(game), move: null };
		}

		let bestMove = null;
		let bestScore = isMaximizing ? -Infinity : Infinity;

		for (let action of game.getLegalActions()) {
			let clonedGame = game.performAction(action);
			let result = this.alphaBeta(clonedGame, depth - 1, alpha, beta, !isMaximizing);

			if (isMaximizing) {
				if (result.score > bestScore) {
					bestScore = result.score;
					bestMove = action;
				}
				alpha = Math.max(alpha, bestScore);
			} else {
				if (result.score < bestScore) {
					bestScore = result.score;
					bestMove = action;
				}
					beta = Math.min(beta, bestScore);
			}

			if (beta <= alpha) {
				break;
			}
		}

		return { score: bestScore, move: bestMove };
	}
	
	evaluate(game) {
		let score = 0;
		let result = game.getResult();
		let curr = game.getCurrentPlayer();
		if(result === curr){
			score += 1000;
		} else if(result === -curr) {
			score -= 1000;
		}
		
		//计算行相对分
		for(let i = 0;i< game.height;i++) {
			let row = [];
			for(let j = 0;j<game.width;j++){
				row.push(game.board[i*game.width + j]*curr);
			}
			score += this.evaluateLine(row);
		}
		
		//计算列相对分
		for(let j = 0;j< game.width;j++) {
			let col = [];
			for(let i = 0;i<game.height;i++){
				col.push(game.board[i*game.width + j]*curr);
			}
			score += this.evaluateLine(col);
		}
		
		return score;
	}
	
	evaluateLine(line){
		return ScoreTable.table[JSON.stringify(line)] || 0;
	}
}

class ScoreTable {
		static table = {
			"[1,1,1,0]":-10,
			"[-1,-1,-1,0]": 10,
			"[1,1,1,1]": 1000,
			"[-1,-1,-1,-1]": -1000,
			"[1,1,-1,1]": 20,
			"[1,-1,1,1]": 20,
			"[-1,-1,1,-1]": -20,
			"[-1,1,-1,-1]": -20,
			"[1,1,0,1]": 100,
			"[1,0,1,1]": 100,
			"[-1,-1,0,-1]": -100,
			"[-1,0,-1,-1]": -100,
			"[1,1,1,-1]": 20,
			"[-1,1,1,1]": 20,
			"[1,-1,-1,-1]": -20,
			"[-1,-1,-1,1]": -20,
			"[-1,-1,1,0]": 10,
			"[-1,-1,0,1]": 10,
			"[0,1,-1,-1]": 10,
			"[1,0,-1,-1]": 10,
			"[1,-1,-1,0]": 10,
			"[0,-1,-1,1]": 10,
			"[1,1,-1,0]": -10,
			"[0,-1,1,1]": -10,
			"[-1,0,1,1]": -10,
			"[1,1,0,-1]": -10,
			"[-1,1,1,0]": -10,
			"[0,1,1,-1]": -10,
			"[1,-1,1,0]": 10,
			"[0,1,-1,1]": 10,
			"[0,-1,1,-1]": -10,
			"[-1,1,-1,0]": -10,
			"[1,1,0,0]": 20,
			"[0,0,1,1]": 20,
			"[1,0,0,1]": 20,
			"[-1,-1,0,0]": -20,
			"[-1,0,0,-1]": -20,
			"[1,0,1,0]": -30,
			"[-1,0,-1,0]": 30,
			"[0,1,0,1]": -30,
			"[0,-1,0,-1]": 30,
			"[1,0,0,0]": 10,
			"[0,0,0,1]": 10,
			"[-1,0,0,0]": -10,
			"[0,0,0,-1]": 10
    }
}