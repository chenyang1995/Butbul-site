(() => {
  const $ = (id) => document.getElementById(id);
  const pct = (value) => value == null || Number.isNaN(Number(value)) ? "—" : (100 * Number(value)).toFixed(2) + "%";
  const interval = (pair) => !pair ? "—" : pct(pair[0]) + "–" + pct(pair[1]);
  const yuan = (value) => value == null || Number.isNaN(Number(value)) ? "N/A" : Number(value).toFixed(2) + "元";
  const spText = (value) => value == null || Number.isNaN(Number(value)) ? "缺价" : Number(value).toFixed(2);
  const statusText = {
    unknown: "未知/证据不足",
    observation: "观察",
    not_met: "未达标",
    unproven: "未证",
    pending: "待结算",
    baseline_observation: "市场基线观察",
    historical_90_candidate_needs_future_open: "历史候选，仍待未来开封",
  };
  let cache = null;

  function card(title, body) {
    return `<article class="reliability-card"><b>${title}</b>${body}</article>`;
  }

  function fold(title, body) {
    return `<details class="reliability-fold"><summary>${title}</summary><div class="reliability-fold-body">${body}</div></details>`;
  }

  function statsLine(stats) {
    if (!stats) return "<p>无样本</p>";
    return `<p>样本 ${stats.n ?? "—"} · 命中 ${stats.hits ?? "—"} · 命中率 ${pct(stats.rate)} · 区间 ${interval(stats.wilson95)} · 覆盖 ${pct(stats.coverage)}</p>`;
  }

  function quoteLine(quotes) {
    const line = (quotes || []).map((item) => `${item.label || item.pick} SP ${spText(item.sp)}`).join(" · ");
    return line ? `赛前参考价、非锁价 ${line}` : "缺价";
  }

  function dataStatus(row) {
    const quotes = row.had_quotes || [];
    const priced = quotes.length === 3 && quotes.every((item) => Number(item.sp) > 1);
    return priced && row.data_status !== "insufficient" ? "官方报价已核" : "资料不足";
  }

  function validProb(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 && number <= 1 ? number : null;
  }

  function hadKey(label) {
    return { "主胜": "home", "平": "draw", "客胜": "away" }[label] || null;
  }

  function beijingToday() {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }

  let reliabilityDay = null;
  let selectedGroupLegs = 2, selectedGroupBets = 1;

  function currentCards(board, day) {
    if (!board || !Array.isArray(board.board)) return [];
    const stab = board.stability_observation;
    const stabOk = stab && stab.observation_only === true && stab.snapshot_id === board.snapshot_id;
    const labels = { home: "主胜", draw: "平", away: "客胜" };
    return board.board.filter((row) => row.issue_date === day).map((row) => {
      const v5 = board.v5_output?.[String(row.official_match_id)] || {};
      const wdl = v5.wdl || {};
      const keys = ["away", "draw", "home"].filter((key) => Number.isFinite(Number(wdl[key])));
      keys.sort((a, b) => Number(wdl[b]) - Number(wdl[a]) || a.localeCompare(b));
      const published = stabOk ? stab.rows?.[String(row.official_match_id)] : null;
      const direction = published?.direction || (keys[0] ? labels[keys[0]] : null);
      const second = published?.second || (keys[1] ? labels[keys[1]] : null);
      const singleP = validProb(wdl[hadKey(direction)]);
      const secondP = second && second !== direction ? validProb(wdl[hadKey(second)]) : null;
      const odds = row.odds || {};
      const quotes = [odds.home, odds.draw, odds.away].every((value) => Number(value) > 1)
        ? [{ label: "主胜", sp: odds.home }, { label: "平", sp: odds.draw }, { label: "客胜", sp: odds.away }]
        : [];
      const span = row.analysis?.span;
      const spanPct = Number(row.analysis?.span_pct);
      const ttg = Number.isInteger(span) && span >= 0 && span <= 6
        ? { status: "observation", pick_labels: [String(span), span === 6 ? "7+" : String(span + 1)], p: Number.isFinite(spanPct) ? (spanPct > 1 ? spanPct / 100 : spanPct) : null, p2: v5.total_goals?.["2"], p3: v5.total_goals?.["3"] }
        : { status: "unknown", reason: "缺同一快照进球区间" };
      let had = { status: "unknown", reason: "缺同一快照胜平负" };
      if (direction && singleP != null && second && secondP != null) {
        const doubleP = singleP + secondP;
        if (doubleP <= 1 + 1e-9) had = { status: "observation", pick_labels: [direction, second], p: doubleP, p_single: singleP, width: 2 };
      } else if (direction && singleP != null) {
        had = { status: "observation", pick_labels: [direction], p: singleP, p_single: singleP, width: 1 };
      }
      return {
        match_no: row.match_no, home: row.home, away: row.away, league: row.league, kickoff: row.kickoff,
        issue_date: row.issue_date, quote_at: row.lottery_pools?.had?.at || null, had_quotes: quotes,
        data_status: row.sale_verified === true && quotes.length === 3 ? "checked" : "insufficient",
        reliability_status: (published ? published.level + " " : "") + "观察/未达验收",
        had, ttg, source_note: "当前研究快照 " + (board.updated_at || board.snapshot_id || ""),
      };
    });
  }

  function renderCurrentTeams(current) {
    const cards = current?.cards || [];
    if (!cards.length) return `<div class="reliability-empty">当日真实比赛快照未挂接</div>`;
    return cards.map((row) => {
      const had = row.had || {};
      const ttg = row.ttg || {};
      const labels = had.pick_labels || [];
      const double = labels.length >= 2;
      const combined = validProb(had.p) ?? (Number(had.p) > 1 && Number(had.p) <= 100 ? Number(had.p) / 100 : null);
      const singleShown = validProb(had.p_single);
      const hadBody = had.status === "unknown" || combined == null || (double && combined + 1e-12 < (singleShown || 0))
        ? `<p>胜平负：资料不足</p>`
        : `<p class="reliability-pick-row"><span><span class="reliability-pick-label">方向</span>${labels.map(label => ({ "主胜": "胜", "客胜": "负", "平": "平" }[label] || label)).join("／") || "选项未知"}</span><strong>${double ? "双选 " : "单选 "}${pct(combined)}</strong></p>${double && singleShown != null ? `<p class="reliability-note">单选 ${pct(singleShown)}</p>` : ""}`;
      const ttgBody = ttg.status === "observation"
        ? `<p class="reliability-pick-row"><span><span class="reliability-pick-label">进球数</span>${(ttg.pick_labels || []).map(label => String(label).replace(/球$/,"") + "球").join("／")}</span><strong>${pct(ttg.p)}</strong></p>`
        : `<p>进球数：资料不足</p>`;
      const identityNote = dataStatus(row);
      return `<details class="reliability-event reliability-current-card reliability-row-fold">
        <summary title="展开数据详情"><div class="reliability-row-main"><div class="reliability-match-header"><b title="方向以主队为准">${row.match_no || ""} ${row.home || ""} vs ${row.away || ""}</b>
        <span class="reliability-status">${row.status === "unknown" ? "观察/未达验收" : (row.reliability_status || "观察/未达验收")}</span></div>
        ${hadBody}${ttgBody}</div><i class="reliability-row-chevron" aria-hidden="true">›</i></summary>
        <div class="reliability-fold-body"><h4>数据详情</h4><p>${row.league || ""} · 开球 ${row.kickoff || "未知"} · ${identityNote}</p><p>胜平负：${quoteLine(row.had_quotes)}</p><p>恰好2球 ${pct(ttg.p2)} · 恰好3球 ${pct(ttg.p3)} · 仅同场观察</p><p>报价时点 ${row.quote_at || "未知"} · ${identityNote}</p><p>${row.source_note || "历史冻结观察"}；参考价不是锁价，不进入正式结算。</p></div>
      </details>`;
    }).join("");
  }

  function verifiedRows(data, key, day) {
    const v = data.verified_current || {};
    if (v.schema !== "verified-reliability-181-v1" || v.source_updated_at !== data._board?.updated_at || !Array.isArray(v[key])) return [];
    const notStarted = row => row?.status === "已验证" && Date.parse(String(row.kickoff || "").replace(" ", "T") + (/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d$/.test(String(row.kickoff || "")) ? ":00+08:00" : "")) > Date.now();
    return v[key].filter(row => key === "groups" ? row.day === day && row.status === "已验证" && Array.isArray(row.legs) && row.legs.every(notStarted) : row.issue_date === day && notStarted(row));
  }
  function verifiedEscape(v) {
    return String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
  }
  function verifiedEventCard(row) {
    const market = ({had:"胜平负",hhad:"让球",ttg:"进球数",crs:"比分"})[row.market] || "玩法";
    const line = row.market === "hhad" && Number.isFinite(Number(row.line)) ? " " + (Number(row.line)>0?"+":"") + Number(row.line) : "";
    const stat = row.validation || {};
    return `<details class="reliability-event reliability-current-card reliability-row-fold"><summary title="展开已验证玩法证据"><div class="reliability-row-main"><div class="reliability-match-header"><b>${verifiedEscape(row.match_no)} ${verifiedEscape(row.home)} vs ${verifiedEscape(row.away)}</b><span class="reliability-status">已验证</span></div><p class="reliability-pick-row"><span>${market}${line} · ${(row.labels || []).map(verifiedEscape).join("／")}</span><strong>${pct(row.p)}</strong></p></div><i class="reliability-row-chevron" aria-hidden="true">›</i></summary><div class="reliability-fold-body"><p>${verifiedEscape(row.league)} · ${verifiedEscape(row.kickoff)}</p><p>历史样本 ${verifiedEscape(stat.n)} · 命中 ${verifiedEscape(stat.hits)} · 区间 ${interval(stat.day_cluster95)} · 覆盖 ${pct(stat.coverage)}</p><p>仅此玩法事件通过独立可靠性验收；不保证比赛赛果。</p></div></details>`;
  }
  function verifiedGroupCard(row) {
    const parts = (row.legs || []).map(leg=>`<div>${verifiedEscape(leg.match_no)} ${verifiedEscape(leg.home)} vs ${verifiedEscape(leg.away)} · ${(leg.labels||[]).map(verifiedEscape).join("／")}</div>`).join("");
    const stat = row.validation || {};
    return `<details class="reliability-event reliability-combo reliability-row-fold"><summary><div class="reliability-row-main"><b>${row.legs.length}串1 · ${verifiedEscape(row.basic_notes)}注 · 已验证组</b>${parts}</div><i class="reliability-row-chevron" aria-hidden="true">›</i></summary><div class="reliability-fold-body"><p>同规则组 ${verifiedEscape(stat.n)} · 共同命中 ${verifiedEscape(stat.hits)} · 日聚类区间 ${interval(stat.day_cluster95)} · 覆盖 ${pct(stat.coverage)}</p><p>组可靠性与净收益独立；严格ROI N/A。</p></div></details>`;
  }

  function renderTeam(data) {
    const team = data.reliable_team || {};
    const current = data.current_day || {};
    const board = data._board;
    const days = ensureReliabilityDay(data);
    $("reliabilityDate").innerHTML = dayButtons(days);
    const verified = verifiedRows(data, "teams", reliabilityDay);
    const live = currentCards(board, reliabilityDay);
    const old = (current.cards || []).filter((row) => row.issue_date === reliabilityDay).map((row) => ({ ...row, source_note: "历史冻结 " + (current.source?.beijing_now || "") }));
    const all = team.market_non_draw_all || {};
    const ge80 = team.market_non_draw_ge80 || {};
    const v5 = team.v5_2026_diagnostic || {};
    const cards = [
      card("冻结观察场次", `<p>${current.match_count ?? 0} 场</p><p>历史冻结 ${current.source?.beijing_now || "—"} · 历史观察/未达验收</p>`),
      card("市场排平全量", statsLine(all) + `<p class="reliability-status">${statusText[all.status] || all.status || "观察"}</p>`),
      card("市场排平≥80%", statsLine(ge80) + `<p>${ge80.note || ""}</p><p class="reliability-status">${statusText[ge80.status] || "观察"}</p>`),
    ];
    const eventBlocks = Object.entries(v5).filter(([eventId])=>!eventId.startsWith("hhad")).map(([eventId, block]) => {
      const label = ({
        had_single: "胜平负单向", had_double: "胜平负双向", non_draw: "排平",
        hhad_single: "让球单向", hhad_double: "让球双向", ttg_2: "进球两档",
        ttg_3: "进球三档", crs_top3: "比分前三", crs_exact: "精确比分",
      })[eventId] || eventId;
      const unknown = block.unknown_matches ? `<p>缺概率场次 ${block.unknown_matches}，状态未知</p>` : "";
      return `<section class="reliability-event"><b>${label}</b><span class="reliability-status">${statusText[block.status] || block.status}</span>${statsLine(block.all)}${unknown}<p>最高单场概率 ${pct(block.p_max)} · 2026仅诊断</p></section>`;
    }).join("");
    const prospective = (team.prospective || []).map((row) => {
      const width = row.width_choice ? ` · 冻结宽度 ${row.width_choice.width} · ${row.width_choice.event_id}` : "";
      return `<div class="reliability-event"><b>${row.home || ""} VS ${row.away || ""}</b><span class="reliability-status">待结算</span><p>排平概率 ${pct(row.p)}${width} · 前瞻无标签冻结</p></div>`;
    }).join("") || `<div class="reliability-empty">当前无前瞻场次</div>`;
    $("reliabilityTeamPanel").innerHTML =
      `<h3>已验证可靠队</h3>` +
      `<p class="reliability-note">${board?.updated_at || "—"} · 编号日 ${reliabilityDay} · 当前已验收 ${new Set(verified.map(r=>r.match_no)).size} 场</p>` +
      (verified.length ? verified.map(verifiedEventCard).join("") : `<div class="reliability-empty">暂无通过可靠性验收的球队。全量预测不等于可靠队。</div>`) +
      fold(`当日观察 · ${live.length} 场（未达验收）`, `<p class="reliability-note">与主页同一快照，仅供观察，不属于可靠队。</p><div class="reliability-current-list">${live.length ? renderCurrentTeams({ cards: live }) : '<div class="reliability-empty">该编号日没有当前研究快照</div>'}</div>`) +
      fold(`历史冻结观察 · ${current.source?.beijing_now || "—"}`, `<p class="reliability-note">这是当时冻结，不是当前主页。缺价保持缺价，不用之后的报价回填。</p><div class="reliability-current-list">${old.length ? renderCurrentTeams({ cards: old }) : '<div class="reliability-empty">该编号日没有这场冻结</div>'}</div>`) +
      fold("历史校准与样本统计", `<div class="reliability-grid">${cards.join("")}</div>${eventBlocks || '<div class="reliability-empty">暂无分玩法样本</div>'}`) +
      fold("前瞻观察", prospective);
  }

  function renderSingle(data) {
    const board = data._board;
    const dayFixtures = Array.isArray(board?.board) ? board.board.filter(row => row.issue_date === reliabilityDay && row.sale_verified === true) : [];
    const openSingles = market => dayFixtures.filter(row => row.lottery_pools?.[market]?.single === true).length;
    const verified = verifiedRows(data, "singles", reliabilityDay);
    // Accept only the independently verified event list from the backend.
    $("reliabilitySinglePanel").innerHTML =
      `<h3>可靠单关</h3><p class="reliability-note">${board?.updated_at || "—"} · 编号日 ${reliabilityDay}</p>` +
      `<p class="reliability-note">胜平负开单关 ${openSingles("had")} 场 · 总进球开单关 ${openSingles("ttg")} 场 · 已验收 ${new Set(verified.map(r=>r.match_no)).size} 场</p>` +
      (verified.length ? verified.map(verifiedEventCard).join("") : `<div class="reliability-empty">暂无同时满足单关开售与可靠性验收的事件。</div>`);
  }

  function legalParlay(widths) {
    if (!Array.isArray(widths) || widths.length < 2 || widths.length > 5) return false;
    if (widths.some((width) => width !== 1 && width !== 2)) return false;
    if (widths.every((width) => width === 2)) return false;
    const combos = widths.reduce((prod, width) => prod * width, 1);
    return combos <= (2 ** (widths.length - 1));
  }

  function reliabilityDays(data) {
    const board = data._board;
    const current = data.current_day || {};
    const cycle = data._cycle || {};
    const freezeDays = Object.values(cycle.accounts || {}).flatMap((rows) => (rows || []).flatMap((group) => (group.fixtures || []).map((fix) => fix.issue_date)));
    return [...new Set([
      ...(board?.board || []).map((row) => row.issue_date),
      ...(current.cards || []).map((row) => row.issue_date),
      ...freezeDays,
    ].filter(Boolean))].sort();
  }

  function ensureReliabilityDay(data) {
    const days = reliabilityDays(data);
    if (!reliabilityDay || !days.includes(reliabilityDay)) {
      const today = beijingToday();
      reliabilityDay = days.includes(today) ? today : (days.at(-1) || today);
    }
    return days;
  }

  function dayButtons(days) {
    const picker = window.HomeVisual.datePicker(days,reliabilityDay).replaceAll("data-issue=", "data-reliability-day=");
    return `<div class="days reliability-date-box" role="group" aria-label="可靠性编号日">${picker}</div>`;
  }

  function groupIssueDay(group) {
    const days = [...new Set((group.fixtures || []).map((fix) => fix.issue_date).filter(Boolean))];
    return days.length === 1 ? days[0] : null;
  }

  function shapeLabel(fixtures) {
    const widths = (fixtures || []).map((fix) => Number(fix.width));
    if (widths.length !== 2 || widths.some((width) => width !== 1 && width !== 2)) return null;
    return widths[0] + "×" + widths[1];
  }

  function priceOf(fix, label) {
    const value = Number((fix.prices || {})[label]);
    return Number.isFinite(value) && value >= 1.20 ? value : null;
  }

  function jointEstimate(group) {
    const fixtures = group.fixtures || [];
    if (fixtures.length !== 2) return null;
    const [a, b] = fixtures;
    if (Number(a.width) === 1 && Number(b.width) === 1) {
      const pa = validProb(a.top ?? a.probability);
      const pb = validProb(b.top ?? b.probability);
      return pa != null && pb != null ? pa * pb : null;
    }
    if (Number(a.width) === 2 && Number(b.width) === 2) {
      const pa = validProb(a.top2);
      const pb = validProb(b.top2);
      return pa != null && pb != null ? pa * pb : null;
    }
    const single = Number(a.width) === 1 ? a : Number(b.width) === 1 ? b : null;
    const dual = Number(a.width) === 2 ? a : Number(b.width) === 2 ? b : null;
    if (!single || !dual) return null;
    const ps = validProb(single.top ?? single.probability);
    const pd = validProb(dual.top2);
    return ps != null && pd != null ? ps * pd : null;
  }

  function scenarioReturns(group) {
    // Read frozen options, fixed reference prices and frozen cost; never modify historical inputs.
    return JCSimCalc.scenarioPair(group);
  }

  function scenarioRange(scenes,cost){
    if (!scenes || cost == null || !Number.isFinite(Number(cost)) || Number(cost)<=0) return null;
    const hits=Array.isArray(scenes.four)?scenes.four:[scenes.favorite,...(scenes.second==null?[]:[scenes.second])];
    if(!hits.length||hits.some(v=>v==null||!Number.isFinite(Number(v))||Number(v)<0))return null;
    const values=hits.map(Number),min=Math.min(...values),max=Math.max(...values),stake=Number(cost);
    const signed=(v,decimals,unit)=>(v>=0?"+":"")+v.toFixed(decimals)+unit;
    const format=(lo,hi,n,unit)=>signed(lo,n,unit)+(lo===hi?"":" 至 "+signed(hi,n,unit));
    return {min,max,hitNetLabel:format(min-stake,max-stake,2,"元"),
      hitRoiLabel:format((min-stake)/stake*100,(max-stake)/stake*100,1,"%"),
      grossLabel:yuan(min)+(min===max?"":" 至 "+yuan(max)),missLabel:signed(-stake,2,"元"),
      netEach:values.map(v=>signed(v-stake,2,"元"))};
  }
  function scenarioMaximum(scenes){
    return scenes?Math.max(scenes.favorite,scenes.second??0):null;
  }

  function calcGroup(cycle, account, matches) {
    const rows = (((cycle || {}).calc || {}).accounts || {})[account]?.groups || [];
    return rows.find((item) => (item.matches || []).join() === (matches || []).join()) || null;
  }

  function samePairTwoBet(cycle, matches) {
    return ((cycle || {}).accounts || {})["2注单双"]?.find((group) => (group.fixtures || []).map((fix) => fix.match_no).join() === (matches || []).join()) || null;
  }

  function legLine(fix) {
    const picks = fix.width === 2 && fix.second ? `${fix.direction}/${fix.second}` : (fix.direction || "选项未知");
    const quotes = ["主胜", "平", "客胜"].map((label) => `${label} ${spText((fix.prices || {})[label])}`).join(" · ");
    return `<div>${fix.match_no || ""} ${fix.home || ""} vs ${fix.away || ""} · 胜平负 · 首选 ${fix.direction || "未知"}${fix.width === 2 && fix.second ? " · 备选 " + fix.second : ""} · ${fix.width === 2 ? "双选" : "单选"} ${picks} · 参考价 ${quotes} · 报价时点 ${fix.price_observed_at || "未知"}</div>`;
  }

  function basicBetLines(group) {
    const fixtures = group.fixtures || [];
    if (fixtures.length !== 2) return "";
    const [a, b] = fixtures;
    const bets = Number(group.basic_bets);
    if (Number(a.width) === 1 && Number(b.width) === 1) {
      return `<div>基本注1 · ${a.match_no} ${a.direction} × ${b.match_no} ${b.direction} · 100元</div>`;
    }
    if (Number(a.width) === 2 && Number(b.width) === 2) {
      return [
        `<div>基本注1 · ${a.match_no} ${a.direction} × ${b.match_no} ${b.direction} · 100元</div>`,
        `<div>基本注2 · ${a.match_no} ${a.direction} × ${b.match_no} ${b.second} · 100元</div>`,
        `<div>基本注3 · ${a.match_no} ${a.second} × ${b.match_no} ${b.direction} · 100元</div>`,
        `<div>基本注4 · ${a.match_no} ${a.second} × ${b.match_no} ${b.second} · 100元</div>`,
      ].join("");
    }
    const single = Number(a.width) === 1 ? a : b;
    const dual = Number(a.width) === 2 ? a : b;
    const lines = [
      `<div>基本注1 · ${single.match_no} ${single.direction} × ${dual.match_no} ${dual.direction} · 100元</div>`,
      `<div>基本注2 · ${single.match_no} ${single.direction} × ${dual.match_no} ${dual.second} · 100元</div>`,
    ];
    if (bets === 3) lines.push(`<div>基本注3 · 重复首选 ${single.match_no} ${single.direction} × ${dual.match_no} ${dual.direction} · 100元 · 与基本注1同一结果事件</div>`);
    return lines.join("");
  }

  function renderFrozenGroupCard(group, cycle, account, displayBets) {
    const fixtures = group.fixtures || [];
    const shape = shapeLabel(fixtures);
    if (!shape) return "";
    const bets = Number(group.basic_bets);
    const twoResults = fixtures.length === 2 && fixtures.every((fix) => Number(fix.width) === 1);
    const shownBets = bets;
    const observeFour = bets === 4 || fixtures.every((fix) => Number(fix.width) === 2);
    const matches = fixtures.map((fix) => fix.match_no);
    const calc = observeFour ? null : calcGroup(cycle, account, matches);
    const joint = jointEstimate(group);
    const scenes = scenarioReturns(group);
    const cost = group.virtual_stake_yuan ?? null;
    const theo = scenarioMaximum(scenes);
    // Display only. Never mutate the frozen fixtures or matching keys.
    const displayed = [...fixtures].sort((a,b)=>String(a.match_no||"").localeCompare(String(b.match_no||""),"zh-CN",{numeric:true}));
    const displayShape = shapeLabel(displayed) || shape;
    const teamRows = displayed.map(fix => `<div class="compact-pair-leg"><span>${fix.home || ""} vs ${fix.away || ""}</span><strong>${fix.direction || "未知"}${fix.width === 2 && fix.second ? "/" + fix.second : ""}</strong></div>`).join("");
    const range = scenarioRange(scenes,cost);
    const profitLabel = range?.hitNetLabel ?? "N/A";
    const missLabel = range?.missLabel ?? "N/A";
    const oddsLine = twoResults
      ? displayed.map((fix) => spText(priceOf(fix, fix.direction))).join(" × ")
      : "";
    const form = `${fixtures.length}串1 · ${shownBets}注`;
    const two = bets === 3 ? samePairTwoBet(cycle, matches) : null;
    const twoScenes = two ? scenarioReturns(two) : null;
    const twoCalc = two ? calcGroup(cycle, "2注单双", matches) : null;
    const counter = bets === 3 && scenes && twoScenes
      ? `<p>同组单双对照 · 成本 ${yuan(twoCalc?.cost_yuan ?? 200)} · 首选命中返还 ${yuan(twoScenes.favorite)} · 备选命中返还 ${yuan(twoScenes.second)} · 都未中 0</p>
         <p>三种赛果条件：首选命中时3注新增净盈亏 ${yuan(scenes.favorite - (twoScenes.favorite || 0) - 100)}；备选命中时3注多成本100元、新增净盈亏 -100.00元；都未中时两者均无返还，3注多成本100元。3注与同组单双对照的整组命中覆盖相同。</p>`
      : "";
    const sceneText = scenes
      ? (scenes.four
        ? `<p>冻结参考价反事实，不是实际结算：四种命中返还 ${scenes.four.map((value) => yuan(value)).join(" / ")} · 逐项净盈亏 ${range?.netEach.join(" / ") ?? "N/A"} · 都未中返还 0、净盈亏 ${missLabel}</p>`
        : `<p>冻结参考价反事实，不是实际结算：首选命中返还 ${yuan(scenes.favorite)}${scenes.second != null ? " · 备选命中返还 " + yuan(scenes.second) : ""} · 都未中返还 0、净盈亏 ${missLabel}</p>`)
      : `<p>冻结参考价不足，反事实返还 N/A</p>`;
    const sourceLine = observeFour
      ? `${form} · 未验收观察 · 未计入模拟`
      : `${form} · 赛前参考价 · 待结算`;
    return `<details class="reliability-event reliability-combo reliability-row-fold">
      <summary title="展开组合与结算详情"><div class="reliability-row-main">
        ${teamRows}
        <div class="compact-pair-metrics"><span>估计命中 <b>${joint == null ? "N/A" : pct(joint)}</b></span><span>命中净盈亏（理论） <b>${profitLabel}</b></span></div>
        <p class="compact-pair-foot"><span>${observeFour ? "观察成本" : "模拟投入"} ${yuan(cost)} · 命中毛返奖 ${range?.grossLabel ?? "N/A"}${oddsLine ? " · 体彩 " + oddsLine : ""}</span><span>${observeFour ? "观察推荐" : "待赛果结算"}</span></p>
      </div><i class="reliability-row-chevron" aria-hidden="true">›</i></summary>
      <div class="reliability-fold-body"><h4>组合与结算详情</h4>
        <p>${sourceLine}</p><p>固定参考价按2元基本注官方舍入后乘倍数计算。理论税前盈亏不是实际返还；命中概率是未校准估计；命中税前净盈亏率 ${range?.hitRoiLabel ?? "N/A"}；全部未中净亏 ${missLabel}。${twoResults ? "两场各选一个结果，只有1个基本注（50倍、投入100元）。" : ""}${bets === 3 ? "首选重复不增加事件覆盖。" : ""}${observeFour ? "4注是两场双选的观察推荐，不是主要研究方向，也不新增冻结模拟投入。" : ""}</p>
        ${displayed.map(legLine).join("")}
        <h4>分别结算的基本注</h4>${basicBetLines(group)}
        ${sceneText}${counter}
        <p>实际返还 ${observeFour ? "未入冻结账本" : "待赛果结算"} · 净ROI N/A · 理论收益不是实际利润 · 四个账户分开计</p>
      </div>
    </details>`;
  }

  function freezeDoubles(cycle, day) {
    const seen = new Set();
    const rows = [];
    Object.values((cycle || {}).accounts || {}).forEach((groups) => {
      (groups || []).forEach((group) => {
        if (groupIssueDay(group) !== day) return;
        (group.fixtures || []).forEach((fix) => {
          if (Number(fix.width) !== 2 || seen.has(fix.match_no)) return;
          seen.add(fix.match_no);
          rows.push(fix);
        });
      });
    });
    return rows;
  }

  function recommendFourBetGroups(cycle, day) {
    const doubles = freezeDoubles(cycle, day);
    const pairs = [];
    for (let i = 0; i < doubles.length; i += 1) {
      for (let j = i + 1; j < doubles.length; j += 1) {
        const fixtures = [doubles[i], doubles[j]];
        pairs.push({
          fixtures,
          basic_bets: 4,
          virtual_stake_yuan: 400,
          joint: jointEstimate({ fixtures }) || 0,
        });
      }
    }
    pairs.sort((a, b) => b.joint - a.joint || String(a.fixtures[0].match_no).localeCompare(String(b.fixtures[0].match_no), "zh-CN", { numeric: true }));
    return pairs;
  }

  function renderTodayFreeze(cycle, day, current) {
    const accounts = {1:"1注双单",2:"2注单双",3:"3注合并（同单双对子，首选重复计入）"};
    const oldRows = [2,3,4,5].flatMap(n=>(((current||{}).groups||{})[String(n)]||{}).observation_had_or_ttg||[]).filter(r=>r.day===day&&(r.legs||[]).every(l=>l.play==="had"||l.play==="ttg"));
    const rowsForLegs=oldRows.filter(r=>(r.widths||[]).length===selectedGroupLegs);
    const countOf=r=>(r.widths||[]).reduce((n,w)=>n*w,1);
    const allowedCounts=selectedGroupLegs===2?[1,2,3,4]:[...new Set(rowsForLegs.map(countOf))].sort((a,b)=>a-b);
    if(selectedGroupLegs!==2&&!allowedCounts.includes(selectedGroupBets)) selectedGroupBets=allowedCounts[0]||0;
    if(selectedGroupLegs===2&&!allowedCounts.includes(selectedGroupBets))selectedGroupBets=1;
    const legTabs=`<div class="rate-tabs combo-switch" role="group" aria-label="串关数">${[2,3,4,5].map(n=>`<button type="button" data-rleg="${n}" class="${selectedGroupLegs===n?"active":""}" aria-pressed="${selectedGroupLegs===n}">${n}串1</button>`).join("")}</div>`;
    const betTabs=allowedCounts.length?`<div class="rate-tabs combo-switch combo-bets" role="group" aria-label="基本注数">${allowedCounts.map(n=>`<button type="button" data-rbet="${n}" class="${selectedGroupBets===n?"active":""}" aria-pressed="${selectedGroupBets===n}">${n}注</button>`).join("")}</div>`:"";
    let body="", count=0, tag="今日模拟 · 待赛果结算";
    if(selectedGroupLegs===2) {
      const valid=cycle?.schema==="v5-independent-cycle-public-v1"&&cycle.actual_wager!==true;
      if(selectedGroupBets===4) {
        tag="观察 · 未投入";
        const rows=valid?recommendFourBetGroups(cycle, day):[];
        count=rows.length;body=rows.map(r=>renderFrozenGroupCard(r,cycle,"4注观察推荐")).join("");
      } else {
        const account=accounts[selectedGroupBets];
        const rows=valid&&account?((cycle.accounts||{})[account]||[]).filter(r=>groupIssueDay(r)===day&&shapeLabel(r.fixtures)&&Number(r.basic_bets)===selectedGroupBets):[];
        count=rows.length;body=rows.map(r=>renderFrozenGroupCard(r,cycle,account,selectedGroupBets)).join("");
        if(selectedGroupBets===1) tag="每组投入100元 · 理论毛返奖 · 待赛果结算";
      }
    }else{
      tag="历史冻结观察 · 未验收";
      const rows=rowsForLegs.filter(r=>countOf(r)===selectedGroupBets);
      count=rows.length;body=renderComboRows(rows);
    }
    const label=selectedGroupLegs+"串1"+(selectedGroupBets?" · "+selectedGroupBets+"注":"");
    return legTabs+betTabs+`<section class="combo-big-box"><div class="combo-big-title"><strong>${label}</strong><span>${count} 组</span></div><div class="combo-big-status">${tag}</div>${body||'<div class="combo-big-empty">暂无组合</div>'}</section>`;
  }

  function renderComboRows(rows) {
    return (rows || []).filter((row) => legalParlay(row.widths)).map((row) => {
      const title = (row.legs || []).map((leg) => {
        const picks = (leg.pick_labels || []).map(label => leg.play === "had" ? ({ "主胜": "胜", "客胜": "负", "平": "平" }[label] || label) : label).join("/") || "选项未知";
        return `<span>${leg.home || "主队未知"} vs ${leg.away || "客队未知"} · ${picks}</span>`;
      }).join("<br>");
      const legs = (row.legs || []).map((leg) => {
        const quotes = (leg.quotes || []).map((item) => `${item.label || item.pick}@${spText(item.sp)}`).join("/");
        const signed = leg.line == null ? "" : ((Number(leg.line) > 0 ? "+" : "") + leg.line);
        const line = leg.play === "hhad" ? ` 让球线 ${signed || "未知"}` : "";
        const identity = (leg.quotes || []).length ? "官方报价已核" : "资料不足";
        return `<div>${leg.match_no || ""} ${leg.home}（主） vs ${leg.away}（客） · ${leg.play === "had" ? "胜平负" : leg.play === "hhad" ? "让球" : (leg.play_label || leg.play)}${line} · 选择 ${(leg.pick_labels || []).join("/")} · 概率 ${pct(leg.p)} · 赛前参考价 ${quotes || "缺价"} · ${identity}</div>`;
      }).join("");
      const widthCount=Array.isArray(row.widths)?row.widths.reduce((n,w)=>n*w,1):0;
      const baseCost=Number(row.cost_yuan), baseMax=Number(row.possible_max_yuan);
      const priced=false; // legacy aggregate did not preserve each reference price and cannot be precisely re-priced
      const cost=widthCount*100, maximum=priced?Math.round(baseMax*5000)/100:null;
      const topRate=priced?((maximum-cost)/cost*100):null;
      const shown=priced?'<p class="reliability-pick-row"><span>理论最高返还 '+yuan(maximum)+'</span><strong>最高净收益率 '+(topRate>=0?'+':'')+topRate.toFixed(1)+'%</strong></p>':'<p>历史理论奖金待核算</p>';
      return `<details class="reliability-event reliability-combo reliability-row-fold">
        <summary title="展开组合与结算详情"><div class="reliability-row-main"><b>${(row.widths || []).length}串1 · ${widthCount}注</b><span title="各场方向以主队为准">${title || "组合资料不足"}</span>${shown}</div><i class="reliability-row-chevron" aria-hidden="true">›</i></summary>
        <div class="reliability-fold-body"><h4>组合与结算详情</h4><p>状态：${row.status || "观察/未达验收"}</p><p>观察成本 ${yuan(cost)} · 理论最高 ${maximum==null?"N/A":yuan(maximum)}（非实兑）</p><p>实际返还 ${row.actual_return_yuan == null ? "待结算/N/A" : yuan(row.actual_return_yuan)}</p>${legs}<p>基本注 ${row.combo_count ?? "—"} · 参考报价 · ROI ${row.roi || "N/A"}</p></div>
      </details>`;
    }).join("");
  }

  function renderCurrentGroups(current, day) {
    const empty = ""; // This section is historical observation only; formal verified groups render separately.
    const rows=[2,3,4,5].flatMap((n)=>(((current||{}).groups||{})[String(n)]||{}).observation_had_or_ttg||[]).filter((row) => !day || row.day === day);
    const body=renderComboRows(rows.filter(r=>(r.legs||[]).every(l=>l.play==="had"||l.play==="ttg")));
    return empty+`<h3>冻结观察组合 · 胜平负 / 进球数</h3><p class="reliability-note">这是 ${current?.source?.beijing_now || "历史"} 冻结观察，与今日冻结模拟分开。缺价保持缺价，不用后来的价格或预测回填。</p>`+(body||'<div class="reliability-empty">该编号日冻结观察组合为空</div>')+
      '<p class="reliability-note">原方向观察组保留；总进球组合待独立研究与真实验收，暂无新组。</p>';
  }

  function renderGroup(data) {
    const group = data.reliable_group || {};
    const current = data.current_day || {};
    const legal = group.legal_selectable || {};
    const one = group.legal_1x1 || {};
    const oneTwo = group.legal_1x2 || {};
    const twoOne = group.legal_2x1 || {};
    const mixed = group.legal_mixed_2 || {};
    const rejected = group.rejected_2x2_reference || {};
    const repro = group.reproduce_99 || {};
    const small = repro.had_double_ge90_homogeneous || {};
    const accept = legal.accept_90 || {};
    const rule = group.width_rule || data.rules?.width_rule || {};
    const parlays = group.parlays || {};
    const blocks = [
      card("合法同规则两场组", statsLine(legal) + `<p>有效日 ${legal.unique_days ?? "—"} · 拒绝2×2 ${legal.rejected_2x2 ?? rejected.n ?? "—"}</p><p class="reliability-status">${accept.passed ? "历史候选" : "未达90%验收"}</p>`),
      card("1×1 两场均单选", statsLine(one.groups) + `<p>成本 1 份 · ${(one.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`),
      card("1×2", statsLine(oneTwo.groups) + `<p>成本 2 份 · ${(oneTwo.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`),
      card("2×1", statsLine(twoOne.groups) + `<p>成本 2 份 · ${(twoOne.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`),
      card("两场混合宽度合计", statsLine(mixed.groups) + `<p>1×2 与 2×1 同成本，分栏另列 · ${(mixed.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`),
      card("99双向×双向风险对照", `<p>${repro.had_double_joint?.hits ?? "—"}/${repro.had_double_joint?.n ?? "—"} = ${pct(repro.had_double_joint?.rate)}</p><p>保本毛返还/成本 ≥ ${repro.break_even_gross_over_cost == null ? "—" : Number(repro.break_even_gross_over_cost).toFixed(4)}</p><p>ROI ${repro.roi || "N/A"} · 历史风险对照，未验证</p>`),
      card("17/18 小样本", `<p>${small.hits ?? "—"}/${small.n ?? "—"} = ${pct(small.rate)} · 区间 ${interval(small.wilson95)}</p><p>覆盖 ${pct(small.coverage)} · 不得标已达90%</p>`),
    ];
    const parlayCards = [3, 4, 5].map((legs) => {
      const block = (parlays[String(legs)] || {}).legal || {};
      const acc = block.accept_90 || {};
      return card(`${legs}串1 合法组`, statsLine(block) + `<p>拒绝 ${block.rejected ?? "—"} · ROI ${block.roi || "N/A"}</p><p class="reliability-status">${acc.passed ? "历史候选" : "未达90%验收"}</p>`);
    });
    const classCards = Object.entries(group.cost_width_classes || {}).map(([name, block]) =>
      card(name, statsLine(block.groups) + `<p>成本 ${block.cost_units_each ?? "—"} 份 · ROI ${block.roi || "N/A"} · ${(block.accept_90 || {}).passed ? "历史候选" : "未达标"}</p>`)
    );
    const days = ensureReliabilityDay(data);
    $("reliabilityDate").innerHTML = dayButtons(days);
    const verified = verifiedRows(data, "groups", reliabilityDay);
    $("reliabilityGroupPanel").innerHTML =
      (verified.length ? `<h3>已验证可靠组 · ${verified.length} 组</h3>` + verified.map(verifiedGroupCard).join("") : `<div class="reliability-empty">已验证可靠组：空。没有足够验证。</div>`) +
      renderTodayFreeze(data._cycle, reliabilityDay, current) +
      fold("历史冻结观察", renderCurrentGroups(current, reliabilityDay)) +
      fold("历史诊断与规则", `<p class="reliability-note">2至5串1，每腿最多两选。组合页最低2注；2注就是两个结果，例如A胜、B负。1注只在体彩明确标注单关时用于单场。4注可以观察推荐，不是主要研究方向。旧历史组沿用当时的独立研究口径。0.55不是可靠性，90%是研究目标。</p><div class="reliability-grid">${blocks.join("")}</div><div class="reliability-grid">${parlayCards.join("")}</div><h3>14类成本宽度</h3><div class="reliability-grid">${classCards.join("")}</div>`);
  }

  function renderSim(data) {
    const sim = data.simulation || {};
    const current = data.current_day || {};
    const legal = (data.reliable_group || {}).legal_selectable || {};
    const tickets = current.tickets_102 || {};
    const ticketHtml = ["A", "B", "C"].map((key) => {
      const row = tickets[key] || {};
      return `<div class="reliability-event"><b>102-${key}</b><p>${row.combination_text || ""} · ${ (row.widths || []).join("×") } · ${row.multiplier || "—"}倍 · 成本 ${yuan(row.cost_yuan)}</p><p>理论最高 ${yuan(row.theoretical_max_yuan)} · 可能最低 0 · 实际兑付 ${row.actual_paid_yuan == null ? "无/非实兑" : yuan(row.actual_paid_yuan)}</p><p>${row.note || ""} 理论最高不是实际返还。</p></div>`;
    }).join("");
    $("reliabilitySimBody").innerHTML =
      renderCycle(data._cycle) +
      `<p>研究模拟 · 合成资金 · 已验证组为空 · ROI ${sim.roi || current.roi || "N/A"}</p>` +
      fold("模拟说明与匿名票据校验", `<p>${current.roi_reason || sim.reason || ""}</p><p>当前报价仅参考，真实锁定与结算分开。</p><p>历史样本 ${legal.n ?? "—"} 组，验收未通过。</p>${ticketHtml}`) +
      `<p><button type="button" class="desk-link" data-reliability-jump="team">对应可靠队</button> <button type="button" class="desk-link" data-reliability-jump="group">对应可靠组</button></p>`;
  }

  function renderCycle(cycle) {
    if (!cycle || cycle.schema !== "v5-independent-cycle-public-v1" || cycle.actual_wager === true) return "";
    const legText = (fix) => `${fix.match_no || ""} ${fix.home || ""} vs ${fix.away || ""} · ${fix.direction || ""}${fix.width === 2 && fix.second ? "/" + fix.second : ""} · 参考价 ${fix.price ?? "缺价"}`;
    const calc = cycle.calc || {};
    const yuan = (value) => value == null || Number.isNaN(Number(value)) ? "N/A" : Number(value).toFixed(2) + "元";
    const singles = (cycle.single_orders || []).map((row) => {
      const cost=Number(row.virtual_stake_yuan),sp=Number(row.prices?.[row.direction]??row.price),m=cost/2;
      const theoretical=(row.single_eligible===true&&Number.isSafeInteger(m)&&m>=1&&m<=50&&sp>1)?JCSimCalc.bonusFen([sp],m)/100:null;
      return `<div class="reliability-event"><b>${legText(row)}</b><p>单关 · 1基本注 · 成本 ${yuan(cost)} · 理论毛返奖 ${yuan(theoretical)} · 实际返还待赛果</p></div>`;
    }).join("");
    const accounts = Object.entries(cycle.accounts || {}).map(([name, rows]) => {
      const summary = calc.accounts?.[name];
      const body = (rows || []).map((group) => {
        const hit = (summary?.groups || []).find((item) => (item.matches || []).join() === (group.fixtures || []).map((fix) => fix.match_no).join());
        return `<div class="reliability-event"><b>${(group.fixtures || []).map(legText).join(" × ")}</b><p>${group.basic_bets ?? "—"} 注 · 成本 ${yuan(group.virtual_stake_yuan)} · 理论毛返奖上限 ${yuan(scenarioMaximum(scenarioReturns(group)))} · 实际返还待赛果</p></div>`;
      }).join("");
      const head = summary ? `<p class="reliability-note">账户成本 ${yuan(summary.cost_yuan)} · ${summary.basic_bets ?? "—"} 注 · 各组理论毛返奖见明细 · 实际返还 N/A · 严格ROI N/A</p>` : "";
      return `<h4>${name}</h4>${head}${body || '<div class="reliability-empty">无注单</div>'}`;
    }).join("");
    return `<h3>V5独立模拟 · 今日起</h3><p class="reliability-note">${cycle.label || ""} · 严格ROI N/A</p><p class="reliability-note">${cycle.settlement || ""}</p><p class="reliability-note">${calc.unit_rule || "四个账户分开计，不能加成一笔资金。"}</p>${singles}${accounts}<p class="reliability-note">${cycle.flag || ""}</p>`;
  }

  function showTab(tab) {
    document.querySelectorAll("[data-reliability-tab]").forEach((btn) => {
      const on = btn.dataset.reliabilityTab === tab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    $("reliabilityTeamPanel").hidden = tab !== "team";
    $("reliabilityGroupPanel").hidden = tab !== "group";
    $("reliabilitySinglePanel").hidden = tab !== "single";
  }

  async function load() {
    if (cache) return cache;
    const [response, boardResponse, cycleResponse] = await Promise.all([
      fetch("reliability.json", { cache: "no-store" }),
      fetch("data/board.json", { cache: "no-store" }),
      fetch("data/v5_cycle_public.json", { cache: "no-store" }),
    ]);
    if (!response.ok) throw new Error("reliability snapshot missing");
    cache = window.PublicData180.decode(await response.json());
    cache._board = boardResponse.ok ? window.PublicData180.decode(await boardResponse.json()) : null;
    cache._cycle = cycleResponse.ok ? window.PublicData180.decode(await cycleResponse.json()) : null;
    return cache;
  }

  async function activate(tab) {
    try {
      const data = await load();
      renderTeam(data);
      renderGroup(data);
      renderSingle(data);
      renderSim(data);
      showTab(tab || "team");
    } catch (err) {
      $("reliabilityTeamPanel").innerHTML = `<div class="reliability-empty">可靠性快照未就绪</div>`;
    }
  }

  document.querySelectorAll("[data-reliability-tab]").forEach((btn) => {
    btn.addEventListener("click", () => showTab(btn.dataset.reliabilityTab));
  });
  $("reliabilityToSim")?.addEventListener("click", () => {
    document.querySelector('[data-page="sim"]')?.click();
    $("reliabilityResearchPanel")?.scrollIntoView({ block: "start" });
  });
  $("reliabilityBackToWindow")?.addEventListener("click", () => {
    document.querySelector('[data-page="reliability"]')?.click();
  });
  document.addEventListener("click", (event) => {
    const dayButton = event.target.closest?.("[data-reliability-day]");
    if (dayButton && cache) {
      reliabilityDay = dayButton.dataset.reliabilityDay;
      renderTeam(cache);
      renderGroup(cache);
      renderSingle(cache);
      return;
    }
    const groupLeg = event.target.closest?.("[data-rleg]");
    const groupBet = event.target.closest?.("[data-rbet]");
    if (cache && (groupLeg || groupBet)) {
      if(groupLeg){selectedGroupLegs=Number(groupLeg.dataset.rleg);selectedGroupBets=selectedGroupLegs===2?1:0;}
      if(groupBet)selectedGroupBets=Number(groupBet.dataset.rbet);
      renderGroup(cache);return;
    }
    const jump = event.target.closest?.("[data-reliability-jump]");
    if (!jump) return;
    document.querySelector('[data-page="reliability"]')?.click();
    activate(jump.dataset.reliabilityJump);
  });
  load().then((data) => renderSim(data)).catch(() => {});
  window.ReliabilityUI = { activate };
})();
