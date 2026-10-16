globalThis.chess = class chess {
    constructor(ano) {
        if (ano != undefined) {
            this.bd = ano.bd.map(row => row.slice());
            this.turn = ano.turn;
            this.Refresh();
        } else {
            // Positive is black, negative is white; |turn| is the occupied count.
            this.bd = Array.from({ length: 8 }, () => Array(8).fill(0));
            this.bd[3][3] = this.bd[4][4] = -1;
            this.bd[3][4] = this.bd[4][3] = 1;
            this.turn = 4;
            this.RefreshValues();
        }
    }
    is(x, y) {
        if (this.bd[y][x]) return;
        let dx = [-1, -1, 0, 1, 1, 1, 0, -1];
        let dy = [0, -1, -1, -1, 0, 1, 1, 1];
        let direction = 0;
        for (let k = 0; k < 8; k++) {
            let tempx = x + dx[k];
            let tempy = y + dy[k];
            let flag = false;
            while (true) {
                if (tempx < 0 || tempy < 0 || tempx > 7 || tempy > 7) {
                    flag = false;
                    break;
                }
                if (this.bd[tempy][tempx] * this.turn < 0) {
                    tempx += dx[k];
                    tempy += dy[k];
                    flag = true;
                } else break;
            }
            if (flag && this.bd[tempy][tempx]) direction |= 1 << k;
        }
        if (direction) this.wherecan.push([x + y * 8, direction]);
    }
    RefreshValues() {
        this.wherecan = [];
        for (let y = 0; y < 8; y++)
            for (let x = 0; x < 8; x++)
                this.is(x, y);
    }
    ifput(x, y) {
        for (let i = 0; i < this.wherecan.length; i++) {
            if (this.wherecan[i][0] == x + y * 8) return this.wherecan[i][1];
        }
        return false;
    }
    put(x, y, location) {
        this.bd[y][x] = (this.turn > 0) ? 1 : -1;
        let dx = [-1, -1, 0, 1, 1, 1, 0, -1];
        let dy = [0, -1, -1, -1, 0, 1, 1, 1];
        for (let i = 0; i < 8; i++) {
            if (location & 1 << i) {
                let tempx = x + dx[i];
                let tempy = y + dy[i];
                while (this.bd[tempy][tempx] * this.turn < 0) {
                    this.bd[tempy][tempx] *= -1;
                    tempx += dx[i];
                    tempy += dy[i];
                }
            }
        }
        this.turn = (this.turn < 0) ? 1 - this.turn : -1 - this.turn;
        return this.Refresh();
    }
    Refresh() {
        // Clear legal moves even on a full board, including cloned terminal states.
        this.RefreshValues();
        if (Math.abs(this.turn) == 64) return 0;
        if (this.wherecan.length) return 1;
        this.turn *= -1;
        this.RefreshValues();
        return this.wherecan.length ? -1 : 0;
    }
    score() {
        let black = 0;
        let white = 0;
        for (const row of this.bd) {
            for (const cell of row) {
                if (cell > 0) black++;
                else if (cell < 0) white++;
            }
        }
        return { black, white, empty: 64 - black - white, winner: Math.sign(black - white) };
    }
};
