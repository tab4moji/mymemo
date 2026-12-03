/* ヘックス・ミニサッカー ロジック (UI非依存) */
(function (root) {
'use strict';

const C = {
  COLS: 6, ROWS: 11, STEPS: 7, MAX_TURNS: 30,
  RUN: 4,        // 最初にボールを持っていない選手(キーパー含む)の行動可能数
  DRIBBLE: 3,    // 最初にボールを持っている選手
  GK_MOVE: 4,
  TEAM_SIZE: 5,   // 4 + GK
  KICK_MAX: 3     // キックの最大距離(全選手共通)
};
const ACTIONS = ['dribble', 'kick'];
const ACTION_JP = { dribble: 'ドリブル', kick: 'キック' };

/* ---------- ヘックス座標 (odd-r オフセット, 先尖り) ---------- */
const toCube = (c, r) => { const x = c - ((r - (r & 1)) >> 1); return { x, y: -x - r, z: r }; };
const fromCube = q => ({ col: q.x + ((q.z - (q.z & 1)) >> 1), row: q.z });
function dist(a, b) {
  const p = toCube(a.col, a.row), q = toCube(b.col, b.row);
  return Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y), Math.abs(p.z - q.z));
}
function cubeRound(x, y, z) {
  let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
  const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
  if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
  return { x: rx, y: ry, z: rz };
}
function line(a, b) {
  const N = dist(a, b), p = toCube(a.col, a.row), q = toCube(b.col, b.row), out = [];
  for (let i = 0; i <= N; i++) {
    const t = N === 0 ? 0 : i / N;
    out.push(fromCube(cubeRound(p.x + (q.x - p.x) * t + 1e-6, p.y + (q.y - p.y) * t + 2e-6, p.z + (q.z - p.z) * t - 3e-6)));
  }
  return out;
}

/* ---------- コート ---------- */
// チーム0(青)は下のゴールを守り上へ攻める / チーム1(赤)は上のゴールを守り下へ攻める
const GOAL_ROW = [11, -1];
const GOAL_COLS = [[1, 2, 3], [1, 2, 3]];
// 行ごとに幅が違う: 偶数行は COLS マス、奇数行(半マスずれる行)は COLS-1 マス → 全体が長方形
const inField = (c, r) => r >= 0 && r < C.ROWS && c >= 0 && c < C.COLS - (r & 1);
const isGoalCellOf = (def, c, r) => r === GOAL_ROW[def] && GOAL_COLS[def].includes(c);
const goalCells = def => GOAL_COLS[def].map(c => ({ col: c, row: GOAL_ROW[def] }));
function cellKind(c, r) {
  if (inField(c, r)) return 'f';
  if (isGoalCellOf(0, c, r)) return 'g0';
  if (isGoalCellOf(1, c, r)) return 'g1';
  return null;
}
const FIELD = [];
for (let r = 0; r < C.ROWS; r++) for (let c = 0; c < C.COLS; c++) if (inField(c, r)) FIELD.push({ col: c, row: r });
// コート内の最短経路(幅が行ごとに違うので、直線が外へはみ出す場合に使う)
function route(a, b) {
  const k = c => c.col + ',' + c.row, prev = new Map([[k(a), null]]), q = [{ col: a.col, row: a.row }];
  for (let i = 0; i < q.length; i++) {
    const cur = q[i];
    if (cur.col === b.col && cur.row === b.row) break;
    for (const n of FIELD) if (dist(cur, n) === 1 && !prev.has(k(n))) { prev.set(k(n), cur); q.push(n); }
  }
  const out = []; let c = prev.has(k(b)) ? b : null;
  while (c && !(c.col === a.col && c.row === a.row)) { out.unshift({ col: c.col, row: c.row }); c = prev.get(k(c)); }
  return out;
}
// 直線がコート内に収まればそれ、はみ出すなら最短経路
// ボールは選手を飛び越えない: 蹴る位置と目標の間(両端を除く)で最初にいる選手が止める。
// ただしゴール直前の行(上下の端の行)にいる選手だけは飛び越える。
function blockerOnLine(P, a, b, ignore) {
  const ln = line(a, b);
  for (let i = 1; i < ln.length - 1; i++) {
    const c = ln[i];
    if (c.row === 0 || c.row === C.ROWS - 1) continue;   // ゴール直前の選手は飛び越える
    const q = P.find(x => x !== ignore && at(x, c));
    if (q) return q;
  }
  return null;
}
function walk(a, b) { const ln = line(a, b).slice(1); return ln.every(c => inField(c.col, c.row)) ? ln : route(a, b); }

/* ---------- ゲーム状態 ---------- */
const FORM = [[[3, 7], [1, 7], [4, 9], [2, 9]], [[3, 3], [1, 3], [4, 1], [2, 1]]];
const KICKOFF = [2, 5];   // コートの中心
const GKPOS = [[2, 11], [2, -1]];

function newGame() {
  const players = [];
  for (let t = 0; t < 2; t++) for (let i = 0; i < C.TEAM_SIZE; i++)
    players.push({ id: t * C.TEAM_SIZE + i, team: t, idx: i, gk: i === 0, col: 0, row: 0, path: [], pi: 0, frozen: false });
  const G = { players, score: [0, 0], turn: 1, ball: null,
    form: FORM.map(t => t.map(a => a.slice())), gkpos: GKPOS.map(a => a.slice()) };   // 監督が試合前に決める配置(得点後のキックオフにも使う)
  resetPositions(G, 0);
  return G;
}
function resetPositions(G, kickTeam) {
  for (const p of G.players) {
    const pos = p.gk ? G.gkpos[p.team] : G.form[p.team][p.idx - 1];
    p.col = pos[0]; p.row = pos[1];
  }
  // キックオフはコートの中心から(キックオフ側の選手1が中央に立つ)
  const k = G.players[kickTeam * C.TEAM_SIZE + 1];
  k.col = KICKOFF[0]; k.row = KICKOFF[1];
  G.ball = { mode: 'held', holder: k.id };
}
// 試合前に置ける場所: 自陣(チーム0=下半分 行6〜、チーム1=上半分 〜行4)。GKは自ゴール内
function placeCells(team, gk) {
  if (gk) return goalCells(team);
  const mid = Math.floor(C.ROWS / 2);
  return FIELD.filter(c => team === 0 ? c.row > mid : c.row < mid);
}
const holderOf = G => (G.ball.mode === 'held' ? G.players[G.ball.holder] : null);
const gkOf = (G, team) => G.players[team * C.TEAM_SIZE];

function ballDesc(G, s) {
  const b = G.ball;
  if (b.mode === 'held') { const h = G.players[b.holder]; const c = { col: h.col, row: h.row }; return { a: c, b: c, f: 0, held: true }; }
  if (b.mode === 'loose') return { a: b.cell, b: b.cell, f: 0 };
  // 蹴ったステップの終わりにはボールは目標の位置にある(次のステップで全員が動いたあとに着弾判定)
  return { a: b.from, b: b.to, f: s >= b.kickStep ? 1 : 0 };
}

const rnd = () => Math.random();
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const at = (p, c) => p.col === c.col && p.row === c.row;

/* ---------- ターン解決 ----------
 plans[id] = { dest:{col,row}, action, target:{col,row}, timing:1..3 }
 H = { step(s,prev,ballPrev,ballCur), event(text,kind), refresh() }
*/
// 蹴るステップ: kickAt(=蹴る前に歩く歩数)があれば kickAt+1 ステップ目(キックは1ステップを使う)。なければ timing
const kickStepOf = pl => pl.kickAt != null ? pl.kickAt + 1 : Math.max(1, Math.min(C.STEPS - 1, pl.timing || 1));

async function resolveTurn(G, plans, H) {
  const P = G.players;
  const holder0 = holderOf(G);
  let act = null, hplan = {};
  if (holder0) {
    hplan = plans[holder0.id] || {};
    act = hplan.action || 'dribble';
    if (act === 'kick' && !hplan.target) act = 'dribble';
  }
  const timing = Math.max(1, Math.min(C.STEPS - 1, hplan.timing || 1));

  for (const p of P) {
    p.path = []; p.pi = 0; p.frozen = false;
    // 行動可能数: 最初にボールを持っている選手は3、他は4
    p.max = p === holder0 ? C.DRIBBLE : (p.gk ? C.GK_MOVE : C.RUN);
    const pl = plans[p.id];
    if (!pl || !(pl.dest || pl.path)) continue;
    const maxM = p.max;
    let cells;
    if (pl.path) {   // 1歩ずつ指定された経路(同じマス=STAYも可)
      cells = []; let pv = p;
      for (const c of pl.path) { if (dist(pv, c) > 1) break; cells.push(c); pv = c; }
      cells = cells.slice(0, maxM);
    } else cells = (p.gk ? line(p, pl.dest).slice(1) : walk(p, pl.dest)).slice(0, maxM);
    for (const c of cells) {
      const ok = inField(c.col, c.row) || (p.gk && isGoalCellOf(p.team, c.col, c.row));   // GKは自ゴールとコート内を動ける
      if (!ok) break;
      p.path.push(c);
    }
  }

  // キックは指定したステップちょうど(その時点の位置から蹴り、蹴ったあとも歩き続ける)
  const kickStep = holder0 ? timing : 0;
  let goal = null;
  const kickedBy = new Set();

  for (let s = 1; s <= C.STEPS; s++) {
    const prev = {};
    for (const p of P) prev[p.id] = { col: p.col, row: p.row };
    const ballPrev = ballDesc(G, s - 1);

    // 全員が同じステップ時計で同時に1歩動く(乱数なし)
    //  ・同じマスを目指した選手は全員止まる / 止まっている人のマスには入れない / 互いに入れ替わりはできない
    //  ・ボール保持者の行く手を相手が塞いだら(止まっている相手のマス、または同じマスを同時に目指した相手)ボールはその相手へ
    const pending = [];
    const holdingId = G.ball.mode === 'held' ? G.ball.holder : -1;
    const moves = [], stays = [];
    for (const p of P) {
      const holding = p.id === holdingId;
      const lim = p.max;
      if (p.frozen || p.pi >= p.path.length || p.pi >= lim) continue;
      if (holding) {   // キックの1ステップは動かない
        const kq = plans[p.id];
        if (kq && kq.target && kq.action === 'kick' && !kickedBy.has(p.id) && s >= kickStepOf(kq)) continue;
      }
      if (at(p, p.path[p.pi])) { stays.push(p); continue; }
      moves.push({ p, n: p.path[p.pi], holding });
    }
    const alive = moves.slice();
    for (let changed = true; changed;) {
      changed = false;
      const moving = new Set(alive.map(m => m.p.id));
      for (const m of alive.slice()) {
        const occ = P.find(q => q !== m.p && at(q, m.n));
        let blocked = false;
        if (occ) {
          if (!moving.has(occ.id)) blocked = true;
          else { const om = alive.find(x => x.p === occ); if (om && at(om.n, m.p)) blocked = true; }
        }
        if (!blocked && alive.some(x => x !== m && at(x.n, m.n))) blocked = true;
        if (blocked) { alive.splice(alive.indexOf(m), 1); changed = true; }
      }
    }
    const hm = moves.find(m => m.holding);
    if (hm && !alive.includes(hm)) {
      const p = hm.p, n = hm.n;
      let blocker = null;
      const occ = P.find(q => q !== p && at(q, n));
      if (occ && occ.team !== p.team && !alive.some(x => x.p === occ)) blocker = occ;
      if (!blocker) {
        const cand = moves.filter(x => x.p.team !== p.team && at(x.n, n)).map(x => x.p).sort((a, b) => a.id - b.id);
        if (cand.length) blocker = cand[0];
      }
      if (blocker) {
        G.ball = { mode: 'held', holder: blocker.id };
        pending.push([`${label(blocker)} が ${label(p)} の行く手を遮ってボール奪取!`, 'steal']);
      }
    }
    const blocked = moves.filter(m => !alive.includes(m)).map(m => ({ id: m.p.id, from: { col: m.p.col, row: m.p.row }, to: { col: m.n.col, row: m.n.row } }));
    for (const m of alive) { m.p.col = m.n.col; m.p.row = m.n.row; m.p.pi++; }
    for (const p of stays) p.pi++;
    const ballCur = ballDesc(G, s);
    await H.step(s, prev, ballPrev, ballCur, blocked);
    for (const [t, k] of pending) await H.event(t, k);

    // こぼれ球の確保
    if (G.ball.mode === 'loose') {
      const p = P.find(q => at(q, G.ball.cell));
      if (p) { G.ball = { mode: 'held', holder: p.id }; await H.event(`${label(p)} がこぼれ球を確保`, 'info'); }
    }

    // キック(ボールを持っている選手が、指定ステップ以降に最初に蹴る。途中でボールを持った選手も可)
    if (G.ball.mode === 'held') {
      const kp = P[G.ball.holder], kpl = plans[kp.id];
      let ka = kp === holder0 ? act : (kpl && kpl.action);
      if (ka === 'kick' && kpl && kpl.target && !kickedBy.has(kp.id)
          && s >= kickStepOf(kpl)) {
        let tgt = kpl.target, ok = true;
        const isShot = isGoalCellOf(1 - kp.team, tgt.col, tgt.row);
        const kr = C.KICK_MAX;   // キックは最大3マス
        if (dist(kp, tgt) < 1) ok = false;
        else if (isShot) { if (dist(kp, tgt) > kr) ok = false; }
        else {
          if (dist(kp, tgt) > kr) { const ln = line(kp, tgt); tgt = ln[Math.min(kr, ln.length - 1)]; }
          if (!inField(tgt.col, tgt.row) && !isGoalCellOf(kp.team, tgt.col, tgt.row)) ok = false;
        }
        const F = 0;   // ボールは蹴ったステップ内に目標に届いて着弾判定される
        if (!ok || s + F > C.STEPS) kickedBy.add(kp.id);   // 蹴れない時はあきらめる
        const blk = ok ? blockerOnLine(P, kp, tgt, kp) : null;
        if (ok && blk && s + F <= C.STEPS) {   // 間にいる選手に止められた
          kickedBy.add(kp.id);
          const from = { col: kp.col, row: kp.row };
          G.ball = { mode: 'held', holder: blk.id };
          if (H.fly) await H.fly(from, { col: blk.col, row: blk.row });
          await H.event(blk.team === kp.team ? `${label(kp)} のキックが味方 ${label(blk)} に当たった` : `${label(blk)} がキックをカット!`, blk.team === kp.team ? 'info' : 'steal');
        } else if (ok && s + F <= C.STEPS) {
          kickedBy.add(kp.id);
          G.ball = { mode: 'flight', from: { col: kp.col, row: kp.row }, to: { col: tgt.col, row: tgt.row },
                     kickStep: s, arr: s + F, shot: isShot, team: kp.team, kicker: kp.id };
          if (H.fly) await H.fly(G.ball.from, G.ball.to);
          await H.event(`${label(kp)} の${isShot ? 'シュート' : 'キック'}!`, isShot ? 'shot' : 'info');
        }
      }
    }

    // 着弾
    if (G.ball.mode === 'flight' && G.ball.arr === s) {
      const b = G.ball;
      if (b.shot) {
        const K = gkOf(G, 1 - b.team);
        const kd = dist(K, b.to);
        const saved = kd === 0;   // キーパーがいるマスに着弾したらセーブ、いなければゴール
        if (saved) {
          G.ball = { mode: 'held', holder: K.id };
          await H.event(`${label(K)} セーブ!`, 'save');
        } else {
          G.score[b.team]++;
          goal = b.team;
          await H.event(`ゴール!!! シュートが決まった`, 'goal');
          break;
        }
      } else {
        // 着弾点のマスにいる選手だけが触れる(隣のマスからは自動で拾わない)
        const w = P.find(q => q.id !== b.kicker && at(q, b.to));
        if (w) {
          G.ball = { mode: 'held', holder: w.id };
          await H.event(w.team === b.team ? `パス成功 → ${label(w)}` : `インターセプト! ${label(w)}`, w.team === b.team ? 'info' : 'steal');
        } else {
          G.ball = { mode: 'loose', cell: { col: b.to.col, row: b.to.row } };
          await H.event('こぼれ球', 'info');
        }
      }
    }
  }
  if (G.ball.mode === 'flight') G.ball = { mode: 'loose', cell: { col: G.ball.to.col, row: G.ball.to.row } };
  for (const p of P) { p.path = []; p.pi = 0; p.frozen = false; }
  return { goal };
}
const TEAM_JP = ['青', '赤'];
function label(p) { return p.gk ? `${TEAM_JP[p.team]}GK` : `${TEAM_JP[p.team]}${p.idx}`; }

/* ---------- CPU ---------- */
function aiPlan(G, team) {
  const P = G.players, me = P.filter(p => p.team === team), opp = P.filter(p => p.team !== team);
  const plans = {}, reserved = new Set();
  const key = c => c.col + ',' + c.row;
  const atkGoals = goalCells(1 - team), atkC = atkGoals[1];
  const ownGoals = goalCells(team), ownC = ownGoals[1];
  const b = G.ball, holder = holderOf(G);
  const iHave = holder && holder.team === team;
  const oppField = opp.filter(p => !p.gk), oppGK = opp[0];
  const fieldMe = me.filter(p => !p.gk);
  const minOpp = c => Math.min(...oppField.map(q => dist(c, q)));
  const wantCol = [1, 2, 3, 4];
  const pick = (p, range, score) => {
    let best = null, bs = Infinity;
    for (const c of FIELD) {
      const d = dist(p, c);
      if (d > range || reserved.has(key(c))) continue;
      const s = score(c, d) + rnd() * 0.6;
      if (s < bs) { bs = s; best = c; }
    }
    if (!best) best = { col: p.col, row: p.row };
    reserved.add(key(best));
    return { col: best.col, row: best.row };
  };
  const assigned = new Set();

  function planPass(h, plan) {
    let best = null, bs = Infinity, br = null;
    for (const r of fieldMe) {
      if (r === h) continue;
      for (const c of FIELD) {
        const dh = dist(h, c);
        if (dh > C.KICK_MAX || dh < 2 || dist(r, c) > C.RUN || reserved.has(key(c))) continue;
        if (blockerOnLine(P, h, c, h)) continue;   // 間に選手がいるコースは使わない
        const s = dist(c, atkC) + (minOpp(c) < 2 ? 4 : 0) + (h.gk ? 0 : (dist(h, atkC) - dist(c, atkC) < 1 ? 5 : 0)) + rnd() * 1.5;
        if (s < bs) { bs = s; best = c; br = r; }
      }
    }
    if (!best) return false;
    const F = 0, need = dist(br, best);
    let t = 3;
    for (let k = 1; k <= 5; k++) if (k + F >= need) { t = k; break; }
    plan.action = 'kick'; plan.target = best; plan.timing = t;
    plans[br.id] = { dest: { col: best.col, row: best.row } };
    const inR = atkGoals.filter(g => dist(best, g) <= C.KICK_MAX);
    if (inR.length && rnd() < 0.6) {   // ボールを持ったらダイレクトシュート
      plans[br.id].action = 'kick'; plans[br.id].timing = 1;
      plans[br.id].target = inR.slice().sort((a, c) => dist(c, oppGK) - dist(a, oppGK))[rnd() < 0.7 ? 0 : inR.length - 1];
    }
    reserved.add(key(best)); assigned.add(br);
    return true;
  }

  if (iHave) {
    const h = holder, plan = (plans[h.id] = {});
    reserved.add(key(h));
    if (h.gk) {
      if (!planPass(h, plan)) {
        let best = null, bs = Infinity;
        for (const c of FIELD) { if (dist(h, c) <= C.KICK_MAX && dist(h, c) >= 2) { const s = dist(c, atkC) + rnd() * 2; if (s < bs) { bs = s; best = c; } } }
        plan.action = 'kick'; plan.target = best; plan.timing = 2;
      }
    } else {
      const inRange = atkGoals.filter(g => dist(h, g) <= C.KICK_MAX && !blockerOnLine(P, h, g, h));
      if (inRange.length && rnd() < 0.85) {
        let tgt;
        if (rnd() < 0.65) tgt = inRange.slice().sort((a, c) => dist(c, oppGK) - dist(a, oppGK))[0];
        else tgt = inRange[Math.floor(rnd() * inRange.length)];
        plan.action = 'kick'; plan.target = tgt; plan.timing = 1 + Math.floor(rnd() * 4);
      } else {
        const r = rnd();
        if (r < 0.35 && planPass(h, plan)) { /* パス */ }
        else {
          plan.action = 'dribble';
          plan.dest = pick(h, C.DRIBBLE, c => dist(c, atkC) + (minOpp(c) <= 1 ? 3 : 0));
        }
      }
    }
  }

  const ownFrontRow = team === 0 ? C.ROWS - 1 : 0;
  // シュートコース上で実際にブロックできるマス(ゴール直前の行は飛び越えられるので除外)
  const shotBlockCells = new Set();
  if (!iHave && holder) {
    for (const g of ownGoals) {
      const sl = line(holder, g);
      for (let i = 1; i < sl.length - 1; i++) {
        const c = sl[i];
        if (inField(c.col, c.row) && c.row !== 0 && c.row !== C.ROWS - 1) shotBlockCells.add(key(c));
      }
    }
  }

  for (const p of fieldMe) {
    if (plans[p.id] || assigned.has(p)) continue;
    let dest;
    if (iHave) {
      dest = pick(p, C.RUN, c => dist(c, atkC) + Math.abs(c.col - wantCol[p.idx - 1]) * 0.4 + (minOpp(c) < 2 ? 3 : 0) + (dist(c, holder) < 2 ? 2 : 0));
    } else if (holder) {
      const ln = line(holder, ownC);
      const safeLn = ln.filter(c => inField(c.col, c.row) && c.row !== ownFrontRow);
      const mates = fieldMe.slice().sort((a, c) => dist(a, holder) - dist(c, holder));
      if (mates[0] === p) {
        const pred = ln[Math.min(2, ln.length - 1)];
        const penFront = holder.row === ownFrontRow ? 0 : 6;   // 相手がゴール直前にいるときだけ詰める
        dest = pick(p, C.RUN, c => dist(c, pred) + (c.row === ownFrontRow ? penFront : 0));
      } else {
        const mid = safeLn.length ? safeLn[Math.min(safeLn.length - 1, 2 + p.idx)] : ln[Math.min(2, ln.length - 1)];
        dest = pick(p, C.RUN, c => dist(c, mid) + Math.abs(c.col - wantCol[p.idx - 1]) * 0.35
          + (c.row === ownFrontRow ? 10 : 0)   // ゴール直前はシュート抜けするので避ける
          - (shotBlockCells.has(key(c)) ? 2.5 : 0));   // 実際にシュートを止められるコースを優先
      }
    } else {
      const bc = b.mode === 'loose' ? b.cell : atkC;
      const mates = fieldMe.slice().sort((a, c) => dist(a, bc) - dist(c, bc));
      if (mates[0] === p) dest = pick(p, C.RUN, c => dist(c, bc));
      else dest = pick(p, C.RUN, c => dist(c, atkC) * 0.5 + dist(c, bc) * 0.5 + Math.abs(c.col - wantCol[p.idx - 1]) * 0.3 + (c.row === ownFrontRow ? 6 : 0));
    }
    plans[p.id] = { dest };
  }

  const K = me[0];
  if (!plans[K.id]) {
    let dest = ownGoals[1];
    if (holder && holder.team !== team && dist(holder, ownC) <= C.KICK_MAX + 3) {
      if (rnd() < 0.5) dest = ownGoals.slice().sort((a, c) => Math.abs(a.col - holder.col) - Math.abs(c.col - holder.col))[0];
      else dest = ownGoals[Math.floor(rnd() * 3)];
    }
    plans[K.id] = { dest };
  }
  return plans;
}

const Engine = { C, ACTIONS, ACTION_JP, dist, line, inField, isGoalCellOf, goalCells, cellKind, FIELD, route, walk, blockerOnLine,
  newGame, resetPositions, placeCells, holderOf, gkOf, ballDesc, resolveTurn, aiPlan, label, TEAM_JP };
root.Engine = Engine;
if (typeof module !== 'undefined') module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
