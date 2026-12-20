// 計算だけを置く（画面に触らない）。時間の単位は秒。

export const COOKIES = ['bronze', 'silver', 'gold'];

/** 1戦あたりの排出確率。from 連勝目からこの確率になる。 */
export const STAGES = [
  { from: 1, bronze: 0.25, silver: 0.1, gold: 0.01 },
  { from: 2, bronze: 0.5, silver: 0.2, gold: 0.03 },
  { from: 4, bronze: 0.75, silver: 0.3, gold: 0.06 },
  { from: 7, bronze: 1, silver: 0.4, gold: 0.1 },
  { from: 13, bronze: 1, silver: 0.5, gold: 0.15 },
];

export const MAX_STREAK = 200;

/** k 連勝目の1戦の排出確率 */
export function rateAt(k) {
  let found = STAGES[0];
  for (const stage of STAGES) if (k >= stage.from) found = stage;
  return found;
}

/** 1連勝目から n 連勝目までの期待値の合計 */
export function expectedTotal(n) {
  const total = { bronze: 0, silver: 0, gold: 0 };
  for (let k = 1; k <= n; k++) {
    const rate = rateAt(k);
    for (const c of COOKIES) total[c] += rate[c];
  }
  return total;
}

export function weigh(amounts, weights) {
  return COOKIES.reduce((sum, c) => sum + amounts[c] * weights[c], 0);
}

/** 同じ連勝数の記録を平均する。戻り値は n の昇順 */
export function averageRecords(records) {
  const groups = new Map();
  for (const { n, sec } of records) {
    const g = groups.get(n) || { n, sum: 0, count: 0 };
    g.sum += sec;
    g.count += 1;
    groups.set(n, g);
  }
  return [...groups.values()]
    .map((g) => ({ n: g.n, sec: g.sum / g.count, count: g.count }))
    .sort((a, b) => a.n - b.n);
}

/**
 * 1連勝から記録のある最大の連勝数までの行を作る。
 * 記録の無い連勝数は、前後の記録（前が無ければ0連勝=0秒）から直線で補う。
 * 最大より先は、敵が強くなって時間が延びる分が分からないので出さない。
 */
export function buildRows(records, weights, resetSec = 0) {
  const points = averageRecords(records);
  const rows = [];
  let prev = { n: 0, sec: 0 };
  const total = { bronze: 0, silver: 0, gold: 0 };
  let prevSec = 0;
  for (const point of points) {
    for (let n = prev.n + 1; n <= point.n; n++) {
      const measured = n === point.n;
      const sec = measured
        ? point.sec
        : prev.sec + ((point.sec - prev.sec) * (n - prev.n)) / (point.n - prev.n);
      const rate = rateAt(n);
      for (const c of COOKIES) total[c] += rate[c];
      const perHour = {};
      for (const c of COOKIES) perHour[c] = (total[c] * 3600) / (sec + resetSec);
      const lapSec = sec - prevSec;
      rows.push({
        n,
        sec,
        measured,
        count: measured ? point.count : 0,
        expected: { ...total },
        perHour,
        score: weigh(total, weights),
        scorePerHour: weigh(perHour, weights),
        // その1勝だけの効率。記録のばらつきで時間が増えていないときは出せない
        lapPerHour: lapSec > 0 ? (weigh(rate, weights) * 3600) / lapSec : null,
      });
      prevSec = sec;
    }
    prev = point;
  }
  return rows;
}

export function bestRow(rows) {
  return rows.reduce((best, r) => (!best || r.scorePerHour > best.scorePerHour ? r : best), null);
}

/**
 * 記録の次の連勝を何秒以内に終えれば、今の最高効率を上回るか。
 * 0以下なら、どれだけ速くても上回れない。
 */
export function nextWinLimit(rows, weights, resetSec = 0) {
  const best = bestRow(rows.filter((r) => r.measured));
  if (!best || !(best.scorePerHour > 0)) return null;
  const last = rows[rows.length - 1];
  const n = last.n + 1;
  const score = weigh(expectedTotal(n), weights);
  return { n, sec: (score * 3600) / best.scorePerHour - resetSec - last.sec };
}
