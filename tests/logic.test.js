import test from 'node:test';
import assert from 'node:assert/strict';
import { averageRecords, bestRow, buildRows, expectedTotal, nextWinLimit, rateAt } from '../logic.js';

const GOLD = { bronze: 0, silver: 0, gold: 1 };
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('排出確率は 2・4・7・13 連勝目で上がり、以降は変わらない', () => {
  assert.deepEqual([1, 2, 3, 4, 6, 7, 12, 13, 24, 100].map((k) => rateAt(k).gold),
    [0.01, 0.03, 0.03, 0.06, 0.06, 0.1, 0.1, 0.15, 0.15, 0.15]);
});

// 元資料の「100周したときの期待値」。端数の周は1戦少なく数えられている（割り切れない n では計99戦）
const REFERENCE = `1 25 10 1
2 37.5 15 2
3 41.25 16.5 2.31
4 50 20 3.25
5 55 22 3.8
6 57.25 22.9 4.07
7 63.25 25.3 4.91
8 67.25 26.9 5.47
9 71.5 28.6 6.05
10 75 30 6.5
11 76.5 30.6 6.75
12 77.25 30.9 6.87
13 79 32.3 7.45
14 80.75 33.7 8.06
15 81.5 34.4 8.35
16 82.25 35.3 8.77
17 84 36.3 9.15
18 84 36.6 9.3
19 84.5 37.3 9.63
20 87.5 39 10.25`;

test('元資料の期待値の表と一致する', () => {
  for (const line of REFERENCE.split('\n')) {
    const [n, ...want] = line.split(' ').map(Number);
    const full = expectedTotal(n);
    const rest = expectedTotal(Math.max(0, (100 % n) - 1));
    ['bronze', 'silver', 'gold'].forEach((c, i) =>
      near(full[c] * Math.floor(100 / n) + rest[c], want[i], 1e-6));
  }
});

test('同じ連勝数の記録は平均する', () => {
  assert.deepEqual(averageRecords([{ n: 3, sec: 100 }, { n: 1, sec: 20 }, { n: 3, sec: 200 }]),
    [{ n: 1, sec: 20, count: 1 }, { n: 3, sec: 150, count: 2 }]);
});

test('間の連勝数は直線で補い、記録の最大より先は作らない', () => {
  const rows = buildRows([{ n: 2, sec: 100 }, { n: 4, sec: 300 }], GOLD);
  assert.deepEqual(rows.map((r) => [r.n, r.sec, r.measured]),
    [[1, 50, false], [2, 100, true], [3, 200, false], [4, 300, true]]);
  near(rows[3].scorePerHour, (0.13 * 3600) / 300);
});

test('リセットの時間は1周に1回だけ足す', () => {
  const [row] = buildRows([{ n: 1, sec: 60 }], GOLD, 30);
  near(row.scorePerHour, (0.01 * 3600) / 90);
});

test('その1勝の効率が平均を上回るときだけ、平均が上がる', () => {
  const sec = [60, 130, 210, 300, 420, 570, 750, 980, 1300];
  const rows = buildRows(sec.map((s, i) => ({ n: i + 1, sec: s })), GOLD);
  for (let i = 1; i < rows.length; i++) {
    assert.equal(rows[i].lapPerHour > rows[i - 1].scorePerHour,
      rows[i].scorePerHour > rows[i - 1].scorePerHour);
  }
  assert.equal(bestRow(rows).n, 7); // 0.35個÷750秒 > 0.45個÷980秒
});

test('時間が増えていない連勝は、1勝だけの効率を出さない', () => {
  const rows = buildRows([{ n: 1, sec: 60 }, { n: 2, sec: 50 }], GOLD);
  assert.equal(rows[1].lapPerHour, null);
});

test('次の1勝の制限時間ちょうどなら、最高効率と並ぶ', () => {
  const records = [{ n: 1, sec: 60 }, { n: 2, sec: 130 }, { n: 3, sec: 400 }];
  const rows = buildRows(records, GOLD, 10);
  const limit = nextWinLimit(rows, GOLD, 10);
  assert.equal(limit.n, 4);
  const next = buildRows([...records, { n: 4, sec: 400 + limit.sec }], GOLD, 10);
  near(next[3].scorePerHour, bestRow(rows).scorePerHour);
});

test('記録が無ければ空', () => {
  assert.deepEqual(buildRows([], GOLD), []);
  assert.equal(bestRow([]), null);
  assert.equal(nextWinLimit([], GOLD), null);
});
