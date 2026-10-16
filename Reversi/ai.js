var reversiAI = (() => {
    const black = document.getElementById('black-controller');
    const white = document.getElementById('white-controller');
    const simulations = document.getElementById('ai-simulations');
    const status = document.getElementById('ai-status');
    const retry = document.getElementById('ai-retry');
    let worker = null;
    let ready = false;
    let busy = false;
    let requestId = 0;
    let activeId = null;
    let failed = false;

    function enabled() {
        return black.value === 'ai' || white.value === 'ai';
    }

    function isTurn() {
        return gameState != 0 && (main.turn > 0 ? black : white).value === 'ai';
    }

    function fail(message) {
        if (worker) worker.terminate();
        worker = null;
        ready = busy = false;
        activeId = null;
        failed = true;
        status.textContent = 'AI 失败：' + message + '。请重试或关闭 AI 继续双人对弈。';
        retry.hidden = false;
    }

    function load() {
        status.textContent = '正在加载 AI 模型和 WASM…';
        try {
            const current = new Worker(new URL('./ai-worker.js', document.baseURI));
            worker = current;
            const id = activeId = ++requestId;
            current.onerror = event => {
                if (worker === current) fail(event.message || 'Worker 加载失败，请使用 HTTP(S) 访问');
            };
            current.onmessageerror = () => {
                if (worker === current) fail('无法读取 Worker 返回的数据');
            };
            current.onmessage = ({ data }) => {
                if (worker !== current || data.id !== activeId) return;
                if (data.type === 'error') {
                    fail(data.message);
                } else if (data.type === 'ready') {
                    ready = true;
                    activeId = null;
                    status.textContent = 'AI 已就绪';
                    request();
                } else if (data.type === 'progress') {
                    status.textContent = `AI 思考中：${data.completed} / ${data.total} 次模拟`;
                } else if (data.type === 'result') {
                    busy = false;
                    activeId = null;
                    if (!isTurn()) return;
                    const x = data.move % 8;
                    const y = Math.floor(data.move / 8);
                    const direction = main.ifput(x, y);
                    if (!direction) {
                        fail('AI 返回的落点不符合当前棋盘规则');
                        return;
                    }
                    // In human/AI play keep the human snapshot; AI/AI can undo one move.
                    if (black.value === 'ai' && white.value === 'ai') regmain = new chess(main);
                    main.drawone(x, y);
                    const state = main.put(x, y, direction);
                    status.textContent = `AI：${'ABCDEFGH'[x]}${y + 1}，${data.simulations} 次模拟，${(data.elapsed / 1000).toFixed(1)} 秒`;
                    afterMove(state);
                }
            };
            current.postMessage({ type: 'init', id });
        } catch (error) {
            fail(error.message);
        }
    }

    function request() {
        if (!enabled() || failed || busy) return;
        if (!worker) {
            load();
            return;
        }
        if (!ready || !isTurn()) return;
        busy = true;
        activeId = ++requestId;
        status.textContent = 'AI 思考中…';
        // Original chess uses +black/-white; v1 uses the opposite signs.
        worker.postMessage({
            type: 'search',
            id: activeId,
            board: Int8Array.from(main.bd.flat(), cell => -cell),
            player: -Math.sign(main.turn),
            simulations: Number(simulations.value),
        });
    }

    function cancel() {
        if (worker && (!ready || busy)) {
            worker.terminate();
            worker = null;
            ready = false;
        }
        busy = false;
        activeId = null;
        failed = false;
        retry.hidden = true;
        status.textContent = !enabled() ? 'AI 已关闭' : ready ? 'AI 已就绪' : '等待 AI 回合';
    }

    function changeController() {
        clearTimeout(moveTimer);
        cancel();
        main.draw();
        request();
    }
    black.addEventListener('change', changeController);
    white.addEventListener('change', changeController);
    retry.addEventListener('click', () => {
        cancel();
        request();
    });
    return { isTurn, request, cancel };
})();
