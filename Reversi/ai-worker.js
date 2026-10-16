self.importScripts('./chess.js');

const RUNTIME = 'https://madderscientist.github.io/noteDigger/dataProcess/AI/dist/';
let session;

function encodeInput(board, player) {
    const input = new Float32Array(128);
    input.set(board);
    input.fill(player, 64);
    return input;
}

function maskedSoftmax(logits, moves) {
    const max = Math.max(...moves.map(move => logits[move]));
    const policy = new Float64Array(64);
    let sum = 0;
    for (const move of moves) {
        policy[move] = Math.exp(logits[move] - max);
        sum += policy[move];
    }
    for (const move of moves) policy[move] /= sum;
    return policy;
}

function createNode(game) {
    return {
        game,
        board: Int8Array.from(game.bd.flat(), cell => -cell),
        player: -Math.sign(game.turn),
        moves: game.wherecan.map(([move]) => move),
        terminal: game.wherecan.length === 0,
        visits: 0,
        edges: null,
    };
}

async function expand(node, evaluate) {
    if (node.terminal) return -node.game.score().winner * node.player;
    const { logits, value } = await evaluate(node.board, node.player);
    const policy = maskedSoftmax(logits, node.moves);
    node.edges = node.moves.map(move => ({ move, prior: policy[move], visits: 0, total: 0, child: null }));
    return value;
}

// Sequential PUCT: no training noise or virtual loss. Backup uses actual colors,
// not depth parity, because a forced pass can give the same color two turns.
async function search(board, player, evaluate, { simulations = 800, cPuct = 1.25, onProgress } = {}) {
    const occupied = Array.from(board).filter(cell => cell !== 0).length;
    const game = new chess({
        bd: Array.from({ length: 8 }, (_, y) => Array.from(board.slice(y * 8, y * 8 + 8), cell => -cell)),
        turn: -player * Math.max(1, occupied),
    });
    const root = createNode(game);
    if (root.terminal) return { move: null, value: -game.score().winner * player, visits: [], simulations: 0 };
    await expand(root, evaluate);
    const started = performance.now();
    for (let completed = 1; completed <= simulations; completed++) {
        let node = root;
        const path = [];
        while (node.edges) {
            let best = null;
            let bestScore = -Infinity;
            const scale = Math.sqrt(Math.max(1, node.visits));
            for (const edge of node.edges) {
                const q = edge.visits ? edge.total / edge.visits : 0;
                const u = cPuct * edge.prior * scale / (1 + edge.visits);
                if (q + u > bestScore) {
                    best = edge;
                    bestScore = q + u;
                }
            }
            path.push({ node, edge: best });
            if (!best.child) {
                const next = new chess(node.game);
                const x = best.move % 8;
                const y = Math.floor(best.move / 8);
                next.put(x, y, next.ifput(x, y));
                best.child = createNode(next);
            }
            node = best.child;
        }
        const whiteValue = await expand(node, evaluate) * node.player;
        node.visits++;
        for (const step of path) {
            step.node.visits++;
            step.edge.visits++;
            step.edge.total += whiteValue * step.node.player;
        }
        if (onProgress && (completed % 16 === 0 || completed === simulations)) {
            onProgress({ completed, total: simulations, elapsed: performance.now() - started });
        }
    }
    const visits = root.edges.map(edge => ({
        move: edge.move,
        visits: edge.visits,
        prior: edge.prior,
        value: edge.visits ? edge.total / edge.visits : 0,
    }));
    const best = visits.reduce((a, b) => b.visits > a.visits ? b : a);
    return {
        move: best.move,
        value: best.value * root.player * player,
        visits,
        simulations,
        elapsed: performance.now() - started,
    };
}

async function initialize() {
    self.importScripts(RUNTIME + 'bundle.min.js');
    ort.env.wasm.wasmPaths = RUNTIME;
    // GitHub Pages does not supply the COOP/COEP headers required by WASM threads.
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    session = await ort.InferenceSession.create(new URL('./model.onnx', self.location.href).href, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
    });
}

async function evaluate(board, player) {
    const input = new ort.Tensor('float32', encodeInput(board, player), [1, 2, 8, 8]);
    let outputs;
    try {
        outputs = await session.run({ board: input });
        return {
            logits: Float32Array.from(outputs.policy_logits.data),
            value: outputs.value.data[0],
        };
    } finally {
        input.dispose?.();
        if (outputs) {
            for (const tensor of Object.values(outputs)) tensor.dispose?.();
        }
    }
}

self.onmessage = async ({ data }) => {
    const { type, id } = data;
    try {
        if (type === 'init') {
            await initialize();
            self.postMessage({ type: 'ready', id });
        } else {
            const result = await search(data.board, data.player, evaluate, {
                simulations: data.simulations,
                onProgress: progress => self.postMessage({ type: 'progress', id, ...progress }),
            });
            self.postMessage({ type: 'result', id, ...result });
        }
    } catch (error) {
        self.postMessage({ type: 'error', id, message: error.message || String(error) });
    }
};
